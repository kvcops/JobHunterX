// Office stage 9: the Agent class — one robot: animation, mood, face, memory, task queue, sitting.
import * as THREE from '../../../vendor/three.module.min.js';
import * as SkeletonUtils from '../../../vendor/three-addons/SkeletonUtils.js';
import { SIT_DROP, SIT_FWD, SEAT_H, hsl, V, rand, clamp, exprName } from './constants.js';
import { drawFace } from './face.js';

export function defineAgent(office) {
  const {
    scene, paperM, paperGeo, src, robotScale, clips, ONCE, pickables, saved, styleRobot, blobMat, blobGeo, _yaw, _up
  } = office;
  class Agent {
    constructor(s) {
      this.s = s; this.key = s.key;
      this.holder = new THREE.Group();
      const model = SkeletonUtils.clone(src);
      model.scale.setScalar(robotScale);
      this.holder.add(model);
      this.rig = styleRobot(model, s);
      for (const o of this.rig.parts) { o.userData.agentKey = s.key; pickables.push(o); }
      scene.add(this.holder);
      this.blob = new THREE.Mesh(blobGeo, blobMat); this.blob.rotation.x = -Math.PI / 2; this.blob.position.y = 0.03; this.blob.renderOrder = 1; scene.add(this.blob);
      this.mixer = new THREE.AnimationMixer(model);
      this.actions = {};
      for (const [n, c] of Object.entries(clips)) {
        const a = this.mixer.clipAction(c);
        if (ONCE.has(n)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        this.actions[n] = a;
      }
      this.cur = null;
      this.home = V(s.home[0], s.home[1]);
      this.faceAngle = Math.atan2(s.face[0], s.face[1]);
      this.holder.position.copy(this.home);
      this.holder.rotation.y = this.faceAngle;
      this.front = this.home.clone().add(V(s.face[0] * (s.front || 3.1), s.face[1] * (s.front || 3.1)));
      const side = V(s.face[1], -s.face[0]);
      this.sideOut = this.home.clone().add(side.clone().multiplyScalar(1.9));
      this.sideFront = this.front.clone().add(side.clone().multiplyScalar(1.9));
      this.queue = [];
      this.task = null;
      this.carry = new THREE.Group(); this.carry.position.set(0, 1.25, 0.62); this.carry.visible = false; this.holder.add(this.carry);
      this.carried = 0;
      this.seated = null;               // null | 'desk' | 'chair' | 'sofa' | 'swing'
      this.moveRate = 0;                // units/s while walking (drives the walk clip's speed), 0 when standing
      this.headYaw = 0;
      this.state = 'pending';
      this.nextIdle = rand(1, 6);
      this.convo = null;
      this.spot = null;
      this.scene = null;
      this.doing = '';
      this.expr = { name: null, until: 0 };
      this.mood = { joy: rand(0.5, 0.75), energy: rand(0.6, 1), stress: 0.1 };
      this.mem = (saved.mem[s.key] || []).slice(0, 10);
      this.lookTarget = null;
      this.look = 0;
      this.blinkAt = rand(1, 4); this.blinkUntil = 0;
      this.faceSig = '';
      this.glowK = 0;
      this.gestureUntil = 0;
      this.play('Idle');
    }
    play(name, fade = 0.25) {
      const next = this.actions[name]; if (!next) return 0;
      if (this.cur === next && !ONCE.has(name)) return next.getClip().duration;
      next.reset(); next.enabled = true; next.setEffectiveTimeScale(office.speed); next.setEffectiveWeight(1);
      if (this.cur) next.crossFadeFrom(this.cur, fade, false);
      next.play();
      this.cur = next;
      return next.getClip().duration / office.speed;
    }
    /** A short gesture while standing; the agent returns to Idle by itself. */
    gesture(name) { if (this.seated || !name || this.stunUntil) return; const d = this.play(name, 0.15); this.gestureUntil = office.clock + d * 0.92; }
    face(name, secs = 2.5) { this.expr = { name: exprName(name), until: office.clock + secs }; }
    feel(dj = 0, de = 0, ds = 0) { const m = this.mood; m.joy = clamp(m.joy + dj, 0, 1); m.energy = clamp(m.energy + de, 0, 1); m.stress = clamp(m.stress + ds, 0, 1); }
    /** Remember something (a real work event, a game, a prank). Memories pass on in conversations. */
    remember(text, from = null, kind = 'work') {
      if (!text) return false;
      if (this.mem.some((m) => m.text === text)) return false;
      this.mem.unshift({ text, from, kind, at: Date.now() });
      this.mem.length = Math.min(this.mem.length, 10);
      saved.mem[this.key] = this.mem; office.saveDirty = true;
      return true;
    }
    setCarry(n) {
      this.carried = Math.max(0, n);
      const want = Math.min(6, this.carried);
      while (this.carry.children.length < want) { const p = new THREE.Mesh(paperGeo, paperM); p.position.y = this.carry.children.length * 0.035; p.rotation.y = (Math.random() - 0.5) * 0.25; this.carry.add(p); }
      while (this.carry.children.length > want) this.carry.remove(this.carry.children[this.carry.children.length - 1]);
      this.carry.visible = this.carried > 0;
    }
    atHome() { return Math.hypot(this.holder.position.x - this.home.x, this.holder.position.z - this.home.z) < 0.6; }
    get hasWork() { return (this.task && !this.task.idle) || this.queue.some((t) => !t.idle); }
    get busy() { return !!this.task || this.queue.length > 0; }
    push(...tasks) { this.queue.push(...tasks); }
    pushIdle(...tasks) { for (const t of tasks) t.idle = true; this.queue.push(...tasks); }
    /** Work has arrived: drop any break plans and walk back to the desk first. */
    prepWork() {
      const wasWorking = this.hasWork;
      const hadIdle = this.queue.some((t) => t.idle) || (this.task && this.task.idle);
      this.queue = this.queue.filter((t) => !t.idle);
      if (this.task && this.task.idle) { this.task = null; this.play('Idle', 0.2); }
      if (this.convo) { this.convo.cancelled = true; this.convo = null; }
      if (this.meeting) { this.meeting.cancelled = true; this.meeting = null; }
      if (this.scene) { this.scene.cancel(); }
      if (this.spot) { this.spot.busy = false; this.spot = null; }
      this.lookTarget = null; this.doing = '';
      this.holder.rotation.x = 0;
      // an agent already busy with a work scene finishes it (scenes end at the desk); one on a break walks back first
      if (!wasWorking && (hadIdle || !this.atHome() || (this.seated && this.seated !== 'desk'))) {
        const back = [];
        if (this.seated && this.seated !== 'desk') back.push(office.T.stand());
        if (!this.atHome()) back.push(office.T.go(() => this.home), office.T.faceHome());
        this.queue.unshift(...back);
      }
    }
    baseExpr() {
      if (this.doing === 'napping') return 'sleepy';
      const m = this.mood;
      if (this.hasWork || (this.seated === 'desk' && office.runActive)) return m.stress > 0.65 ? 'angry' : 'focused';
      if (m.energy < 0.2) return 'tired';
      if (m.joy > 0.8) return 'happy';
      if (m.joy < 0.25) return 'sad';
      return 'neutral';
    }
    drawFace(dt) {
      const want = office.clock < this.expr.until ? this.expr.name : this.baseExpr();
      if (office.clock > this.blinkAt) { this.blinkUntil = office.clock + 0.13; this.blinkAt = office.clock + rand(2.2, 5.5); }
      let lk = 0;
      if (this.lookTarget) {
        const p = typeof this.lookTarget === 'function' ? this.lookTarget() : this.lookTarget;
        if (p) {
          let d = Math.atan2(p.x - this.holder.position.x, p.z - this.holder.position.z) - this.holder.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          lk = clamp(d / 0.9, -1, 1);
        }
      }
      this.look += (lk - this.look) * Math.min(1, dt * 6);
      const sig = `${want}|${office.clock < this.blinkUntil ? 1 : 0}|${Math.round(this.look * 5)}`;
      if (sig === this.faceSig) return;
      this.faceSig = sig;
      drawFace(this.rig.fc.getContext('2d'), 256, 160, want, office.clock < this.blinkUntil, Math.round(this.look * 5) / 5);
      this.rig.faceTex.needsUpdate = true;
    }
    update(dt) {
      if (!this.task && this.queue.length) { this.task = this.queue.shift(); if (this.task.start) this.task.start(this); }
      if (this.task && this.task.update(this, dt)) this.task = null;
      if (!this.task && !this.queue.length) this.rest();
      // slapstick: a shove pushes back a step; a bonk knocks the robot over for a moment
      if (this.hitAt && office.clock >= this.hitAt) {
        const kind = this.hitKind; this.hitAt = 0;
        if (this.seated) this.face(kind === 'bonk' ? 'dizzy' : 'surprised', 2);
        else {
          this.knock = { dir: this.hitDir, left: kind === 'bonk' ? 0.3 : 0.22, v: 2.3 };
          if (kind === 'bonk') { this.gestureUntil = 0; this.play('Death', 0.12); this.face('dizzy', 3.4); this.stunUntil = office.clock + 2.6; }
          else this.face('surprised', 1.6);
        }
        this.feel(-0.04, 0, 0.08);
      }
      if (this.knock) { const k = this.knock; this.holder.position.addScaledVector(k.dir, k.v * Math.min(k.left, dt)); k.left -= dt; if (k.left <= 0) this.knock = null; }
      if (this.stunUntil && office.clock >= this.stunUntil) { this.stunUntil = 0; const d = this.play('Standing', 0.2); this.gestureUntil = office.clock + d * 0.9; }
      if (this.gestureUntil && office.clock > this.gestureUntil) {
        this.gestureUntil = 0;
        if (!this.seated && this.cur && ONCE.has(this.cur.getClip().name)) this.play('Idle', 0.3);
      }
      this.drawFace(dt);
      // the antenna sways while walking and its tip pulses while working
      const moving = this.cur === this.actions.Walking || this.cur === this.actions.Running;
      this.rig.antenna.rotation.x = Math.sin(office.clock * (moving ? 12 : 2)) * (moving ? 0.22 : 0.05);
      this.rig.tipM.emissiveIntensity = this.hasWork ? 2 + Math.sin(office.clock * 8) * 1.2 : 1.4;
      const g = office.selected === this.key ? 0.32 : office.hovered === this.key ? 0.2 : 0;
      this.glowK += (g - this.glowK) * Math.min(1, dt * 8);
      this.rig.accent.emissive.copy(hsl(this.s.hue, 0.7, 0.5)).multiplyScalar(this.glowK);
      this.mixer.update(dt);
      // the head turns a little toward whatever the eyes look at (on top of the animation)
      this.headYaw += (this.look * 0.45 - this.headYaw) * Math.min(1, dt * 5);
      this.rig.head.quaternion.copy(this.rig.headBase).multiply(_yaw.setFromAxisAngle(_up, this.headYaw));
      this.blob.visible = this.holder.visible;
      this.blob.position.x = this.holder.position.x; this.blob.position.z = this.holder.position.z;
      this.blob.position.y = this.seated ? 0.03 : 0.03 + Math.max(0, this.holder.position.y);
    }
    /** Sit on a seat whose centre is `pos` and top is `h` high, facing `ang`: hips on the seat, not in it. */
    sitOn(kind, pos, ang, h = SEAT_H[kind] || SEAT_H.chair) {
      this.holder.position.set(pos.x + Math.sin(ang) * SIT_FWD, Math.max(0, h - SIT_DROP), pos.z + Math.cos(ang) * SIT_FWD);
      this.holder.rotation.set(0, ang, 0);
      this.seated = kind;
      this.play('Sitting', 0.35);
    }
    /** The centre of this agent's own desk chair. */
    deskSeat() { return this.home.clone().add(V(-this.s.face[0] * 0.25, -this.s.face[1] * 0.25)); }
    // nothing queued: during a search, agents whose part has not started wait at their desk
    rest() {
      const wantDesk = office.runActive && this.state === 'pending';
      if (wantDesk) {
        if (!this.atHome()) { this.prepWork(); return; }
        if (this.seated !== 'desk') this.sitOn('desk', this.deskSeat(), this.faceAngle);
        return;
      }
      if (this.seated === 'desk' && office.runActive) { this.push(office.T.stand()); return; }
      this.doing = this.seated ? this.doing : '';
      if (!this.seated && (!this.cur || (this.cur !== this.actions.Idle && !this.cur.isRunning()))) this.play('Idle');
    }
  }
  // for the stages that follow
  Object.assign(office, { Agent });
}
