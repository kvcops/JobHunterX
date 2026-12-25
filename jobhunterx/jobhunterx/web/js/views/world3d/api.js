// Office stage 18: the handle the page uses (update, feed, select, poke, dispose…) and a console debug handle.
import { pick } from './constants.js';
import { writeSaved } from './memory.js';

export function officeApi(office) {
  const {
    renderer, scene, envTex, owned, floorMat, pantryFloor, serverFloor, gameFloor, grass, clockTex, boardTex,
    tickerTex, arcades, noteTex, baked, saved, faceTextures, fresh, T, list, nameOf, friendsOf, world, onEvent,
    reset, grudgeOf, free, takeSpotPair, converse, chase, sneakSnack, playFight, coffeeBreak, nap, setTheme, cam, el,
    onDown, onMove, onUp, onLeave, onWheel, select, view, ro, perf, io, onVis
  } = office;
  // a tiny handle for measuring render cost from the browser console (no effect unless used)
  window.__jhxOffice = { renderer, baked, select: (k) => select(k), view: (v) => view(v), info: () => renderer.info.render, cpu: () => perf.cpu,
    /** try a scene: __jhxOffice.scene('argument', 'discover', 'dedupe') — argument | satire | jealous | scheme | banter | chase | fight | sneak */
    scene(kind, a, b) {
      const A = office.agents[a], B = office.agents[b]; if (!A || !B) return false;
      for (const X of [A, B]) { if (X.scene) X.scene.cancel(); X.queue = X.queue.filter((t) => !t.idle); if (X.task && X.task.idle) X.task = null; X.nextIdle = office.clock + 60; }
      if (kind === 'chase') return chase(A, B);
      if (kind === 'fight') return playFight(A, B);
      if (kind === 'sneak') return sneakSnack(A, B);
      const pair = takeSpotPair(['floorA', 'floorB', 'lounge', 'garden']);
      return !!(pair && converse(A, B, pair, '', kind));
    } };

  return {
    /** stage states + live numbers from the run */
    update(states, extra = {}) {
      Object.assign(world, extra);
      office.stateMap = states;
      office.runActive = ['queued', 'running'].includes(world.status);
      for (const [key, st] of Object.entries(states)) if (office.agents[key]) office.agents[key].state = st;
    },
    /** activity items of the run, oldest first; only new ones become scenes */
    feed(items, id, finished, recent) {
      if (id !== office.runId) reset(id);
      if (office.lastId === null) {
        const replay = recent ? Math.min(recent === 'all' ? 60 : 20, items.length) : 0;
        if (!replay) { office.lastId = items.length ? items[items.length - 1].id : 0; if (finished) office.celebrated = true; return; }
        const first = items.length - replay;
        office.lastId = first > 0 ? items[first - 1].id : -1;
      }
      for (const it of items) if (it.id > office.lastId) { office.lastId = it.id; onEvent(it); }
    },
    setTheme,
    setFollow(on) { cam.follow = on; },
    setAI(on) { office.aiOn = !!on; },
    onFrame(cb) { office.frameCb = cb; },
    resetView() { Object.assign(cam, { theta: 0, phi: 0.82, r: cam.base, zoomed: false, userUntil: 0, view: 'all' }); select(null); },
    view,
    select,
    /** What the card shows for one agent: mood, what it is doing, memories, friends. */
    info(key) {
      const a = office.agents[key]; if (!a) return null;
      const f = friendsOf(a);
      return { mood: { ...a.mood }, doing: a.doing, expr: office.clock < a.expr.until ? a.expr.name : a.baseExpr(),
        memories: a.mem.slice(0, 5).map((m) => ({ text: m.text, from: m.from ? nameOf(m.from) : null, kind: m.kind })), best: f.best, rival: f.rival,
        grudge: grudgeOf(a) ? { key: grudgeOf(a), name: nameOf(grudgeOf(a)) } : null };
    },
    /** The person pokes an agent. */
    poke(key) {
      const a = office.agents[key]; if (!a) return;
      if (a.doing === 'napping') { a.doing = ''; a.face('scared', 2); a.queue = a.queue.filter((t) => !t.idle); a.task = null; a.pushIdle(T.stand(), T.anim('Jump'), T.say('WHA— I was not sleeping!', 2.4, 'play'), T.face('angry', 2)); return; }
      a.face(pick(['surprised', 'laugh', 'wink']), 2.2); a.feel(0.08, 0, 0);
      office.onSay(a.key, fresh(['Hey! That tickles!', 'Who did that?!', 'I am working… sort of', 'Boop!', 'Careful, I bite. (I do not.)', 'Hi there, human!']), 2.4, 'play');
      if (!a.seated && !a.hasWork && !a.scene) a.gesture(pick(['Jump', 'Wave', 'Yes']));
    },
    /** Send a free agent on a break (chai, a nap if tired). */
    rest(key) {
      const a = office.agents[key]; if (!a) return false;
      if (!free(a)) { office.onSay(a.key, a.hasWork ? 'After this job — promise!' : 'Already relaxing!', 2.4, 'chat'); return false; }
      a.queue = a.queue.filter((t) => !t.idle); a.task = null; a.nextIdle = office.clock + 30;
      if (a.mood.energy < 0.35) nap(a); else coffeeBreak(a);
      return true;
    },
    /** Show a line from outside (an answer to the person's question) on the agent, with a face. */
    speak(key, text, emotion = 'happy', secs = 7, kind = 'ask') {
      const a = office.agents[key]; if (!a) return;
      office.onSay(a.key, text, secs, kind); a.face(emotion, secs);
      if (!a.seated && !a.hasWork && !a.scene && !a.convo) a.pushIdle(T.faceAngle(() => cam.theta), T.anim('Yes'));
    },
    thinking(key, on) { const a = office.agents[key]; if (!a) return; if (on) { a.face('focused', 15); office.onSay(a.key, '…', 15, 'think'); } else a.expr.until = 0; },
    dispose() {
      office.disposed = true; cancelAnimationFrame(office.raf);
      if (office.saveDirty) writeSaved(saved);
      ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', onVis);
      el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp); el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('wheel', onWheel);
      for (const a of list) a.mixer.stopAllAction();
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) owned.add(o.material); });
      for (const m of [floorMat, pantryFloor, serverFloor, grass, gameFloor]) if (m.map) m.map.dispose();
      boardTex.dispose(); tickerTex.dispose(); clockTex.dispose(); noteTex.dispose(); faceTextures.forEach((t) => t.dispose());
      for (const a of arcades) a.tex.dispose();
      owned.forEach((m) => { if (m.map) m.map.dispose(); if (m.dispose) m.dispose(); });
      envTex.dispose();
      renderer.dispose(); renderer.forceContextLoss(); el.remove();      // browsers allow only a few live WebGL contexts
      if (window.__jhxOffice && window.__jhxOffice.renderer === renderer) delete window.__jhxOffice;    // it would keep the whole office in memory
    },
  };
}
