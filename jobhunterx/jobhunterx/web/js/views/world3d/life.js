// Office stage 12: office life — spots, scene bookkeeping, script choice, conversations.
import { SEAT_H, STOOL_H, V, short, pick, rand, exprName } from './constants.js';
import { BANTER, KINDS, DATA_TALK, GOSSIP_REPLY } from './dialogue.js';

export function buildLife(office) {
  const {
    talk, TT, FB, bagSpots, FOUNT, benchSpots, roomOf, saved, noteSaid, fresh, T, turnTo, list, relKey, rel, bond,
    world
  } = office;
  Object.assign(office, { grudge, takeSpotPair, claim, leaveSeat, newScene, converse });
  // ------------------------------------------------------------------ office life (breaks, chats, games, meetings)
  const SPOTS = {
    pantryTable: [{ pos: V(-21.25, 7.2), seat: true, face: Math.PI / 2, h: STOOL_H }, { pos: V(-18.75, 7.2), seat: true, face: -Math.PI / 2, h: STOOL_H }],
    cooler: [{ pos: V(-16.6, 9.3) }, { pos: V(-17.9, 10.2) }],
    sofa: [{ pos: V(-21.7, 10.75), seat: true, face: Math.PI, h: SEAT_H.sofa }, { pos: V(-20.3, 10.75), seat: true, face: Math.PI, h: SEAT_H.sofa }],
    lounge: [{ pos: V(23.2, 7.4) }, { pos: V(24.6, 7.0) }],
    floorA: [{ pos: V(-3.6, 3.4) }, { pos: V(-2.2, 3.4) }],
    floorB: [{ pos: V(3.4, 5.0) }, { pos: V(4.8, 5.0) }],
    window: [{ pos: V(5.3, -9.5) }, { pos: V(6.5, -9.3) }],
    garden: [{ pos: V(17.2, 14.6) }, { pos: V(18.5, 15.2) }],
    gameNook: [{ pos: V(-9.3, 13.3) }, { pos: V(-8.0, 13.8) }],
    bench: benchSpots,
    bags: bagSpots,
  };
  const COFFEE = { pos: V(-23.45, 4.4), face: -Math.PI / 2 };
  const RACKS = { pos: V(-19.6, -8.4), face: Math.PI };
  const PRESENTER = { pos: V(21, -8.9), face: 0 };
  const WISH = { pos: V(FOUNT.x, FOUNT.z - FOUNT.r - 0.8), face: 0 };
  const PP = [{ pos: V(TT.x - TT.len / 2 - 0.85, TT.z), face: Math.PI / 2 }, { pos: V(TT.x + TT.len / 2 + 0.85, TT.z), face: -Math.PI / 2 }];
  const FS = [{ pos: V(FB.x - 1.65, FB.z), face: Math.PI / 2 }, { pos: V(FB.x + 1.65, FB.z), face: -Math.PI / 2 }];
  const CHASE = [V(2.5, 13.2), V(2.5, 19.2), V(5.4, 16), V(12.5, 13.4), V(12.8, 18.2), V(18, 13.4), V(18, 18.8), V(24, 13.8), V(24, 18.2)];
  const CHASE_ADJ = [[1, 2, 3], [0, 2, 4], [0, 1, 3], [0, 2, 4, 5], [1, 3, 6], [3, 6, 7], [4, 5, 8], [5, 8], [6, 7]];
  const venue = { pingpong: false, foosball: false, tag: false };
  office.lastMeeting = -200; let lastAI = -100; office.aiOn = true;
  const scenes = new Set();

  const facts = () => {
    const c = world.counts || {};
    return { results: c.search_results || 0, fits: c.recommended || 0, scored: c.scored || 0, rejected: c.rejected || 0, top: world.top || '' };
  };
  const fill_ = (text, f) => text.replace(/\{(\w+)\}/g, (_, k) => String(f[k] ?? ''));
  /** A script of this kind that was not heard lately (remembered in this browser), else the one heard longest ago. */
  function pickScript(kind) {
    const pool = KINDS[kind] || BANTER;
    const id = (sc) => sc.lines[0][1];
    const unseen = pool.filter((sc) => !saved.seen.includes(id(sc)));
    const sc = unseen.length ? pick(unseen) : pool.slice().sort((x, y) => saved.seen.indexOf(id(x)) - saved.seen.indexOf(id(y)))[0];
    saved.seen = saved.seen.filter((x) => x !== id(sc)); saved.seen.push(id(sc));
    if (saved.seen.length > 120) saved.seen.shift();
    office.saveDirty = true;
    return sc;
  }
  const grudgeOf = (a) => (a.grudge && office.clock < a.grudge.until ? a.grudge.key : null);
  function grudge(a, b, secs = 240) { a.grudge = { key: b.key, until: office.clock + secs }; const r = rel(a, b); r.fights = (r.fights || 0) + 1; office.saveDirty = true; }
  const jealousOf = (a) => (a.jealous && office.clock < a.jealous.until ? a.jealous.key : null);
  function relWord(A, B) {
    if (grudgeOf(A) === B.key || grudgeOf(B) === A.key) return 'they just had a fight and one holds a grudge';
    const r = saved.rel[relKey(A.key, B.key)];
    if (!r) return 'colleagues';
    const games = Object.values(r.wins || {}).reduce((x, y) => x + y, 0);
    if ((r.fights || 0) >= 3) return 'frenemies who bicker a lot';
    if (games >= 3) return 'competitive rivals at games';
    return r.chats >= 4 ? 'close friends' : 'colleagues';
  }
  /** What kind of chat two agents have: their history, their moods and a bit of chance. */
  function dramaFor(A, B) {
    if (office.runActive) return pick(['break', 'break', 'satire', 'banter']);
    if (grudgeOf(A) === B.key || grudgeOf(B) === A.key) return Math.random() < 0.6 ? 'argument' : 'console';
    if (jealousOf(A) === B.key) return 'jealous';
    if (A.mood.stress > 0.55 || B.mood.stress > 0.55) return Math.random() < 0.55 ? 'argument' : 'satire';
    const x = Math.random();
    return x < 0.24 ? 'banter' : x < 0.48 ? 'satire' : x < 0.68 ? 'argument' : x < 0.79 ? 'jealous' : x < 0.92 ? 'scheme' : 'banter';
  }
  const TOPIC = { argument: 'arguing', scheme: 'plotting something', jealous: 'having a jealous moment', satire: 'roasting job ads',
    console: 'having a heart-to-heart', banter: 'chatting', break: 'chatting on a break' };
  const free = (a) => !a.hasWork && !a.convo && !a.meeting && !a.scene && (!office.runActive || ['done', 'skipped'].includes(a.state));
  function takeSpotPair(names) {
    for (const n of names.sort(() => Math.random() - 0.5)) { const pr = SPOTS[n]; if (pr.every((s) => !s.busy)) return pr; }
    return null;
  }
  function claim(a, spot) { if (a.spot) a.spot.busy = false; a.spot = spot; if (spot) spot.busy = true; }
  function leaveSeat(a) { return a.seated ? [T.stand()] : []; }
  const moodWord = (a) => (a.mood.energy < 0.25 ? 'tired' : a.mood.joy > 0.75 ? 'cheerful' : a.mood.stress > 0.6 ? 'stressed' : a.mood.joy < 0.3 ? 'a bit down' : 'relaxed');
  const knows = (a) => a.mem.slice(0, 4).map((m) => m.text);

  /** A shared multi-agent activity; cancelling it (work arrived) frees the venue and everyone in it. */
  function newScene(kind, members, extra = {}) {
    const sc = { kind, members, cancelled: false, over: false, ...extra,
      cancel() {
        if (this.cancelled) return; this.cancelled = true; this.over = true;
        scenes.delete(this);
        for (const m of members) { if (m.scene === this) m.scene = null; m.lookTarget = null; m.holder.rotation.x = 0; m.doing = ''; if (m.spot) { m.spot.busy = false; m.spot = null; } }
        if (this.onEnd) this.onEnd();
      },
      end() { if (this.over) return; this.over = true; scenes.delete(this); if (this.onEnd) this.onEnd(); },
    };
    for (const m of members) m.scene = sc;
    scenes.add(sc);
    return sc;
  }
  const leave = (sc) => T.call((a) => { if (a.scene === sc) a.scene = null; a.lookTarget = null; a.doing = ''; });

  /** Two agents meet at a spot and talk, taking turns. Live AI lines when a model is free; scripted ones otherwise. */
  function converse(A, B, pair, scene = '', kind = null) {
    kind = kind || dramaFor(A, B);
    const c = { turn: -1, ready: 0, cancelled: false, lines: null, learned: [], ai: false, kind, end: null };
    A.convo = c; B.convo = c;
    const f = facts();
    // a bit of gossip first when A knows something B does not (scripted talk and conversations from the bank alike)
    const gossip = (lines) => {
      const news = A.mem.find((m) => !B.mem.some((x) => x.text === m.text));
      if (!news || Math.random() >= 0.5 || ['argument', 'scheme'].includes(kind)) return lines;
      c.learned = [news.text];
      return [{ who: 0, text: `Did you hear? ${short(news.text, 70)}`, emotion: 'surprised' },
        { who: 1, text: fresh(GOSSIP_REPLY), emotion: pick(['surprised', 'laugh', 'sneaky']) }, ...lines];
    };
    // scripted fallback (the dialogue bank has nothing for this pair yet)
    const fallback = () => {
      const data = DATA_TALK.filter((d) => d.needs.every((n) => f[n]));
      const sc = data.length && ['banter', 'break'].includes(kind) && Math.random() < (office.runActive ? 0.4 : 0.2)
        ? { lines: pick(data).lines, end: null } : pickScript(kind);
      c.end = sc.end;
      return gossip(sc.lines.map(([who, text, gesture, expr, action]) => ({ who, text: fill_(text, f), gesture, emotion: exprName(expr), action })));
    };
    // conversations come from the server's dialogue bank (written by AI in batches, no AI call per chat), so most
    // chats can use one; the scripted talk above is the fallback
    const wantAI = talk && office.aiOn && office.clock - lastAI > 5 && Math.random() < 0.85;
    if (wantAI) {
      lastAI = office.clock;
      talk({ a: A.key, b: B.key, scene: scene || `on a break ${pair[0].seat ? 'sitting' : 'standing'} ${office.WHERE_TEXT[roomOf(pair[0].pos)] || ''}`,
        a_knows: knows(A), b_knows: knows(B), moods: { a: moodWord(A), b: moodWord(B) }, drama: kind, relation: relWord(A, B),
        recent: saved.said.slice(-16), working: office.runActive })
        .then((r) => {
          if (c.lines || !r || !r.lines || !r.lines.length) return;
          c.learned = r.learned || []; c.lines = gossip(r.lines); c.ai = true;
          for (const ln of c.lines) noteSaid(ln.text);
          const map = { make_up: 'makeup', storm_off: 'storm', sulk: 'sulk', chase: 'chase' };
          const w = r.ending_who === 1 ? 1 : 0;
          c.end = map[r.ending] ? { type: map[r.ending], who: w, chaser: w } : null;
        })
        .catch(() => {});
    }
    // sometimes a third agent sneaks up behind them to listen in
    if (!office.runActive && Math.random() < 0.22) {
      const C = pick(list.filter((o) => o !== A && o !== B && free(o) && !o.busy));
      if (C) {
        const behind = () => { const d = A.holder.position.clone().sub(B.holder.position); d.y = 0; if (d.lengthSq() < 0.01) d.set(1, 0, 0); return A.holder.position.clone().add(d.normalize().multiplyScalar(1.8)); };
        C.nextIdle = office.clock + 45;
        C.pushIdle(...leaveSeat(C), T.doing('eavesdropping'), T.face('sneaky', 12), T.wait(rand(2, 4)), T.sneak(behind), T.faceAgent(A),
          T.until(() => c.cancelled || (c.lines && c.turn >= c.lines.length), 45),
          T.call((x) => {
            if (c.cancelled) return;
            x.remember(`Overheard ${A.s.name} and ${B.s.name} ${TOPIC[c.kind] || 'chatting'}`, null, 'social');
            if (Math.random() < 0.3) {          // caught listening
              x.face('scared', 2);
              B.pushIdle(T.faceAgent(x), T.face('furious', 2.5), T.say(fresh(['Were you LISTENING?!', 'Hey! Private conversation!', 'Spy! We have a spy!']), 2.2, 'play'));
              office.pendingEnds.push({ A: B, B: x, end: { type: 'chase', chaser: 0 }, at: office.clock + 2.6 });
            } else office.onSay(x.key, fresh(['Interesting…', 'Ooh, juicy.', 'Wait till the others hear this', 'I heard nothing. Nothing!']), 2.2, 'chat');
          }),
          T.call((x) => { x.doing = ''; x.lookTarget = null; }));
      }
    }
    [A, B].forEach((X, idx) => {
      const other = idx ? A : B, spot = pair[idx];
      claim(X, spot);
      const toOther = Math.atan2(pair[1 - idx].pos.x - spot.pos.x, pair[1 - idx].pos.z - spot.pos.z);
      X.pushIdle(...leaveSeat(X), T.doing('chatting'),
        ...(spot.seat ? T.goSit('chair', spot, spot.face ?? toOther, spot.h) : [T.go(() => spot.pos), T.faceAgent(other)]),
        T.call(() => { c.ready++; }), T.until(() => c.ready >= 2 || c.cancelled, 30));
    });
    // the starter waits a few seconds for live lines, "typing", then falls back to scripted talk
    A.pushIdle(T.call((a) => { if (wantAI && !c.lines) office.onSay(a.key, '…', 6, 'think'); }), T.until(() => c.lines || c.cancelled || !wantAI, 7),
      T.call(() => { if (!c.lines) c.lines = fallback(); c.turn = 0; }));
    const step = (X, idx) => ({
      update(a, dt) {
        if (c.cancelled || !c.lines) return c.cancelled;
        if (c.turn < 0) return false;
        if (c.turn >= c.lines.length) return true;
        const ln = c.lines[c.turn];
        if (ln.who !== idx) return false;
        if (!ln.shown) {
          ln.shown = true;
          const secs = 2.2 + ln.text.length / 22;
          ln.until = office.clock + secs;
          office.onSay(a.key, ln.text, secs, c.ai ? 'ai' : ['argument', 'jealous'].includes(c.kind) && /furious|angry/.test(ln.emotion || '') ? 'play' : 'chat');
          if (ln.emotion) a.face(ln.emotion, secs);
          if (ln.gesture) a.gesture(ln.gesture);
          const o = idx ? A : B;                     // the listener reacts
          if (ln.action) office.act(a, o, ln.action);
          else if (/angry|furious/.test(ln.emotion || '') && Math.random() < 0.65) o.face(pick(['scared', 'annoyed', 'angry']), 1.8);
          else if (ln.emotion === 'laugh' && Math.random() < 0.6) o.face('laugh', 2);
          else if (ln.emotion === 'sneaky' && Math.random() < 0.5) o.face('sneaky', 2);
          else if (/\?$/.test(ln.text) && !o.seated && Math.random() < 0.4) o.gesture('Yes');
        }
        if (a.awayUntil && !a.seated) {            // turned its back in a huff, then turns round again
          const o = idx ? A : B;
          const to = Math.atan2(o.holder.position.x - a.holder.position.x, o.holder.position.z - a.holder.position.z);
          turnTo(a, office.clock < a.awayUntil ? to + Math.PI : to, dt * 6);
          if (office.clock > a.awayUntil + 1.2) a.awayUntil = 0;
        }
        if (office.clock >= ln.until) c.turn++;
        return false;
      },
    });
    A.pushIdle(step(A, 0));
    B.pushIdle(step(B, 1));
    for (const [X, other] of [[A, B], [B, A]]) {
      X.pushIdle(T.until(() => c.cancelled || (c.lines && c.turn >= c.lines.length), 60), T.wait(rand(1, 3)), T.call((a) => {
        if (!c.cancelled && a === B) {
          for (const t of c.learned || []) if (B.remember(t, A.key, 'heard')) office.onSay(B.key, `learned from ${A.s.name}: ${short(t, 60)}`, 0.01, 'memory');
          const fight = ['argument', 'jealous'].includes(c.kind);
          if (!fight) bond(A, B);
          A.feel(fight ? -0.03 : 0.06, 0.05, fight ? 0.08 : -0.05); B.feel(fight ? -0.03 : 0.06, 0.05, fight ? 0.08 : -0.05);
          let end = c.end;
          if (end && office.runActive && !['makeup', 'storm', 'sulk'].includes(end.type)) end = null;    // no chases while others work
          if (end) office.pendingEnds.push({ A, B, end, at: office.clock + 0.4 });
        }
        if (c.end) a.nextIdle = Math.max(a.nextIdle, office.clock + 6);      // keep free for how the chat ends
        a.convo = null; a.lookTarget = null; a.doing = ''; a.awayUntil = 0;
      }));
      void other;
    }
    return c;
  }
  // for the stages that follow
  Object.assign(office, {
    SPOTS, COFFEE, RACKS, PRESENTER, WISH, PP, FS, CHASE, CHASE_ADJ, venue, scenes, facts, grudgeOf, jealousOf, free,
    leave
  });
}
