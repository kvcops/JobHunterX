// Office stage 11: friendships and work scenes, driven by real events of the running search only.
import { V, short, pick, rand, titleOf } from './constants.js';

export function buildWork(office) {
  const { stations, setPile, addToBin, addResultCard, launchPlane, saved, T, throwPaper, worldPos, list } = office;
  Object.assign(office, { bond, friendsOf, queueLoad, onEvent, reset });
  // ------------------------------------------------------------------ friendships (this browser)
  const relKey = (a, b) => [a, b].sort().join('|');
  const rel = (a, b) => { const k = relKey(a.key, b.key); saved.rel[k] = saved.rel[k] || { chats: 0, wins: {} }; return saved.rel[k]; };
  function bond(a, b, n = 1) { rel(a, b).chats += n; office.saveDirty = true; }
  function friendsOf(a) {
    let best = null, rival = null;
    for (const o of list) {
      if (o === a) continue;
      const r = saved.rel[relKey(a.key, o.key)]; if (!r) continue;
      const games = (r.wins[a.key] || 0) + (r.wins[o.key] || 0);
      const score = r.chats + games * 1.5;
      if (score > 0 && (!best || score > best.score)) best = { key: o.key, name: o.s.name, score };
      if (games >= 2 && (!rival || games > rival.games)) rival = { key: o.key, name: o.s.name, games, rec: `${r.wins[a.key] || 0}–${r.wins[o.key] || 0}` };
    }
    return { best, rival };
  }

  // ------------------------------------------------------------------ work scenes (real events only)
  function handoff(fromKey, toKey, n, lineA, lineB) {
    const A = office.agents[fromKey], B = office.agents[toKey];
    A.prepWork(); B.prepWork();
    const meet = B.front.clone();
    const dir = A.front.clone().sub(meet); dir.y = 0; if (dir.lengthSq() < 0.01) dir.set(1, 0, 0); dir.normalize();
    const spotA = meet.clone().add(dir.clone().multiplyScalar(0.8));
    const spotB = meet.clone().sub(dir.clone().multiplyScalar(0.8));
    const sync = { aReady: false, bReady: false, done: false };
    A.push(
      T.call((a) => { a.setCarry(n); setPile(fromKey, stations[fromKey].count - n); }),
      T.focus(() => meet),
      T.say(lineA),
      T.walkTo([A.sideOut, A.sideFront, spotA]),
      T.call(() => { sync.aReady = true; }),
      T.until(() => sync.bReady),
      T.faceAgent(B),
      T.anim('Yes'),
      T.call((a) => { const from = worldPos(a.carry); const to = worldPos(B.holder).setY(1.3); a.setCarry(0); throwPaper(from, to, () => { B.setCarry(n); }); }),
      T.wait(0.6),
      T.call((a) => { sync.done = true; a.lookTarget = null; }),
      T.walkTo([A.sideFront, A.sideOut, A.home]),
      T.faceHome(),
    );
    B.push(
      T.walkTo([B.sideOut, B.sideFront, spotB]),
      T.call(() => { sync.bReady = true; }),
      T.until(() => sync.aReady),
      T.faceAgent(A),
      T.anim('Wave'),
      T.until(() => sync.done, 6),
      T.face('happy', 2),
      T.say(lineB),
      T.anim('ThumbsUp'),
      T.call((b) => { b.lookTarget = null; }),
      T.walkTo([B.sideFront, B.sideOut, B.home]),
      T.faceHome(),
      T.call((b) => { const got = b.carried; b.setCarry(0); setPile(toKey, stations[toKey].count + got); }),
    );
  }
  office.portalFlash = 0; office.stampHit = 0; office.serverBusy = 0;
  /** web search: through the portal. Company boards: a run to the server room racks. */
  function scoutTrip(line, found, toServers) {
    const S = office.agents.discover; S.prepWork();
    if (toServers) {
      const rackSpot = V(-20.2 + rand(-1.6, 1.6), -8.4);
      S.push(T.focus(() => rackSpot), T.say(short(line, 60)), T.go(() => rackSpot, true), T.faceAngle(Math.PI),
        T.call(() => { office.serverBusy = 2.2; }), T.anim('Yes'), T.call((a) => a.setCarry(Math.max(1, found))),
        T.go(() => S.home, true), T.faceHome(), T.call((a) => { const n = a.carried; a.setCarry(0); setPile('discover', stations.discover.count + n); }));
      return;
    }
    const portal = stations.discover.portal;
    const gate = worldPos(portal.arch).setY(0).add(V(0, 0.9));
    const inside = gate.clone().add(V(0, -1.6));
    S.push(
      T.focus(() => gate),
      T.say(short(line, 60)),
      T.walkTo([S.sideOut, gate], true),
      T.walkTo([inside], true),
      T.call((a) => { a.holder.visible = false; office.portalFlash = 1; }),
      T.wait(1.1),
      T.call((a) => { a.holder.visible = true; office.portalFlash = 1; a.setCarry(Math.max(1, found)); }),
      T.walkTo([gate, S.sideOut, S.home], true),
      T.faceHome(),
      T.call((a) => { const n = a.carried; a.setCarry(0); setPile('discover', stations.discover.count + n); }),
    );
  }

  office.lastId = null; office.celebrated = false; office.runId = undefined;
  office.stateMap = {};
  const world = { scoredRatio: 0, counts: {}, status: '', total: 0, top: '' };
  function queueLoad() { return list.reduce((n, a) => n + a.queue.filter((t) => !t.idle).length, 0); }
  function passToNext(fromKey, toKey, toBin) {
    const st = stations[fromKey];
    setPile(fromKey, st.count - 1);
    if (toBin) throwPaper(worldPos(st.pile), worldPos(st.bin).setY(0.7), () => addToBin(fromKey));
    else throwPaper(worldPos(st.pile), worldPos(stations[toKey].pile), () => setPile(toKey, stations[toKey].count + 1));
  }
  const work = (key, ...tasks) => { const a = office.agents[key]; a.prepWork(); a.push(...tasks); };
  const workFeel = (key, dj, ds) => { const a = office.agents[key]; a.feel(dj, -0.015, ds); };

  function onEvent(it) {
    const msg = it.message || '';
    const k = it.kind;
    const job = it.job || {};
    switch (it.stage) {
      case 'understand':
        if (k === 'work') work('understand', T.say(short(msg, 64)), T.anim('Yes'));
        else if (k === 'good') {
          office.agents.understand.remember(short(msg, 90));
          setPile('understand', 1); handoff('understand', 'plan', 1, 'Here is who we are searching for', 'Thanks — planning the searches now');
        }
        break;
      case 'plan':
        if (k === 'work') work('plan', T.say(short(msg, 64)), T.anim('Wave'));
        else if (k === 'info' && /planned/.test(msg)) {
          const n = (/(\d+) searches planned/.exec(msg) || [])[1];
          office.agents.plan.remember(short(msg, 90));
          setPile('plan', 1); handoff('plan', 'discover', 1, `Here is the plan${n ? `: ${n} searches` : ''}`, 'On it — heading out to look!');
        }
        break;
      case 'discover': {
        const S = office.agents.discover;
        if (k === 'work' && S.queue.length < 12) {
          const board = /Opening (.+?)'s careers board/.exec(msg);
          const boards = /job boards/.test(msg);
          if (board) S.remember(`Checked ${board[1]}'s own job board`);
          scoutTrip(board ? `Checking ${board[1]}'s own job board` : msg, board ? 2 : 3, !!(board || boards));
          workFeel('discover', 0.01, 0.01);
        } else if (k === 'good' || k === 'info') work('discover', T.say(short(msg, 70)));
        break;
      }
      case 'normalize': {
        const R = office.agents.normalize;
        if (k === 'work') handoff('discover', 'normalize', Math.max(2, stations.discover.count), `Here are the ${stations.discover.count || ''} job posts I found`.replace('  ', ' '), 'Great — I will open every page');
        else if (/^Read /.test(msg) && R.queue.length < 10) { work('normalize', T.face('focused', 3), T.say(`Reading “${short(titleOf(msg), 34)}”`), T.anim('Yes')); workFeel('normalize', 0, 0.01); }
        else if (k === 'info' && R.queue.length < 10) work('normalize', T.say(short(msg, 70)));
        break;
      }
      case 'dedupe':
        if (k === 'work') handoff('normalize', 'dedupe', Math.max(2, stations.normalize.count), 'All the postings, read and ready', 'Let me merge the duplicates');
        else { office.agents.dedupe.remember(short(msg, 90)); work('dedupe', T.face('proud', 2.5), T.say(short(msg, 70)), T.anim('ThumbsUp')); }
        break;
      case 'validate': {
        const Vf = office.agents.validate;
        if (k === 'work') {
          if (!Vf.handed) { Vf.handed = true; handoff('dedupe', 'validate', Math.max(2, stations.dedupe.count), 'Unique jobs — please check they are real', 'Checking each one is live'); }
          work('validate', T.say(short(msg, 64)));
        } else if (Vf.queue.length < 16) {
          const t = short(titleOf(msg) || msg.replace(/ (is live|has closed|looks old).*$/, ''), 34);
          if (k === 'good') { work('validate', T.anim('Punch'), T.call(() => { office.stampHit = 1; passToNext('validate', 'match'); }), T.say(`✓ ${t} is live`, 2.6)); workFeel('validate', 0.02, -0.01); }
          else if (k === 'reject') {
            Vf.remember(job.title ? `Binned “${short(job.title, 36)}” at ${job.company} — ${/closed/.test(msg) ? 'closed' : 'not a real posting'}` : short(msg, 80));
            work('validate', T.call((a) => a.face(pick(['angry', 'sad']), 2)), T.anim('No'), T.call(() => passToNext('validate', 'match', true)), T.say(`✗ ${short(msg, 46)}`, 2.6));
            workFeel('validate', -0.02, 0.04);
          } else work('validate', T.say(short(msg, 56), 2.6), T.call(() => passToNext('validate', 'match')));
        }
        break;
      }
      case 'extract':
        gateAnalyst();
        if (k === 'work' && office.agents.match.queue.length < 12) work('match', T.face('focused', 3), T.say(`Reading what “${short(titleOf(msg) || 'this job', 28)}” asks for`), T.anim('Yes'));
        break;
      case 'match': {
        gateAnalyst();
        const A = office.agents.match;
        if (A.queue.length > 16) break;
        const fit = /^(Strong match|Good match|Stretch)/.test(msg);
        const bad = /^Not a fit/.test(msg) || k === 'reject';
        if (fit) {
          const title = titleOf(msg) || (msg.split('·')[1] || '').trim();
          if (/^(Strong|Good)/.test(msg) && title) { world.top = short(title, 40); A.remember(`Great fit: ${short(title, 50)}`); office.agents.rank.remember(`Ranked “${short(title, 40)}” near the top`); }
          work('match', T.call((a) => a.face(/^Strong/.test(msg) ? 'love' : 'happy', 2.4)), T.anim('ThumbsUp'), T.say(short(msg, 70), 3));
          handoff('match', 'rank', 1, `“${short(title || 'This one', 30)}” fits you!`, 'Adding it to your results');
          office.agents.rank.push(T.call(() => addResultCard()));
          workFeel('match', 0.05, -0.01);
        } else if (bad) {
          work('match', T.call((a) => a.face('sad', 2)), T.anim('No'), T.say(short(msg, 70), 3), T.call(() => passToNext('match', null, true)));
          workFeel('match', -0.01, 0.02);
        } else work('match', T.say(short(msg, 70), 3));
        break;
      }
      case 'rank':
        if (k === 'done') { office.agents.rank.remember(short(msg, 90)); celebrate(msg); }
        break;
      case 'connect': {
        const C = office.agents.connect;
        if (k === 'work' && !C.handed) {
          C.handed = true;
          handoff('rank', 'connect', 2, 'Our top matches — find us a way in!', 'On it — I know people everywhere');
        }
        if (k === 'work' && job.company && C.queue.length < 12) {
          work('connect', T.face('focused', 3), T.say(`Finding people at ${short(job.company, 30)}…`, 3), T.anim('Yes'));
        } else if (k === 'good') {
          C.remember(`Found a way in at ${short(job.company || 'a top company', 30)} — referral note ready`);
          work('connect', T.call((a) => { a.face('happy', 2.5); launchPlane(worldPos(stations.connect.desk).setY(1.3)); }), T.anim('ThumbsUp'), T.say(short(msg, 70), 3));
          workFeel('connect', 0.04, 0);
        } else if (k === 'done') {
          C.remember(short(msg, 90));
          work('connect', T.face('proud', 3), T.say(short(msg, 80), 4), T.anim('Wave'));
        }
        break;
      }
      default:
    }
  }
  function gateAnalyst() {
    const A = office.agents.match;
    if (A.gated) return;
    A.gated = true;
    A.prepWork();
    A.push(T.until(() => !office.agents.validate.hasWork, 45));
  }
  office.reviewAt = 0; office.partyAt = 0;
  function celebrate(msg) {
    if (office.celebrated) return; office.celebrated = true;
    const R = office.agents.rank;
    let cheered = false;
    R.prepWork();
    // wait for real work only: the others' "cheer for the Ranker" steps are not work (waiting on them deadlocked)
    const working = (a) => (a.task && !a.task.idle && !a.task.cheer) || a.queue.some((t) => !t.idle && !t.cheer);
    R.push(T.until(() => !working(office.agents.match) && !working(office.agents.validate) && !working(office.agents.dedupe), 90),
      T.focus(() => R.front.clone()), T.call((a) => { cheered = true; a.face('proud', 6); a.feel(0.2, 0, -0.2); }), T.say(short(msg, 80), 6), T.loop('Dance', 5));
    let i = 0;
    for (const a of list) {
      if (a === R) continue;
      a.prepWork();
      const steps = [T.until(() => cheered, 120), T.stand(), T.wait(0.4 + (i++) * 0.25), T.call((x) => { x.face(pick(['happy', 'laugh', 'love']), 3); x.feel(0.1, 0, -0.1); }), T.anim(i % 2 ? 'Wave' : 'ThumbsUp')];
      for (const t of steps) t.cheer = true;
      a.push(...steps);
    }
    office.reviewAt = office.clock + 22;                     // then everyone meets to look at the results together
    const envious = pick(list.filter((a) => a !== R && a.key !== 'connect'));
    if (envious) envious.jealous = { key: R.key, until: office.clock + 400 };
  }
  function reset(newRun) {
    office.runId = newRun; office.celebrated = false; office.lastId = null; world.top = ''; office.reviewAt = 0; office.partyAt = 0;
    for (const a of list) {
      if (a.scene) a.scene.cancel();
      a.queue.length = 0; a.task = null; a.setCarry(0); a.handed = false; a.gated = false; a.holder.visible = true;
      if (a.convo) a.convo.cancelled = true; a.convo = null;
      if (a.meeting) a.meeting.cancelled = true; a.meeting = null;
      if (a.spot) a.spot.busy = false; a.spot = null;
      a.seated = null; a.doing = ''; a.lookTarget = null; a.holder.rotation.x = 0; a.holder.position.y = 0; a.moveRate = 0; a.play('Idle', 0.1);
      if (!a.atHome()) a.push(T.go(() => a.home), T.faceHome());
    }
    for (const k of Object.keys(stations)) { setPile(k, 0); if (stations[k].bin) { stations[k].bin.clear(); stations[k].binCount = 0; } }
    stations.rank.cards.clear();
  }
  // for the stages that follow
  Object.assign(office, { relKey, rel, world });
}
