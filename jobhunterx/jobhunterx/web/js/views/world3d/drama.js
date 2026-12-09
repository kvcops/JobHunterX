// Office stage 13: drama — physical beats, how chats end (storm, sulk, chase, sneak, escape), jealousy, play fights.
import { V, pick, rand } from './constants.js';
import { MUTTER, JEALOUS_MUTTER, CHASE_SHOUT, ESCAPE_SHOUT } from './dialogue.js';

export function buildDrama(office) {
  const {
    fresh, T, turnTo, list, bond, friendsOf, SPOTS, COFFEE, venue, grudgeOf, grudge, jealousOf, free, takeSpotPair,
    claim, leaveSeat, newScene, leave, converse
  } = office;
  Object.assign(office, { act, runEnds, chase, sneakSnack, jealousWatch, playFight });
  /** A physical beat in a conversation. S acts on L. */
  function act(S, L, action) {
    if (action === 'stomp') S.gesture('Jump');
    else if (action === 'facepalm') { S.gesture('No'); S.face('annoyed', 2.2); }
    else if (action === 'turnaway') S.awayUntil = office.clock + 2.6;
    else if (action === 'highfive' || action === 'hug') {
      S.gesture('ThumbsUp'); L.gesture(action === 'hug' ? 'Wave' : 'ThumbsUp');
      S.face(action === 'hug' ? 'love' : 'happy', 2.4); L.face('happy', 2.4); bond(S, L);
    } else if (action === 'shove' || action === 'bonk') {
      S.gesture('Punch');
      const d = L.holder.position.clone().sub(S.holder.position); d.y = 0; if (d.lengthSq() < 0.01) d.set(1, 0, 0);
      L.hitAt = office.clock + 0.3; L.hitKind = action; L.hitDir = d.normalize();
      if (action === 'bonk') { S.remember(`Bonked ${L.s.name}`, null, 'social'); L.remember(`${S.s.name} bonked me!`, null, 'social'); }
    }
  }
  // endings wait until both have finished their chat steps
  const pendingEnds = [];
  office.pendingEnds = pendingEnds;
  const pendingConsole = [];
  function runEnds() {
    for (let i = pendingEnds.length - 1; i >= 0; i--) {
      const p = pendingEnds[i];
      if (office.clock < p.at) continue;
      const ready = (x) => !x.convo && !x.meeting && !x.hasWork && (!x.scene || x.scene.over);
      if (!ready(p.A) || !ready(p.B)) { if (office.clock - p.at > 12) pendingEnds.splice(i, 1); continue; }
      pendingEnds.splice(i, 1);
      runEnding(p.A, p.B, p.end);
    }
    for (let i = pendingConsole.length - 1; i >= 0; i--) {
      const p = pendingConsole[i];
      if (office.clock < p.at) continue;
      pendingConsole.splice(i, 1);
      const S = p.S;
      if (!['sulking', 'storming off'].includes(S.doing) || S.hasWork) continue;
      const fr = friendsOf(S).best;
      const F = (fr && free(office.agents[fr.key]) && !office.agents[fr.key].busy && grudgeOf(S) !== fr.key && office.agents[fr.key])
        || pick(list.filter((o) => o !== S && free(o) && !o.busy && grudgeOf(S) !== o.key));
      if (!F) continue;
      S.queue = S.queue.filter((t) => !t.idle); if (S.task && S.task.idle) S.task = null;
      if (S.spot) { S.spot.busy = false; S.spot = null; }
      const here = S.holder.position.clone();
      const side = F.holder.position.clone().sub(here); side.y = 0; if (side.lengthSq() < 0.01) side.set(1, 0, 0);
      converse(F, S, [{ pos: here.clone().add(side.normalize().multiplyScalar(1.4)) }, { pos: here }], `${S.s.name} is upset and sulking; ${F.s.name} comes to cheer it up`, 'console');
    }
  }
  function runEnding(A, B, end) {
    const P = [A, B];
    const who = P[end.who === 1 ? 1 : 0], other = who === A ? B : A;
    if (end.type === 'makeup') { for (const X of P) { X.face('happy', 2.5); X.feel(0.08, 0, -0.08); X.grudge = null; } bond(A, B, 2); }
    else if (end.type === 'storm') storm(who, other);
    else if (end.type === 'sulk') sulk(who, other);
    else if (end.type === 'chase') { const C = P[end.chaser === 1 ? 1 : 0], R = C === A ? B : A; if (!chase(C, R)) storm(R, C); }
    else if (end.type === 'sneak') sneakSnack(who, other);
    else if (end.type === 'escape') escapeTogether(A, B);
  }
  function storm(S, from) {
    grudge(S, from);
    const spot = pick([...SPOTS.window, ...SPOTS.garden, ...SPOTS.gameNook, ...SPOTS.lounge].filter((x) => !x.busy));
    if (!spot) return;
    claim(S, spot);
    S.nextIdle = office.clock + 30;
    S.pushIdle(...leaveSeat(S), T.doing('storming off'), T.face('furious', 3),
      T.say(fresh(['Whatever!', 'I am DONE talking to you.', 'Do not follow me.', 'Ugh!', 'This conversation is over.']), 2.2, 'play'),
      T.go(() => spot.pos, true), T.faceAngle(rand(-Math.PI, Math.PI)), T.doing('sulking'), T.face('angry', 6), T.wait(rand(2, 4)),
      T.say(fresh(MUTTER), 2.6, 'chat'), T.face('sad', 6), T.wait(rand(5, 9)), T.call((a) => { a.doing = ''; a.feel(0.05, 0, -0.1); }));
    from.pushIdle(T.face(pick(['annoyed', 'surprised', 'sad']), 2.5), T.say(fresh(['Fine, go!', '…was it something I said?', 'Drama queen.', 'Okay… that escalated.']), 2.4, 'chat'));
    S.remember(`Stormed off after a fight with ${from.s.name}`, null, 'social'); from.remember(`${S.s.name} stormed off in a huff`, null, 'social');
    if (Math.random() < 0.6) pendingConsole.push({ S, at: office.clock + rand(8, 12) });
  }
  function sulk(S, from) {
    grudge(S, from, 150);
    const seat = pick([...SPOTS.bench, ...SPOTS.bags].filter((x) => !x.busy));
    if (!seat) { storm(S, from); return; }
    claim(S, seat);
    S.nextIdle = office.clock + 30;
    S.pushIdle(...leaveSeat(S), T.doing('sulking'), T.face('sad', 4), ...T.goSit('sofa', seat), T.face('sad', 9),
      T.say(fresh(MUTTER), 2.6, 'chat'), T.wait(rand(9, 14)), T.call((a) => { a.doing = ''; }), T.stand());
    if (Math.random() < 0.7) pendingConsole.push({ S, at: office.clock + rand(7, 11) });
  }
  /** C chases R: R runs off through the doors; C follows R's footsteps. Caught → a cartoon bonk. */
  function chase(C, R) {
    if (venue.chase || C.busy || R.busy) return false;
    venue.chase = true;
    const sc = newScene('chase', [C, R], { caught: false, trail: [], onEnd() { venue.chase = false; } });
    grudge(C, R, 180);
    const far = [V(2.5, 16), V(18, 16), V(-8.5, 15.5), V(23.5, 7.4), V(-20, 8.5), V(5.5, -9.2), V(-19.6, -6.5), V(24, 18)];
    const cp = C.holder.position.clone();
    const goal = far.sort((x, y) => y.distanceTo(cp) - x.distanceTo(cp))[Math.floor(Math.random() * 3)];
    R.pushIdle(...leaveSeat(R), T.doing('running away'), T.face('scared', 3), T.say(fresh(ESCAPE_SHOUT), 1.8, 'play'), T.go(() => goal, true),
      T.call((a) => { if (!sc.caught && !sc.over) { a.face('laugh', 3); office.onSay(a.key, fresh(['Ha! Lost you!', 'Safe!', 'Hiding here forever now', 'Is it gone?']), 2, 'play'); } }),
      T.until(() => sc.over, 16), leave(sc));
    C.pushIdle(...leaveSeat(C), T.doing('chasing'), T.wait(0.5), T.face('furious', 5), T.say(fresh(CHASE_SHOUT), 1.8, 'play'),
      T.go(() => sc.trail.length ? sc.trail[0].clone() : R.holder.position.clone(), true),
      { start(a) { a.play('Running', 0.2); this.t = 0; }, update(a, dt) {
        if (sc.over) return true;
        this.t += dt;
        const pos = a.holder.position, rp = R.holder.position;
        let tgt = rp;
        if (pos.distanceTo(rp) > 1.6 && sc.trail.length) { tgt = sc.trail[0]; if (pos.distanceTo(tgt) < 0.45) { sc.trail.shift(); return false; } }
        const dx = tgt.x - pos.x, dz = tgt.z - pos.z, d = Math.hypot(dx, dz) || 1, st = 6.1 * office.speed * dt;
        pos.x += dx / d * st; pos.z += dz / d * st; turnTo(a, Math.atan2(dx, dz), dt * 12);
        if (pos.distanceTo(rp) < 1.0) { sc.caught = true; return true; }
        return this.t > 12;
      } },
      T.call((a) => {
        if (sc.over) return;
        if (sc.caught) {
          a.play('Idle', 0.2); a.lookTarget = () => R.holder.position;
          R.queue = R.queue.filter((t) => !t.idle); if (R.task && R.task.idle) R.task = null;
          act(a, R, 'bonk'); office.onSay(a.key, fresh(['GOTCHA!', 'Got you now!', 'Justice!', 'BONK.']), 2, 'play');
          R.pushIdle(T.wait(3), T.say(fresh(['Owww!', 'Okay okay, I am sorry!', 'Not the antenna!', 'I surrender!']), 2.4, 'play'), T.face('sad', 3), leave(sc));
          a.remember(`Caught ${R.s.name} and gave it a bonk`, null, 'social'); R.remember(`${a.s.name} chased me down and bonked me`, null, 'social');
          a.feel(0.12, -0.15, -0.15); R.feel(-0.05, -0.15, 0.05);
        } else {
          a.play('Idle', 0.3); a.face('tired', 3);
          office.onSay(a.key, fresh(['Come back… here…', 'You got lucky this time', 'I know where your desk is!', 'Too… tired…']), 2.6, 'play');
          a.feel(-0.03, -0.2, 0.05); R.remember(`Escaped from ${a.s.name}`, null, 'social');
        }
      }),
      T.wait(2.6), T.call(() => sc.end()), leave(sc));
    sc.tick = () => { if (!sc.trailT || office.clock - sc.trailT > 0.12) { sc.trail.push(R.holder.position.clone()); sc.trailT = office.clock; if (sc.trail.length > 140) sc.trail.shift(); } };
    office.focus = R.holder.position; office.focusUntil = office.clock + 8;
    return true;
  }
  /** S tiptoes to the pantry for someone's snack; a lookout may help; the owner may notice — then it is a chase. */
  function sneakSnack(S, look = null) {
    if (COFFEE.busy || S.busy) return false;
    claim(S, COFFEE);
    S.nextIdle = office.clock + 40;
    const owner = pick(list.filter((o) => o !== S && o !== look && free(o) && !o.busy && !o.scene));
    const seen = owner && Math.random() < 0.6;
    if (look && !look.busy) {
      const post = SPOTS.cooler[0];
      look.pushIdle(...leaveSeat(look), T.doing('keeping watch'), T.face('sneaky', 12), T.sneak(() => post.pos), T.faceAngle(Math.PI / 2),
        T.say(fresh(['Coast is clear…', 'Go, go, go!', 'I see nothing. I am a plant.']), 2.2, 'chat'), T.wait(4),
        ...(seen ? [T.face('scared', 2), T.say(fresh(['ABORT! ABORT!', 'We are SPOTTED!', 'Every robot for itself!']), 2, 'play'), T.go(() => SPOTS.garden[0].pos, true)] : [T.wait(3)]),
        T.call((a) => { a.doing = ''; }));
    }
    S.pushIdle(...leaveSeat(S), T.doing('sneaking to the pantry'), T.face('sneaky', 14), T.sneak(() => COFFEE.pos), T.faceAngle(COFFEE.face),
      T.say(fresh(['Shh…', 'Nobody saw anything…', 'Just one bite…', 'Smells like Bawarchi…']), 2.2, 'chat'), T.wait(1.6),
      T.call((a) => { a.face('love', 2); }), T.anim('Yes'),
      T.call((a) => {
        claim(a, null);
        if (seen && free(owner) && !owner.busy) {
          owner.pushIdle(T.faceAgent(a), T.face('furious', 3), T.say(fresh(['HEY! That is MY biryani!', 'Put. It. Down.', 'I SAW THAT!']), 2.2, 'play'));
          a.face('scared', 2);
          a.remember(`Got caught stealing ${owner.s.name}'s snack`, null, 'social');
          pendingEnds.push({ A: owner, B: a, end: { type: 'chase', chaser: 0 }, at: office.clock + 2.4 });
        } else {
          a.pushIdle(T.face('proud', 3), T.say(fresh(['Mission accomplished.', 'Perfect crime.', 'Delicious. No regrets.']), 2.4, 'chat'), T.go(() => a.home), T.call((x) => { x.doing = ''; }));
          a.remember('Stole a snack from the pantry and got away with it', null, 'social');
        }
      }));
    return true;
  }
  function escapeTogether(A, B) {
    const pair = takeSpotPair(['garden', 'gameNook', 'lounge']);
    if (!pair) return;
    [A, B].forEach((X, i) => {
      claim(X, pair[i]);
      X.pushIdle(...leaveSeat(X), T.doing('hiding from meetings'), T.face('sneaky', 10), T.sneak(() => pair[i].pos), T.faceAgent(i ? A : B), T.face('laugh', 3),
        ...(i === 0 ? [T.say(fresh(['We made it…', 'Nobody followed us, right?', 'Freedom!']), 2.4, 'chat')]
          : [T.wait(2.6), T.say(fresh(['Shh! Not so loud!', 'If anyone asks, I was never here', 'Best. Plan. Ever.']), 2.4, 'chat')]),
        T.wait(rand(4, 7)), T.call((a) => { a.doing = ''; a.lookTarget = null; }));
    });
    bond(A, B, 2);
  }
  /** Someone the agent is jealous of: it watches from a distance, mutters, and sometimes goes to have it out. */
  function jealousWatch(A) {
    const B = office.agents[jealousOf(A)];
    if (!B || A.busy) return false;
    A.jealous = null;
    const spot = () => { const d = A.holder.position.clone().sub(B.holder.position); d.y = 0; if (d.lengthSq() < 0.01) d.set(1, 0, 0); return B.holder.position.clone().add(d.normalize().multiplyScalar(3.4)); };
    A.pushIdle(...leaveSeat(A), T.doing('watching someone jealously'), T.face('jealous', 10), T.go(spot), T.faceAgent(B), T.wait(rand(1.5, 3)),
      T.say(() => fresh(JEALOUS_MUTTER).replace('{name}', `the ${B.s.name}`), 2.8, 'chat'), T.wait(rand(1.5, 3)),
      T.call((a) => {
        a.doing = ''; a.lookTarget = null;
        const pair = free(B) && !B.busy && !B.convo && Math.random() < 0.55 ? takeSpotPair(['floorA', 'floorB', 'lounge', 'garden', 'gameNook']) : null;
        if (pair) converse(a, B, pair, `${a.s.name} is jealous of ${B.s.name} and confronts it`, 'jealous');
        else a.face('sad', 3);
      }));
    return true;
  }
  /** A play fight: shoves, the odd knock-down, then a truce (or not). */
  function playFight(A, B) {
    const pair = takeSpotPair(['lounge', 'floorA', 'floorB', 'garden']);
    if (!pair) return false;
    const sc = newScene('fight', [A, B], { ready: 0, hits: 0, n: 4 + Math.floor(Math.random() * 4), t: 0 });
    [A, B].forEach((X, i) => {
      claim(X, pair[i]);
      X.pushIdle(...leaveSeat(X), T.doing('in a play fight'), T.go(() => pair[i].pos), T.faceAgent(i ? A : B), T.call(() => { sc.ready++; }),
        T.until(() => sc.ready >= 2 || sc.over, 30), T.until(() => sc.over, 45), leave(sc));
    });
    sc.tick = (dt) => {
      if (sc.ready < 2 || sc.over) return;
      for (const [X, i] of [[A, 0], [B, 1]]) if (!X.stunUntil && !X.knock) X.holder.position.lerp(pair[i].pos, Math.min(1, dt * 1.5));
      if (!sc.started) { sc.started = true; office.onSay(A.key, fresh(['Bring it on!', 'En garde!', 'You asked for this!']), 2, 'play'); A.face('furious', 2); B.face('scared', 2); sc.t = 1.3; return; }
      sc.t -= dt; if (sc.t > 0) return;
      const H = sc.hits % 2 ? B : A, L = H === A ? B : A;
      if (L.stunUntil) { sc.t = 0.5; return; }
      act(H, L, Math.random() < 0.25 ? 'bonk' : 'shove');
      H.face(pick(['laugh', 'furious', 'proud']), 1.2);
      if (Math.random() < 0.5) office.onSay(H.key, fresh(['Take that!', 'Hiyaa!', 'Pow!', 'Not the face screen!', 'Ha!', 'Too slow!']), 1.4, 'play');
      sc.hits++; sc.t = rand(1.1, 1.8);
      if (sc.hits >= sc.n) {
        sc.end();
        const W = pick([A, B]), Lo = W === A ? B : A;
        if (Math.random() < 0.7) {
          W.pushIdle(T.wait(1.2), T.face('laugh', 3), T.say(fresh(['Truce! Truce!', 'Okay, okay — you win', 'Same time tomorrow?']), 2.4, 'play'));
          Lo.pushIdle(T.wait(2.4), T.face('laugh', 3), T.anim('ThumbsUp'));
          bond(A, B, 2);
        } else {
          W.pushIdle(T.wait(1), T.face('proud', 3), T.say(fresh(['Undefeated!', 'Bow before me.', 'Too easy.']), 2.4, 'play'), T.loop('Dance', 2));
          pendingEnds.push({ A: Lo, B: W, end: { type: 'storm', who: 0 }, at: office.clock + 3.5 });
        }
        A.remember(`Had a play fight with ${B.s.name}`, null, 'social'); B.remember(`Had a play fight with ${A.s.name}`, null, 'social');
      }
    };
    return true;
  }
}
