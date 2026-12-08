// Office stage 17: the main loop — animation, effects, camera, adaptive quality; starts rendering.
import * as THREE from '../../../vendor/three.module.min.js';
import { ROBOT_HEIGHT, SIT_DROP, SIT_FWD, STRIDE, MIN_GAP, STATIONS, V, clamp } from './constants.js';
import { writeSaved } from './memory.js';

export async function startLoop(office) {
  const {
    container, reducedMotion, renderer, scene, camera, owned, stations, drawClock, steam, ledMats, arcades,
    drawArcade, FOUNT, water, jet, ripples, swing, seat, tweens, flying, confetti, conf, notes, emitNote, roomOf,
    saved, worldPos, list, world, queueLoad, scenes, director, drawBoards, VIEWS, cam, look, resize
  } = office;
  // ------------------------------------------------------------------ main loop
  office.raf = 0; let last = performance.now(); let visible = true; office.disposed = false;
  const tagPos = new THREE.Vector3();
  office.frameCb = null;
  let boardT = 0, saveT = 0;
  const perf = { n: 0, sum: 0, checked: false };
  const confObj = new THREE.Object3D();
  function frame(now) {
    office.raf = 0; if (office.disposed) return;
    // 30 frames a second is smooth for robots walking about and halves GPU/CPU work; 60 only while the person moves
    // the camera or something flies through the air
    const lively = office.dragging || performance.now() < cam.userUntil || flying.length > 0 || confetti.visible;
    if (!lively && now - last < 1000 / 30 - 3) { schedule(); return; }
    const tFrame = performance.now();
    const rawDt = (now - last) / 1000;
    let dt = Math.min(0.12, rawDt); last = now;
    office.clock += dt;
    // quality: if this machine cannot keep ~24 fps, drop the pixel ratio to 1 (once)
    if (!perf.checked && office.clock > 2.5 && rawDt < 0.5) { perf.n++; perf.sum += rawDt; if (perf.n >= 60) { perf.checked = true; if (perf.sum / perf.n > 1 / 24 && office.pixelRatio > 1) { office.pixelRatio = 1; renderer.setPixelRatio(1); resize(); } } }
    const load = queueLoad();
    office.speed = load > 40 ? 2.2 : load > 20 ? 1.6 : 1;
    if (reducedMotion) dt *= 0.0001;
    director(dt);
    for (const sc of scenes) if (sc.tick) sc.tick(dt);
    for (const a of list) {
      for (const [n, act] of Object.entries(a.actions)) {
        if (!act.isRunning()) continue;
        act.setEffectiveTimeScale(STRIDE[n] && a.moveRate ? (a.moveRate * office.speed) / STRIDE[n] : office.speed);
      }
      // mood drifts: work tires, breaks restore; joy returns to its usual level
      const m = a.mood;
      if (a.hasWork) { m.energy = clamp(m.energy - dt * 0.004, 0, 1); m.stress = clamp(m.stress + dt * 0.002, 0, 1); }
      else { m.stress = clamp(m.stress - dt * 0.004, 0, 1); m.energy = clamp(m.energy + dt * (a.seated ? 0.004 : 0.0008), 0, 1); }
      m.joy += (0.6 - m.joy) * dt * 0.004;
      a.update(dt);
      if (a.danceUntil && office.clock < a.danceUntil && Math.random() < dt * 2.2) emitNote(worldPos(a.holder).setY(ROBOT_HEIGHT + 0.3), a.s.hue);
    }
    // nobody stands inside anybody: standing robots closer than MIN_GAP ease apart (seated ones stay put and push)
    for (let i = 0; i < list.length; i++) {
      const A = list[i];
      if (!A.holder.visible || A.riding) continue;
      for (let j = i + 1; j < list.length; j++) {
        const B = list[j];
        if (!B.holder.visible || B.riding || (A.seated && B.seated)) continue;
        const pa = A.holder.position, pb = B.holder.position;
        let dx = pb.x - pa.x, dz = pb.z - pa.z;
        const d = Math.hypot(dx, dz);
        if (d >= MIN_GAP) continue;
        if (d < 1e-3) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
        const push = (MIN_GAP - d) * Math.min(1, dt * 8);
        const ka = A.seated ? 0 : B.seated ? 1 : 0.5, kb = 1 - ka;
        pa.x -= dx * push * ka; pa.z -= dz * push * ka;
        pb.x += dx * push * kb; pb.z += dz * push * kb;
      }
    }
    // the swing (and whoever rides it)
    office.swingT += dt;
    const sAng = Math.sin(office.swingT * 1.9) * office.swingAmp;
    swing.rotation.x = sAng;
    for (const a of list) if (a.riding) { const sp = worldPos(seat); a.holder.position.set(sp.x, sp.y + 0.035 - SIT_DROP, sp.z + SIT_FWD); a.holder.rotation.x = sAng; }
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]; f.t += (dt * office.speed) / f.d;
      const u = Math.min(1, f.t);
      f.p.position.lerpVectors(f.from, f.to, u);
      if (f.plane) { f.p.position.y += Math.sin(Math.PI * u) * 2.2; const nx = f.to.clone().sub(f.from); f.p.rotation.set(0, Math.atan2(nx.x, nx.z), Math.sin(u * 8) * 0.3); f.p.scale.setScalar(1 - Math.max(0, u - 0.8) * 5); }
      else { f.p.position.y += Math.sin(Math.PI * u) * 1.6; f.p.rotation.set(u * 3, u * 5, u * 2); }
      if (u >= 1) { scene.remove(f.p); flying.splice(i, 1); if (f.onLand) f.onLand(); }
    }
    for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; tw.t += dt; const k = Math.min(1, tw.t / tw.d); tw.fn(1 - Math.pow(1 - k, 3)); if (k >= 1) tweens.splice(i, 1); }
    for (let i = notes.length - 1; i >= 0; i--) { const n = notes[i]; n.t += dt; n.s.position.y += dt * 0.9; n.s.position.x = n.x0 + Math.sin(n.t * 3 + n.ph) * 0.3; n.s.material.opacity = 1 - n.t / 2; if (n.t > 2) { scene.remove(n.s); n.s.material.dispose(); owned.delete(n.s.material); notes.splice(i, 1); } }
    if (confetti.visible) {
      conf.forEach((c, i) => { c.p.addScaledVector(c.v, dt); c.v.x += Math.sin(office.clock * 2 + i) * dt * 0.3; c.r.x += dt * c.s; c.r.y += dt * c.s * 0.7; if (c.p.y < 0.05) c.p.y = 0.05; confObj.position.copy(c.p); confObj.rotation.copy(c.r); confObj.updateMatrix(); confetti.setMatrixAt(i, confObj.matrix); });
      confetti.instanceMatrix.needsUpdate = true;
      if (office.clock > office.partyUntil) confetti.visible = false;
    }
    // props react to their agent's work
    const Pt = stations.discover.portal;
    office.portalFlash = Math.max(0, office.portalFlash - dt * 1.6);
    const scoutWorking = office.stateMap.discover === 'running';
    Pt.veil.material.opacity = 0.22 + (scoutWorking ? 0.15 + Math.sin(office.clock * 4) * 0.08 : 0) + office.portalFlash * 0.6;
    Pt.ringM.emissiveIntensity = 0.8 + (scoutWorking ? Math.sin(office.clock * 4) * 0.4 : 0) + office.portalFlash * 2;
    stations.discover.globe.rotation.y += dt * (scoutWorking ? 1.4 : 0.2);
    office.stampHit = Math.max(0, office.stampHit - dt * 2.5);
    stations.validate.stamp.position.y = 1.06 + Math.sin(office.stampHit * Math.PI) * 0.35;
    for (const key of ['understand', 'match', 'connect']) { const sc = stations[key].screen; if (sc) sc.material.emissiveIntensity = office.stateMap[key] === 'running' ? 0.8 + Math.sin(office.clock * 7) * 0.2 : 0.35; }
    stations.plan.lines.forEach((l, i) => { l.scale.x = office.stateMap.plan === 'running' ? 0.55 + 0.45 * Math.abs(Math.sin(office.clock * 1.4 + i)) : office.stateMap.plan === 'done' ? 1 : 0.4; });
    const ratio = world.scoredRatio || 0;
    stations.match.bars.forEach((b, i) => { const goal = office.stateMap.match === 'done' ? 0.55 + i * 0.25 : 0.15 + ratio * (0.6 + i * 0.3); b.scale.y += (goal - b.scale.y) * Math.min(1, dt * 3); b.position.y = 1.07 + b.scale.y / 2; });
    stations.rank.trophy.rotation.y += dt * (office.celebrated ? 2.4 : 0.3);
    stations.connect.people.forEach((p, i) => { p.scale.setScalar(office.stateMap.connect === 'running' ? 1 + Math.max(0, Math.sin(office.clock * 3 + i * 1.3)) * 0.12 : 1); });
    for (const s of STATIONS) stations[s.key].pad.material.opacity = office.stateMap[s.key] === 'running' ? 0.22 + Math.sin(office.clock * 3) * 0.08 : office.stateMap[s.key] === 'done' ? 0.16 : 0.07;
    office.serverBusy = Math.max(0, office.serverBusy - dt);
    const blink = scoutWorking || office.serverBusy > 0 ? 9 : 2.2;
    ledMats.forEach((m, i) => { m.emissiveIntensity = 0.5 + 0.9 * (Math.sin(office.clock * blink * (1 + i * 0.37) + i * 2) > 0.2 ? 1 : 0.2); });
    office.brewing = Math.max(0, office.brewing - dt);
    for (const s of steam) {
      s.t = (s.t + dt * 0.6) % 1;
      s.p.visible = office.brewing > 0;
      s.p.position.set(-24.15 + Math.sin(s.t * 9) * 0.05, 1.95 + s.t * 1.1, 4.4);
      s.p.scale.setScalar(0.6 + s.t * 1.6); s.p.material.opacity = (1 - s.t) * 0.45;
    }
    for (const j of jet) { j.t = (j.t + dt * 0.7) % 1; const r = j.t * 0.9; j.d.position.set(FOUNT.x + Math.cos(j.a) * r, 1.45 + Math.sin(j.t * Math.PI) * 0.7 - j.t * 0.9, FOUNT.z + Math.sin(j.a) * r); }
    for (const rp of ripples) { if (rp.t < 1) { rp.t += dt * 0.8; rp.r.scale.setScalar(1 + rp.t * 4); rp.r.material.opacity = (1 - rp.t) * 0.7; } else rp.r.material.opacity = 0; }
    water.material.emissiveIntensity = 0.22 + Math.sin(office.clock * 1.5) * 0.05;
    for (const a of arcades) drawArcade(a, dt);
    boardT -= dt; if (boardT <= 0) { boardT = 1; drawBoards(); drawClock(); }
    saveT -= dt; if (saveT <= 0) { saveT = 8; if (office.saveDirty) { office.saveDirty = false; writeSaved(saved); } }

    // camera: a chosen room, a selected robot, or wherever the action is
    const userHolds = performance.now() < cam.userUntil;
    const sel = office.selected && office.agents[office.selected];
    const following = cam.follow && office.focus && office.clock < office.focusUntil && !userHolds && !sel;
    let goal, r;
    if (sel) { goal = sel.holder.position.clone().setY(1.2); r = 10.5; }
    else if (following) { goal = V(clamp(office.focus.x, -19, 20), clamp(office.focus.z, -4, 17), 0.6); r = cam.zoomed ? cam.r : Math.min(cam.base * 0.6, 36); }
    else { const v = VIEWS[cam.view]; goal = v.look; r = cam.zoomed ? cam.r : v.r || cam.base; }
    look.lerp(goal, Math.min(1, dt * 1.8));
    cam.rNow = cam.rNow == null ? r : cam.rNow + (r - cam.rNow) * Math.min(1, dt * 1.8);
    cam.phiNow += ((sel && !userHolds ? 1.12 : cam.phi) - cam.phiNow) * Math.min(1, dt * 2);
    const ph = cam.phiNow;
    camera.position.set(look.x + Math.sin(cam.theta) * Math.sin(ph) * cam.rNow, look.y + Math.cos(ph) * cam.rNow, look.z + Math.cos(cam.theta) * Math.sin(ph) * cam.rNow);
    camera.lookAt(look);
    renderer.render(scene, camera);
    perf.cpu = (perf.cpu || 0) * 0.95 + (performance.now() - tFrame) * 0.05;
    if (office.frameCb) {
      const w = container.clientWidth, h = container.clientHeight, out = {};
      for (const [key, a] of Object.entries(office.agents)) {
        a.holder.getWorldPosition(tagPos); tagPos.y += (a.seated ? ROBOT_HEIGHT * 0.8 : ROBOT_HEIGHT) + 0.3; tagPos.project(camera);
        const ex = office.clock < a.expr.until ? a.expr.name : a.baseExpr();
        out[key] = { x: (tagPos.x + 1) / 2 * w, y: (1 - tagPos.y) / 2 * h, visible: a.holder.visible && tagPos.z < 1 && tagPos.z > -1, depth: tagPos.z,
          where: roomOf(a.holder.position), seated: !!a.seated, chatting: !!a.convo || !!a.meeting, doing: a.doing, expr: ex };
      }
      office.frameCb(out);
    }
    schedule();
  }
  function schedule() { if (!office.raf && visible && !office.disposed && !document.hidden) office.raf = requestAnimationFrame(frame); }
  const io = new IntersectionObserver((ents) => { visible = ents.some((e) => e.isIntersecting); last = performance.now(); schedule(); });
  io.observe(container);
  const onVis = () => { last = performance.now(); schedule(); };
  document.addEventListener('visibilitychange', onVis);
  // compile every shader before the first frame (in parallel where the GPU driver allows), so opening the office
  // shows the loading note a moment longer instead of freezing the page on the first frames
  if (renderer.extensions.has('KHR_parallel_shader_compile')) { try { await renderer.compileAsync(scene, camera); } catch { /* compiles on first use */ } }
  schedule();
  // for the stages that follow
  Object.assign(office, { perf, io, onVis });
}
