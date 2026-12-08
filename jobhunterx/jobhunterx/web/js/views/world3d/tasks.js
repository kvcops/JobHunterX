// Office stage 10: tasks (small steps of a scene), fresh lines, speech, and the agents themselves.
import * as THREE from '../../../vendor/three.module.min.js';
import { SIT_FWD, WALK_SPEED, RUN_SPEED, SNEAK_SPEED, STATIONS, V, pick } from './constants.js';

export function buildTasks(office) {
  const { scene, paperM, paperGeo, flying, route, saved, Agent } = office;
  Object.assign(office, { noteSaid, fresh, turnTo, throwPaper });
  // ------------------------------------------------------------------ tasks: small steps of a scene
  office.focus = null; office.focusUntil = 0; office.clock = 0;
  office.hovered = null; office.selected = null;

  // ------------------------------------------------------------------ fresh lines (kept in this browser between visits)
  const RECENT_KEEP = 160;
  saved.said = saved.said || [];
  saved.seen = saved.seen || [];
  const recentSaid = new Set(saved.said);
  function noteSaid(text) {
    if (!text || recentSaid.has(text)) return;
    saved.said.push(text); recentSaid.add(text);
    while (saved.said.length > RECENT_KEEP) recentSaid.delete(saved.said.shift());
    office.saveDirty = true;
  }
  /** A line from `arr` nobody has said lately — or, when all were, the one said longest ago. */
  function fresh(arr) {
    const opts = arr.filter((t) => !recentSaid.has(t));
    if (opts.length) return pick(opts);
    return arr.slice().sort((x, y) => saved.said.indexOf(x) - saved.said.indexOf(y))[0];
  }
  const sayOut = office.onSay;
  const lastWork = new Map();       // agent|line -> clock: the same work line from the same agent shows once a minute at most
  office.onSay = (key, text, secs, kind = 'work') => {
    if (kind === 'work') {
      const k = `${key}|${text}`, t = lastWork.get(k);
      if (t !== undefined && office.clock - t < 60) return;
      if (lastWork.size > 400) lastWork.clear();
      lastWork.set(k, office.clock);
    } else if (kind !== 'think' && kind !== 'memory') noteSaid(text);
    sayOut(key, text, secs, kind);
  };
  const val = (x, a) => (typeof x === 'function' ? x(a) : x);
  const T = {
    /** walk through `points` (array, or a function returning a destination that is routed when the walk starts) */
    walkTo(points, run = false, direct = false, sneak = false) {
      let pts = Array.isArray(points) ? points.map((p) => p.clone()) : null;
      return {
        start(a) {
          if (!pts) { const d = points(); pts = direct ? [d.clone()] : route(a.holder.position, d); }
          a.seated = null; a.holder.rotation.x = 0; a.play(run ? 'Running' : 'Walking', 0.2);
          a.moveRate = run ? RUN_SPEED : sneak ? SNEAK_SPEED : WALK_SPEED;
          if (sneak) a.holder.rotation.x = 0.16;
        },
        update(a, dt) {
          const target = pts[0];
          if (!target) {
            if (sneak) a.holder.rotation.x = 0;
            a.moveRate = 0;
            a.play('Idle', 0.25); return true;
          }
          const pos = a.holder.position;
          let dx = target.x - pos.x, dz = target.z - pos.z;
          const dist = Math.hypot(dx, dz);
          const step = a.moveRate * office.speed * dt;
          if (dist <= Math.max(step, 0.05)) { pos.set(target.x, 0, target.z); pts.shift(); return false; }
          let sx = 0, sz = 0;
          for (const o of list) {
            if (o === a || !o.holder.visible) continue;
            const ox = pos.x - o.holder.position.x, oz = pos.z - o.holder.position.z, d = Math.hypot(ox, oz);
            if (d > 0.01 && d < 1.0) { sx += (ox / d) * (1.0 - d); sz += (oz / d) * (1.0 - d); }
          }
          dx = dx / dist + sx * 0.8; dz = dz / dist + sz * 0.8;
          const n = Math.hypot(dx, dz) || 1;
          pos.x += (dx / n) * step; pos.z += (dz / n) * step; pos.y = 0;
          turnTo(a, Math.atan2(dx, dz), dt * 10);
          return false;
        },
      };
    },
    go(dest, run = false) { return T.walkTo(dest, run); },
    sneak(dest) { return T.walkTo(dest, false, false, true); },
    faceAgent(other) { return { start(a) { a.lookTarget = () => other.holder.position; }, update(a, dt) { const p = other.holder.position; return turnTo(a, Math.atan2(p.x - a.holder.position.x, p.z - a.holder.position.z), dt * 8); } }; },
    faceAngle(ang) { return { update(a, dt) { return turnTo(a, val(ang, a), dt * 8); } }; },
    faceHome() { return { update(a, dt) { return turnTo(a, a.faceAngle, dt * 8); } }; },
    anim(name) { let left = 0; return { start(a) { const n = val(name, a); left = n ? a.play(n, 0.2) * 0.95 : 0; }, update(a, dt) { left -= dt; if (left <= 0) { if (!a.seated) a.play('Idle', 0.3); return true; } return false; } }; },
    loop(name, secs) { let left = secs; return { start(a) { a.play(name, 0.3); }, update(a, dt) { left -= dt * office.speed; if (left <= 0) { a.play('Idle', 0.3); return true; } return false; } }; },
    wait(secs) { let left = 0; return { start(a) { left = val(secs, a); }, update(a, dt) { left -= dt * office.speed; return left <= 0; } }; },
    say(text, secs = 3.6, kind = 'work') { return { start(a) { const t = val(text, a); if (t) office.onSay(a.key, t, secs / office.speed, kind); }, update() { return true; } }; },
    face(expr, secs = 2.5) { return { start(a) { a.face(val(expr, a), secs); }, update() { return true; } }; },
    call(fn) { return { start(a) { fn(a); }, update() { return true; } }; },
    until(cond, timeout = 10) { let t = 0; return { update(a, dt) { t += dt; return cond() || t > timeout; } }; },
    focus(fn) { return { start(a) { office.focus = fn(a); office.focusUntil = office.clock + 6; }, update() { return true; } }; },
    /** turn to face the way the seat faces, then sit down on it (h: the seat's top; default by kind) */
    sit(kind, pos, ang, h) {
      return { update(a, dt) { if (!turnTo(a, ang, dt * 10)) return false; a.sitOn(kind, pos, ang, h); return true; } };
    },
    /** walk to just in front of a seat, turn and sit: the robot never walks into the furniture */
    goSit(kind, spotOrPos, ang, h) {
      const pos = spotOrPos.pos || spotOrPos, face = ang ?? spotOrPos.face ?? 0, top = h ?? spotOrPos.h;
      const front = () => V(pos.x + Math.sin(val(face)) * SIT_FWD, pos.z + Math.cos(val(face)) * SIT_FWD);
      return [T.go(front), { update(a, dt) { const f = val(face); if (!turnTo(a, f, dt * 10)) return false; a.sitOn(kind, pos, f, top); return true; } }];
    },
    stand() {
      let left = 0, dur = 0, y0 = 0;
      return {
        start(a) { a.holder.rotation.x = 0; y0 = a.holder.position.y; dur = left = a.seated ? a.play('Standing', 0.25) * 0.9 : 0; a.seated = null; if (!dur) a.holder.position.y = 0; },
        update(a, dt) { left -= dt; a.holder.position.y = dur > 0 ? y0 * Math.max(0, left / dur) : 0; return left <= 0; },
      };
    },
    doing(label) { return { start(a) { a.doing = label; }, update() { return true; } }; },
  };
  office.T = T;
  function turnTo(a, ang, k) {
    let d = ang - a.holder.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) < 0.03) { a.holder.rotation.y = ang; return true; }
    a.holder.rotation.y += d * Math.min(1, k);
    return false;
  }
  function throwPaper(from, to, onLand) {
    const p = new THREE.Mesh(paperGeo, paperM); scene.add(p);
    flying.push({ p, from: from.clone(), to: to.clone(), t: 0, d: 0.7, onLand });
  }
  const worldPos = (obj) => obj.getWorldPosition(new THREE.Vector3());

  office.agents = Object.fromEntries(STATIONS.map((s) => [s.key, new Agent(s)]));
  const list = Object.values(office.agents);
  const nameOf = (k) => (office.agents[k] ? office.agents[k].s.name : k);
  // for the stages that follow
  Object.assign(office, { worldPos, list, nameOf });
}
