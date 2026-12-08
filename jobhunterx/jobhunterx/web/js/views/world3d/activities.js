// Office stage 14: breaks and games (chai, naps, arcade, swing, duels, tag), meetings, the party, and the director.
import * as THREE from '../../../vendor/three.module.min.js';
import { SIT_FWD, V, pick, rand, clamp } from './constants.js';

export function buildActivities(office) {
  const {
    scene, P, cyl, darkWood, meetChairs, TT, ball, FB, rods, fball, arcades, FOUNT, ripples, SW, swingSpot, flying,
    throwConfetti, paddleM, fresh, T, turnTo, worldPos, list, rel, bond, SPOTS, COFFEE, RACKS, PRESENTER, WISH, PP,
    FS, CHASE, CHASE_ADJ, venue, facts, grudgeOf, jealousOf, free, takeSpotPair, claim, leaveSeat, newScene, leave,
    converse, pendingEnds, runEnds, sneakSnack, jealousWatch, playFight
  } = office;
  Object.assign(office, { coffeeBreak, nap, director });
  const WHERE_TEXT = { work: 'on the work floor', pantry: 'in the pantry', server: 'in the server room', meet: 'in the meeting room', hall: 'in the hallway', game: 'in the game room', garden: 'in the garden' };
  office.WHERE_TEXT = WHERE_TEXT;

  function coffeeBreak(A) {
    if (COFFEE.busy) { wander(A); return; }
    claim(A, COFFEE);
    A.pushIdle(...leaveSeat(A), T.doing('making chai'), T.go(() => COFFEE.pos), T.faceAngle(COFFEE.face),
      T.call(() => { office.brewing = 4; }), T.say(fresh(['Chai time', 'One cutting chai, please', 'Filter coffee today', 'Refuelling…', 'Extra ginger. Trust me.']), 2.6, 'chat'),
      T.wait(3.2), T.call((a) => { a.feel(0.05, 0.35, -0.1); a.face('love', 2); }), T.anim('Yes'));
    const seat = pick([...SPOTS.pantryTable, ...SPOTS.sofa].filter((s) => !s.busy));
    if (seat) { claim(A, seat); A.pushIdle(T.doing('sipping chai'), ...T.goSit(SPOTS.sofa.includes(seat) ? 'sofa' : 'chair', seat), T.wait(rand(4, 9))); }
  }
  function wander(A) {
    const choice = pick(['window', 'desk', 'racks', 'lounge', 'garden']);
    claim(A, null);
    if (choice === 'desk') { A.pushIdle(...leaveSeat(A), T.doing('tidying its desk'), ...T.goSit('desk', A.deskSeat(), A.faceAngle), T.wait(rand(3, 7))); return; }
    if (choice === 'racks') { A.pushIdle(...leaveSeat(A), T.doing('checking the servers'), T.go(() => RACKS.pos), T.faceAngle(RACKS.face), T.call(() => { office.serverBusy = 1.2; }), T.anim('Yes')); return; }
    const spot = pick(SPOTS[choice === 'window' ? 'window' : choice === 'garden' ? 'garden' : 'lounge'].filter((s) => !s.busy));
    if (!spot) return;
    claim(A, spot);
    A.pushIdle(...leaveSeat(A), T.doing(choice === 'window' ? 'looking out of the window' : choice === 'garden' ? 'strolling in the garden' : 'relaxing in the lounge'),
      T.go(() => spot.pos), T.faceAngle(choice === 'window' ? Math.PI : rand(-1, 1)), T.wait(rand(2, 5)),
      ...(Math.random() < 0.4 ? [T.say(fresh(['Nice view', 'Peaceful…', 'I should do this more often', 'Thinking about embeddings', 'Is it lunch yet?']), 2.4, 'chat')] : []));
  }
  function nap(A) {
    const spot = pick([...SPOTS.sofa, ...SPOTS.bags, ...SPOTS.bench].filter((s) => !s.busy));
    if (!spot) { coffeeBreak(A); return; }
    claim(A, spot);
    const until = { t: 0 };
    A.pushIdle(...leaveSeat(A), T.doing('walking to a nap'), ...T.goSit('sofa', spot), T.doing('napping'),
      T.call((a) => { until.t = office.clock + rand(14, 24); office.onSay(a.key, fresh(['Five minutes. Just five.', 'Do not wake me unless it is biryani', 'Power nap…']), 2.6, 'chat'); }),
      { update(a, dt) { a.feel(0, dt * 0.03, -dt * 0.01); if (Math.random() < dt * 0.35) office.onSay(a.key, 'z z z', 1.6, 'think'); return office.clock > until.t || a.doing !== 'napping'; } },
      T.call((a) => { if (a.doing === 'napping') { a.doing = ''; a.face('happy', 2); } }), T.stand());
    // sometimes a friend sneaks up with a prank
    const P2 = list.filter((o) => o !== A && free(o) && !o.busy);
    if (P2.length && Math.random() < 0.45) {
      const Pk = pick(P2);
      const near = spot.pos.clone().add(V(0.9, 0.6));
      Pk.pushIdle(...leaveSeat(Pk), T.doing('up to no good'), T.wait(rand(6, 10)), T.go(() => near), T.faceAgent(A), T.face('wink', 2),
        T.until(() => A.doing === 'napping', 12),
        T.call((p) => {
          if (A.doing !== 'napping') return;
          office.onSay(p.key, fresh(['BOO!', 'WAKE UP! The Verifier found a fake job!', 'Surprise standup!']), 2.2, 'play');
          A.doing = ''; A.face('scared', 2.2);
          A.queue = A.queue.filter((t) => !t.idle); A.task = null;
          A.pushIdle(T.stand(), T.anim('Jump'), T.say(fresh(['AAAH!', 'WHAT?! WHO?!', 'My heart! …I do not have one.']), 2.2, 'play'), T.face('angry', 2.5), T.wait(1.2),
            T.say(fresh(['Not funny.', 'I will get you back for this', '…okay, that was a bit funny']), 2.6, 'chat'), T.face('laugh', 2));
          p.remember(`Pranked ${A.s.name} during a nap`, null, 'social'); A.remember(`${p.s.name} pranked me during my nap!`, null, 'social');
          bond(p, A); p.feel(0.15, 0, 0); A.feel(-0.05, 0.1, 0.05);
        }),
        T.face('laugh', 3), T.anim('Yes'), T.say(fresh(['Got you!', 'Hahaha, your FACE!', 'Worth it.', 'Ten out of ten prank.']), 2.4, 'play'), T.call((p) => { p.doing = ''; p.lookTarget = null; }));
      Pk.nextIdle = office.clock + 40;
    }
  }
  function soloDance(A) {
    const spot = pick([V(4, 14.8), V(16.5, 17.5), V(-2.5, 6.5), V(-12, 18.2)]);
    A.pushIdle(...leaveSeat(A), T.doing('dancing'), T.go(() => spot), T.face('happy', 7), T.say(fresh(['This song though!', 'Nobody is watching, right?', 'Robot dance, activated', 'Naatu naatu!']), 2.6, 'play'),
      T.call((a) => { a.danceUntil = office.clock + 6; }), T.loop('Dance', 6), T.call((a) => { a.feel(0.15, -0.05, -0.1); a.doing = ''; }));
  }
  function arcade(A) {
    const m = arcades.find((x) => !x.busy); if (!m) { wander(A); return; }
    m.busy = true;
    const sc = newScene('arcade', [A], { onEnd() { m.busy = false; m.play = 0; } });
    A.pushIdle(...leaveSeat(A), T.doing('playing the arcade'), T.go(() => m.spot.pos), T.faceAngle(m.spot.face), T.face('focused', 9),
      T.call(() => { m.play = 1; m.score = 0; }),
      { start() { this.t = rand(6, 10); }, update(a, dt) { if (sc.over) return true; this.t -= dt; m.score += dt * rand(40, 140); a.holder.rotation.y = m.spot.face + Math.sin(office.clock * 26) * 0.05; return this.t <= 0; } },
      T.call((a) => {
        if (sc.over) return;
        const win = Math.random() < 0.45;
        a.face(win ? 'proud' : 'sad', 3); office.onSay(a.key, win ? `NEW HIGH SCORE! ${Math.round(m.score)}` : fresh(['Game over… again', 'That ghost cheated', 'One more coin. Just one.']), 2.8, 'play');
        if (win) { a.gesture('Jump'); a.remember(`Set a new arcade high score (${Math.round(m.score)})`, null, 'social'); a.feel(0.2, -0.05, -0.05); } else { a.gesture('No'); a.feel(-0.05, -0.05, 0.05); }
        m.play = 0;
      }), T.wait(2), T.call(() => sc.end()), leave(sc));
  }
  function swingRide(A) {
    if (swingSpot.busy) { wander(A); return; }
    claim(A, swingSpot);
    const sc = newScene('swing', [A], { onEnd() { office.swingAmp = 0; A.holder.rotation.x = 0; } });
    A.pushIdle(...leaveSeat(A), T.doing('on the swing'), T.go(() => V(SW.x, SW.z + SIT_FWD + 0.4)), T.sit('swing', V(SW.x, SW.z), 0, 0.475),
      T.call((a) => { a.riding = true; office.swingAmp = 0.42; office.onSay(a.key, fresh(['Wheee!', 'Higher!', 'This is the best part of the job']), 2.4, 'play'); a.face('laugh', 3); }),
      { start() { this.t = rand(8, 13); }, update(a, dt) { this.t -= dt; a.feel(0, 0, -dt * 0.01); if (this.t < 2) office.swingAmp *= 0.97; return this.t <= 0 || sc.over; } },
      T.call((a) => { a.riding = false; a.holder.rotation.x = 0; a.holder.position.set(SW.x, 0, SW.z + 0.15); a.feel(0.15, 0, -0.1); sc.end(); }), T.stand(), leave(sc));
  }
  function wish(A) {
    if (WISH.busy) { wander(A); return; }
    claim(A, WISH);
    A.pushIdle(...leaveSeat(A), T.doing('making a wish'), T.go(() => WISH.pos), T.faceAngle(WISH.face), T.face('love', 4),
      T.say(fresh(['A job post with 3 applicants, please', 'One referral, universe. Just one.', 'May every posting be fresh', 'Let the next match be a 95']), 3, 'chat'),
      T.call((a) => { const from = worldPos(a.holder).setY(1.5); flying.push({ p: (() => { const c = cyl(0.06, 0.06, 0.015, P(0xf2c14e, { metalness: 0.9, roughness: 0.2 }), 12); scene.add(c); return c; })(), from, to: V(FOUNT.x + rand(-0.5, 0.5), FOUNT.z + rand(-0.4, 0.4), 0.47), t: 0, d: 0.8, onLand: () => { const r = ripples.find((x) => x.t >= 1) || ripples[0]; r.t = 0; r.r.position.set(FOUNT.x, 0.47, FOUNT.z); } }); }),
      T.anim('Yes'), T.wait(1.5), T.call((a) => { a.feel(0.1, 0, -0.05); }));
  }

  /** Ping-pong or foosball: first to 5 (foosball 3). The winner and the score go into both agents' memories. */
  function duel(kind, A, B) {
    if (venue[kind]) return false;
    venue[kind] = true;
    const spots = kind === 'pingpong' ? PP : FS;
    const goal = kind === 'pingpong' ? 5 : 3;
    const label = kind === 'pingpong' ? 'ping-pong' : 'foosball';
    const sc = newScene(kind, [A, B], { score: [0, 0], ready: 0, onEnd() { venue[kind] = false; ball.visible = false; for (const p of [A, B]) if (p.paddle) { p.paddle.parent.remove(p.paddle); p.paddle = null; } } });
    const sideOf = (X) => (X === A ? 0 : 1);
    [A, B].forEach((X, i) => {
      claim(X, spots[i]);
      X.pushIdle(...leaveSeat(X), T.doing(`playing ${label}`), T.go(() => spots[i].pos), T.faceAngle(spots[i].face),
        T.call((a) => {
          a.lookTarget = () => (kind === 'pingpong' ? ball.position : fball.position);
          if (kind === 'pingpong' && a.rig.hand) { const pd = new THREE.Group(); const blade = cyl(0.17, 0.17, 0.03, paddleM, 18); blade.rotation.x = Math.PI / 2; pd.add(blade); const hd = cyl(0.03, 0.03, 0.16, darkWood, 6); hd.position.y = -0.2; pd.add(hd); const ws = a.rig.hand.getWorldScale(new THREE.Vector3()); pd.scale.setScalar(1 / ws.x); a.rig.hand.add(pd); a.paddle = pd; }
          sc.ready++;
        }),
        T.until(() => sc.ready >= 2 || sc.over, 40),
        T.until(() => sc.over, 160),
        leave(sc));
    });
    // the rally runs from the scene update (see sceneTick) and ends the game
    sc.rally = { from: 0, t: 0, d: 0.75, hits: 0, len: 2 + Math.floor(Math.random() * 6), started: false, pause: 1.2 };
    sc.tick = (dt) => {
      if (sc.ready < 2 || sc.over) return;
      const r = sc.rally;
      if (!r.started) { r.started = true; office.onSay(A.key, fresh(['Serve!', 'Ready?', 'Prepare to lose']), 2, 'play'); B.face('focused', 3); }
      if (r.pause > 0) { r.pause -= dt; ball.visible = kind === 'pingpong'; return; }
      const hitter = r.from ? B : A, recv = r.from ? A : B;
      const p0 = hitter.holder.position, p1 = recv.holder.position;
      r.t += dt * office.speed / r.d;
      const u = Math.min(1, r.t);
      if (kind === 'pingpong') {
        ball.visible = true;
        const x0 = p0.x + Math.sign(TT.x - p0.x) * 0.6, x1 = p1.x + Math.sign(TT.x - p1.x) * 0.6;
        const z0 = r.z0 ?? TT.z, z1 = r.z1 ?? TT.z + rand(-0.8, 0.8);
        r.z0 = z0; r.z1 = z1;
        ball.position.set(x0 + (x1 - x0) * u, 0, z0 + (z1 - z0) * u);
        const tbl = TT.h + 0.07;          // over the net, a bounce on the far half, up to the next paddle
        ball.position.y = u < 0.55 ? 1.3 + (tbl - 1.3) * (u / 0.55) + Math.sin(u / 0.55 * Math.PI) * 0.3 : tbl + Math.sin((u - 0.55) / 0.45 * Math.PI / 2) * 0.35;
        recv.holder.position.z += (clamp(z1, TT.z - 0.9, TT.z + 0.9) - recv.holder.position.z) * Math.min(1, dt * 3);
      } else {
        const x0 = FB.x + (r.from ? 1 : -1) * 0.95, x1 = FB.x + (r.from ? -1 : 1) * 0.95;
        const z0 = r.z0 ?? FB.z, z1 = r.z1 ?? FB.z + rand(-0.4, 0.4); r.z0 = z0; r.z1 = z1;
        fball.position.set(x0 + (x1 - x0) * u, 1.26, z0 + (z1 - z0) * u + Math.sin(u * Math.PI * 3) * 0.12);
        rods.forEach((rd, i) => { rd.rotation.z = Math.sin(office.clock * 9 + i) * (0.6 + Math.random() * 0.2); });
        for (const p of [A, B]) p.holder.rotation.y = spots[sideOf(p)].face + Math.sin(office.clock * 18 + sideOf(p)) * 0.08;
      }
      if (u >= 1) {
        r.hits++;
        if (r.hits >= r.len) {                          // the receiver misses: a point for the hitter
          const s = sideOf(hitter); sc.score[s]++;
          recv.face(pick(['surprised', 'angry']), 1.6); hitter.face(pick(['happy', 'proud', 'laugh']), 1.6);
          if (kind === 'pingpong') { ball.position.y = 0.07; }
          const [a, b] = sc.score;
          if (Math.max(a, b) >= goal) { finishDuel(); return; }
          if (Math.random() < 0.55) office.onSay(hitter.key, fresh([`${Math.max(a, b)}–${Math.min(a, b)}`, 'Ha!', 'Point!', 'Too fast for you', 'Did you even see that?', 'Textbook.', 'Spin shot!', 'Keep up!', 'Again? Sure.']), 1.6, 'play');
          else if (Math.random() < 0.5) office.onSay(recv.key, fresh(['Nooo!', 'The sun was in my eyes', 'Rematch!', 'Hey!', 'Lucky shot!', 'That was OUT!', 'My paddle is broken', 'I was warming up', 'Net! That was net!']), 1.6, 'play');
          r.len = 2 + Math.floor(Math.random() * 6); r.hits = 0; r.pause = 1.1; r.from = 1 - s; r.z0 = r.z1 = undefined;
        } else {
          r.from = 1 - r.from; r.t = 0; r.z0 = r.z1; r.z1 = undefined;
          if (kind === 'pingpong') recv.swingT = 0;
        }
        r.t = 0;
      }
      // a quick body twist for the swing
      for (const p of [A, B]) if (p.swingT !== undefined && p.swingT < 0.35 && kind === 'pingpong') { p.swingT += dt; p.holder.rotation.y = spots[sideOf(p)].face + Math.sin(p.swingT / 0.35 * Math.PI) * 0.55; }
    };
    function finishDuel() {
      const [a, b] = sc.score;
      const W = a > b ? A : B, L = W === A ? B : A, ws = Math.max(a, b), ls = Math.min(a, b);
      const r = rel(W, L); r.wins[W.key] = (r.wins[W.key] || 0) + 1; bond(W, L); office.saveDirty = true;
      W.remember(`Beat ${L.s.name} at ${label} ${ws}–${ls}`, null, 'social'); L.remember(`Lost to ${W.s.name} at ${label} ${ls}–${ws} (rematch!)`, null, 'social');
      W.feel(0.2, -0.1, -0.1); L.feel(-0.08, -0.1, 0.05);
      if (Math.random() < 0.6) L.jealous = { key: W.key, until: office.clock + 300 };
      ball.visible = false;
      sc.end();
      for (const p of [W, L]) if (p.paddle) { p.paddle.parent.remove(p.paddle); p.paddle = null; }
      W.pushIdle(T.face('proud', 3), T.anim('Jump'), T.say(fresh([`${ws}–${ls}! Champion!`, `Too easy. ${ws}–${ls}`, `And THAT is how it is done`]), 2.8, 'play'), T.loop('Dance', 2.5), leave(sc));
      L.pushIdle(T.face('angry', 2.5), T.anim('No'), T.say(fresh(['Best of three?', 'Rematch. Tomorrow. Same time.', 'I let you win. Obviously.']), 2.8, 'play'), T.face('laugh', 2), leave(sc));
      // sometimes they talk about it (live AI when a model is free)
      if (Math.random() < 0.5) {
        const pair = takeSpotPair(['gameNook', 'garden']);
        if (pair) setTimeout(() => { if (!office.disposed && free(W) && free(L) && !W.busy && !L.busy) converse(W, L, pair, `just finished ${label}; ${W.s.name} won ${ws}–${ls}`); }, 6000);
      }
    }
    return true;
  }

  /** Tag in the garden: the chaser follows the runner's footsteps; caught → a playful bop and a comic fall. */
  function tag(A, B) {
    if (venue.tag) return false;
    venue.tag = true;
    const startR = 3 + Math.floor(Math.random() * 6), startC = startR > 4 ? 0 : 8;
    const sc = newScene('tag', [A, B], { ready: 0, trail: [], node: startR, caught: false, onEnd() { venue.tag = false; } });
    const R = B, C = A;   // A chases
    R.pushIdle(...leaveSeat(R), T.doing('playing tag'), T.go(() => CHASE[startR]), T.call(() => { sc.ready++; }), T.until(() => sc.ready >= 2 || sc.over, 40),
      T.say(fresh(['Catch me if you can!', 'You will never catch me!', 'Too slow!']), 2, 'play'), T.face('laugh', 3),
      { start(a) { a.play('Running', 0.2); this.t = 0; }, update(a, dt) {
        if (sc.over || sc.caught) return true;
        this.t += dt;
        const tgt = CHASE[sc.node], pos = a.holder.position;
        const dx = tgt.x - pos.x, dz = tgt.z - pos.z, d = Math.hypot(dx, dz), st = 5.4 * office.speed * dt;
        if (d < 0.3) {
          const cp = C.holder.position;
          const opts = CHASE_ADJ[sc.node].map((i) => [i, CHASE[i].distanceTo(cp) + rand(0, 2)]).sort((x, y) => y[1] - x[1]);
          sc.node = opts[0][0];
        } else { pos.x += dx / d * st; pos.z += dz / d * st; turnTo(a, Math.atan2(dx, dz), dt * 12); }
        if (!sc.trailT || office.clock - sc.trailT > 0.12) { sc.trail.push(pos.clone()); sc.trailT = office.clock; if (sc.trail.length > 60) sc.trail.shift(); }
        if (this.t > 22) { sc.caught = 'timeout'; return true; }
        return false;
      } },
      { start(a) {
        if (sc.over) return;
        if (sc.caught === 'timeout') { a.play('Idle', 0.3); office.onSay(a.key, 'Ha! Untouchable!', 2.2, 'play'); a.face('proud', 3); return; }
        a.play('Death', 0.15); a.face('dizzy', 3.5); this.t = 0;
      }, update(a, dt) { this.t = (this.t || 0) + dt; return sc.over || sc.caught === 'timeout' || this.t > 2.6; } },
      T.call((a) => { if (sc.caught === true) { a.play('Idle', 0.9); office.onSay(a.key, fresh(['Not fair, you have longer legs!', 'I tripped! That does not count!', 'Okay okay, you win']), 2.6, 'play'); } }),
      T.wait(1), T.face('laugh', 2.5), T.call(() => sc.end()), leave(sc));
    C.pushIdle(...leaveSeat(C), T.doing('playing tag'), T.go(() => CHASE[startC]), T.call(() => { sc.ready++; }), T.until(() => sc.ready >= 2 || sc.over, 40),
      T.wait(0.8), T.say(fresh(["You're it! …wait, I'm it. RUN!", 'Here I come!', 'Ready or not!']), 2, 'play'), T.face('happy', 3),
      { start(a) { a.play('Running', 0.2); this.t = 0; }, update(a, dt) {
        if (sc.over || sc.caught) return true;
        this.t += dt;
        const pos = a.holder.position, rp = R.holder.position;
        let tgt = rp;
        if (pos.distanceTo(rp) > 2.2 && sc.trail.length) { tgt = sc.trail[0]; if (pos.distanceTo(tgt) < 0.4) sc.trail.shift(); }
        const dx = tgt.x - pos.x, dz = tgt.z - pos.z, d = Math.hypot(dx, dz) || 1, st = 6.2 * office.speed * dt;
        pos.x += dx / d * st; pos.z += dz / d * st; turnTo(a, Math.atan2(dx, dz), dt * 12);
        if (pos.distanceTo(rp) < 0.95) { sc.caught = true; return true; }
        return this.t > 22.5;
      } },
      T.call((a) => { if (sc.caught === true) { a.play('Idle', 0.2); a.lookTarget = () => R.holder.position; } }),
      { start(a) { this.l = sc.caught === true ? a.play('Punch', 0.15) * 0.8 : 0; if (sc.caught === true) office.onSay(a.key, fresh(['TAG!', 'Gotcha!', 'Tag, you are it!']), 2, 'play'); }, update(a, dt) { this.l -= dt; return this.l <= 0; } },
      T.call((a) => {
        if (sc.caught === true) {
          a.face('laugh', 3); a.remember(`Tagged ${R.s.name} in the garden`, null, 'social'); R.remember(`${a.s.name} caught me at tag`, null, 'social');
          const r = rel(a, R); r.wins[a.key] = (r.wins[a.key] || 0) + 1; bond(a, R); a.feel(0.2, -0.15, -0.1); R.feel(0.08, -0.15, -0.05);
        } else { a.face('tired', 3); office.onSay(a.key, 'So… out of… breath…', 2.4, 'play'); a.feel(0.05, -0.2, 0); }
      }), T.anim('Yes'), T.wait(1.5), T.call(() => sc.end()), leave(sc));
    return true;
  }

  /** Everyone free meets in the meeting room. A results review uses the run's real numbers. */
  function meeting(people, review) {
    office.lastMeeting = office.clock;
    const f = facts();
    const host = review ? office.agents.rank : people.find((p) => p.key === 'plan') || people[0];
    const seats = meetChairs.filter((s) => !s.busy);
    const attendees = people.filter((p) => p !== host).slice(0, seats.length);
    const runner = !review && attendees.length >= 3 && Math.random() < 0.35 ? attendees.pop() : null;   // slips out instead
    const m = { arrived: 0, n: attendees.length + 1, done: false, cancelled: false };
    const lines = review
      ? [`Results review — ${f.fits} roles fit you`, f.scored ? `We analysed ${f.scored} jobs, ${f.rejected} were not a fit` : 'Every job was checked against your profile',
        f.top ? `Best match so far: ${f.top}` : 'Each score comes with the reasons', 'Great work, team. Party in the garden!']
      : [fresh(['Quick sync, team', 'Stand-up time', 'Two-minute huddle']), 'Reminder: company boards first — fewer applicants there',
        'Fresh postings first; old ones get a warning', 'And never invent anything on a resume. Thanks!'];
    if (runner) {
      lines.splice(1, 0, `Wait — has anyone seen the ${runner.s.name}?`);
      const hide = pick([...SPOTS.garden, ...SPOTS.gameNook].filter((x) => !x.busy));
      if (hide) {
        claim(runner, hide);
        runner.pushIdle(...leaveSeat(runner), T.doing('escaping a meeting'), T.face('sneaky', 12),
          T.say(fresh(['Not another meeting…', 'I was never here.', 'Quietly… quietly…']), 2.2, 'chat'), T.sneak(() => hide.pos), T.face('laugh', 3), T.wait(rand(6, 10)),
          T.call((a) => { a.doing = ''; a.remember(`Escaped a meeting run by the ${host.s.name}`, null, 'social'); }));
        runner.nextIdle = office.clock + 50;
        if (Math.random() < 0.45) pendingEnds.push({ A: host, B: runner, end: { type: 'chase', chaser: 0 }, at: office.clock + 32 });
      }
    }
    for (const p of [host, ...attendees]) { if (p.scene) p.scene.cancel(); p.meeting = m; if (p.convo) { p.convo.cancelled = true; p.convo = null; } p.queue = p.queue.filter((t) => !t.idle); if (p.task && p.task.idle) p.task = null; }
    host.pushIdle(...leaveSeat(host), T.doing('running a meeting'), T.go(() => PRESENTER.pos), T.faceAngle(PRESENTER.face), T.call(() => { m.arrived++; }),
      T.until(() => m.arrived >= m.n || m.cancelled, 40), T.focus(() => V(21, -3)));
    lines.forEach((text, i) => host.pushIdle(T.call((a) => { if (!m.cancelled) { office.onSay(a.key, text, 3.4, 'chat'); a.face(i === lines.length - 1 ? 'happy' : 'focused', 3); } }), T.anim(i === 0 ? 'Wave' : i === lines.length - 1 ? 'ThumbsUp' : 'Yes'), T.wait(2.2)));
    host.pushIdle(T.call(() => { m.done = true; if (review) office.partyAt = office.clock + 6; }), T.wait(1), T.call((a) => { a.meeting = null; a.doing = ''; }));
    attendees.forEach((p, i) => {
      const seat = seats[i]; claim(p, seat);
      p.pushIdle(...leaveSeat(p), T.doing('in a meeting'), ...T.goSit('chair', seat), T.call((a) => { m.arrived++; a.lookTarget = () => host.holder.position; }),
        T.until(() => m.done || m.cancelled, 70),
        ...(i === 0 ? [T.call((a) => office.onSay(a.key, review ? 'Nice — let us go apply early!' : fresh(['Got it.', 'Noted.', 'Sure thing.', 'Can we go now?']), 2.6, 'chat'))] : []),
        ...(i === 1 && Math.random() < 0.5 ? [T.call((a) => { a.face('sleepy', 2); office.onSay(a.key, '…was I asleep?', 2, 'chat'); })] : []),
        T.wait(rand(0.5, 2.5)), T.call((a) => { a.meeting = null; a.doing = ''; a.lookTarget = null; }));
    });
  }
  /** After a finished search and its review: everyone dances in the garden under the lights. */
  function party() {
    const people = list.filter((a) => free(a));
    if (people.length < 3) return;
    throwConfetti(10, 16.5);
    people.forEach((p, i) => {
      if (p.scene) p.scene.cancel();
      const ang = (i / people.length) * Math.PI * 2, spot = V(12.5 + Math.cos(ang) * 3.2, 16.4 + Math.sin(ang) * 2.4);
      p.pushIdle(...leaveSeat(p), T.doing('partying'), T.go(() => spot), T.faceAngle(Math.atan2(12.5 - spot.x, 16.4 - spot.z)), T.face(pick(['laugh', 'happy', 'love']), 9),
        ...(i === 0 ? [T.say(fresh(['PARTY!', 'Music, please!', 'Everybody dance!']), 2.4, 'play')] : i === 1 ? [T.say(fresh(['Naatu naatu!', 'Best team in Hyderabad!', 'DJ, drop the beat!']), 2.4, 'play')] : []),
        T.call((a) => { a.danceUntil = office.clock + 9; }), T.loop('Dance', 9), T.call((a) => { a.feel(0.25, -0.1, -0.2); a.doing = ''; }));
      bond(p, people[(i + 1) % people.length]);
    });
    office.focus = V(12.5, 16.4); office.focusUntil = office.clock + 12;
  }

  let directorT = 0;
  function director(dt) {
    directorT -= dt; if (directorT > 0) return; directorT = 0.5;
    runEnds();
    const freeNow = list.filter(free);
    if (office.reviewAt && office.clock > office.reviewAt && !office.runActive && freeNow.length === list.length) { office.reviewAt = 0; meeting(list, true); return; }
    if (office.partyAt && office.clock > office.partyAt && !office.runActive) { office.partyAt = 0; party(); return; }
    if (!office.runActive && freeNow.length >= 6 && office.clock - office.lastMeeting > 300 && Math.random() < 0.03) { meeting(freeNow, false); return; }
    for (const a of freeNow.sort(() => Math.random() - 0.5)) {
      if (office.clock < a.nextIdle || a.busy) continue;
      const others = freeNow.filter((o) => o !== a && !o.busy && !o.convo && !o.scene && office.clock >= o.nextIdle - 4);
      const r = Math.random();
      a.nextIdle = office.clock + rand(16, 32);
      if (a.mood.energy < 0.3 && r < 0.7) { nap(a); continue; }
      if (!office.runActive && jealousOf(a) && r < 0.35 && jealousWatch(a)) continue;
      // someone holding a grudge does not pick its enemy for a friendly chat (but a fight may still find them)
      const B = others.length ? pick(others.filter((o) => grudgeOf(a) !== o.key) .concat(r < 0.15 ? others : [])) || null : null;
      // while a search runs, done agents only take quiet breaks
      if (office.runActive) {
        if (B && r < 0.55) { const pair = takeSpotPair(['pantryTable', 'cooler', 'lounge']); if (pair) { converse(a, B, pair); B.nextIdle = a.nextIdle; continue; } }
        if (r < 0.8) coffeeBreak(a); else wander(a);
        continue;
      }
      if (B && r < 0.34) {
        const pair = takeSpotPair(['pantryTable', 'cooler', 'lounge', 'floorA', 'floorB', 'garden', 'gameNook', 'bench']);
        if (pair) { converse(a, B, pair); B.nextIdle = a.nextIdle; continue; }
      }
      if (B && r < 0.46 && duel('pingpong', a, B)) { B.nextIdle = a.nextIdle; continue; }
      if (B && r < 0.53 && duel('foosball', a, B)) { B.nextIdle = a.nextIdle; continue; }
      if (B && r < 0.6 && tag(a, B)) { B.nextIdle = a.nextIdle; continue; }
      if (B && r < 0.65 && playFight(a, B)) { B.nextIdle = a.nextIdle; continue; }
      if (r < 0.69 && sneakSnack(a)) continue;
      if (r < 0.72) { arcade(a); continue; }
      if (r < 0.73) { swingRide(a); continue; }
      if (r < 0.77) { wish(a); continue; }
      if (r < 0.81) { soloDance(a); continue; }
      if (r < 0.92) { coffeeBreak(a); continue; }
      wander(a);
    }
  }
}
