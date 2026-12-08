// Office stage 3: the nine work stations and their props.
import * as THREE from '../../../vendor/three.module.min.js';
import { SEAT_H, STATIONS, hsl } from './constants.js';

export function buildStations(office) {
  const { scene, owned, M, P, glow, shade, dyn, box, rbox, cyl, sphere, canvasTex, trimMat } = office;
  Object.assign(office, { deskAt, monitorAt, chairAt });
  // ------------------------------------------------------------------ station furniture (work floor)
  const wood = M(0xc09469, { roughness: 0.55 }), darkWood = M(0x7d5a3f, { roughness: 0.6 }), metal = M(0x4b4f58, { roughness: 0.35, metalness: 0.6 });
  const paperM = M(0xffffff, { roughness: 0.9 }), chairM = P(0x30343e, { roughness: 0.5 });
  function deskAt(group, w = 2.6, d = 1.1) {
    const top = rbox(w, 0.1, d, wood, 0.04); top.position.y = 1.0; group.add(top);
    for (const sx of [-1, 1]) { const l = rbox(0.08, 0.95, d - 0.15, metal, 0.03); l.position.set(sx * (w / 2 - 0.12), 0.48, 0); group.add(l); }
  }
  function monitorAt(group, hue, x = 0, z = -0.2) {
    const mon = rbox(1.08, 0.68, 0.05, metal, 0.03); mon.position.set(x, 1.58, z); group.add(mon);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.58), M(hsl(hue, 0.55, 0.6), { emissive: hsl(hue, 0.7, 0.45), emissiveIntensity: 0.6 }, true));
    scr.position.set(x, 1.58, z - 0.03); scr.rotation.y = Math.PI; group.add(scr);
    const st = cyl(0.04, 0.04, 0.4, metal, 10); st.position.set(x, 1.22, z); group.add(st);
    const ft = rbox(0.34, 0.03, 0.22, metal, 0.01); ft.position.set(x, 1.06, z); group.add(ft);
    return scr;
  }
  function chairAt(group, x, z, ry = 0, m = chairM) {
    // sized for the robots (knees at ~0.45): the seat top is at SEAT_H.chair
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = ry;
    const seat = rbox(0.82, 0.12, 0.8, m, 0.06); seat.position.y = SEAT_H.chair - 0.06; c.add(seat);
    const back = rbox(0.8, 0.78, 0.1, m, 0.05); back.position.set(0, SEAT_H.chair + 0.4, -0.36); c.add(back);
    const leg = cyl(0.045, 0.045, SEAT_H.chair - 0.1, metal, 8); leg.position.y = (SEAT_H.chair - 0.1) / 2; c.add(leg);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; const sp = box(0.36, 0.04, 0.05, metal); sp.position.set(Math.cos(a) * 0.18, 0.04, Math.sin(a) * 0.18); sp.rotation.y = -a; c.add(sp); }
    group.add(c);
    return c;
  }
  const stations = {};
  for (const s of STATIONS) {
    const g = new THREE.Group();
    g.position.set(s.home[0], 0, s.home[1]);
    g.rotation.y = Math.atan2(s.face[0], s.face[1]);
    scene.add(g);
    const parts = { g };
    const pad = new THREE.Mesh(new THREE.CircleGeometry(2.6, 48), new THREE.MeshBasicMaterial({ color: hsl(s.hue, 0.7, 0.6), transparent: true, opacity: 0.12, depthWrite: false }));
    owned.add(pad.material);
    pad.rotation.x = -Math.PI / 2; pad.position.y = 0.022; g.add(pad); parts.pad = pad;
    // desks sit 0.2 lower than they are modelled (top at ~0.85, elbow height for a seated robot); the legs just go
    // through the floor, where nobody sees them
    const deskG = new THREE.Group(); deskG.position.set(0, -0.2, 1.35); g.add(deskG); parts.desk = deskG;
    chairAt(g, 0, -0.25);
    if (s.prop === 'desk') { deskAt(deskG); parts.screen = monitorAt(deskG, s.hue); }
    if (s.prop === 'board') {
      deskAt(deskG, 2.2, 0.9);
      const bd = rbox(3.2, 2.0, 0.08, M(0xfcfcfa), 0.03); bd.position.set(0, 2.3, -1.9); g.add(bd);
      const fr = rbox(3.4, 0.1, 0.25, trimMat, 0.03); fr.position.set(0, 1.26, -1.86); g.add(fr);
      for (const x of [-1.5, 1.5]) { const l = cyl(0.04, 0.04, 1.3, metal, 8); l.position.set(x, 0.65, -1.9); g.add(l); }
      parts.lines = [];
      for (let i = 0; i < 5; i++) {
        const w = 0.6 + ((i * 7) % 5) * 0.32;
        const l = box(w, 0.08, 0.02, M(hsl(s.hue + i * 35, 0.6, 0.5))); l.position.set(-1.0 + w / 2, 2.95 - i * 0.3, -1.85); g.add(dyn(l)); parts.lines.push(l);
      }
    }
    if (s.prop === 'portal') {
      deskAt(deskG, 2.0, 0.9);
      const globe = dyn(sphere(0.36, P(hsl(s.hue, 0.6, 0.6), { emissive: hsl(s.hue, 0.7, 0.35), emissiveIntensity: 0.4 }), 24)); globe.position.set(0.5, 1.45, 0); deskG.add(globe); parts.globe = globe;
      const arch = new THREE.Group(); arch.position.set(0, 0, -3.15); g.add(arch);
      const ringM = M(hsl(s.hue, 0.8, 0.55), { emissive: hsl(s.hue, 0.9, 0.5), emissiveIntensity: 1.1 }, true);
      const ring = shade(new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.14, 14, 48, Math.PI), ringM)); ring.position.y = 1.9; arch.add(ring);
      for (const x of [-1.3, 1.3]) { const p = cyl(0.14, 0.14, 1.9, ringM, 12); p.position.set(x, 0.95, 0); arch.add(p); }
      const veil = new THREE.Mesh(new THREE.PlaneGeometry(2.45, 3.1), new THREE.MeshBasicMaterial({ color: hsl(s.hue, 0.95, 0.75), transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
      owned.add(veil.material); veil.position.set(0, 1.55, 0.02); arch.add(veil);
      parts.portal = { arch, veil, ringM };
    }
    if (s.prop === 'shelf') {
      deskAt(deskG, 2.2, 0.9);
      const sh = rbox(3.0, 3.2, 0.7, darkWood, 0.04); sh.position.set(0, 1.6, -2.4); g.add(sh);
      for (let r = 0; r < 4; r++) for (let i = 0; i < 8; i++) {
        const bk = box(0.26, 0.5 + ((i * 7 + r) % 3) * 0.1, 0.5, M(hsl(s.hue + i * 41 + r * 70, 0.45, 0.55)));
        bk.position.set(-1.15 + i * 0.33, 0.45 + r * 0.76, -2.05); g.add(bk);
      }
    }
    if (s.prop === 'sorter') {
      deskAt(deskG, 3.0, 1.2);
      for (let i = 0; i < 3; i++) { const t = rbox(0.75, 0.08, 0.9, M(hsl(s.hue + i * 25, 0.5, 0.6)), 0.03); t.position.set(0.3 + i * 0.85 - 0.85, 1.1, 0); deskG.add(t); }
    }
    if (s.prop === 'stamp') {
      deskAt(deskG, 2.4, 1.0);
      const stamp = dyn(new THREE.Group()); stamp.position.set(0.55, 1.06, 0.0); deskG.add(stamp);
      const sb = cyl(0.22, 0.26, 0.14, P(hsl(s.hue, 0.6, 0.42))); sb.position.y = 0.07; stamp.add(sb);
      const sh = cyl(0.07, 0.09, 0.42, wood, 10); sh.position.y = 0.35; stamp.add(sh);
      const kn = sphere(0.13, wood, 12); kn.position.y = 0.6; stamp.add(kn);
      parts.stamp = stamp;
    }
    if (s.prop === 'chart') {
      deskAt(deskG); parts.screen = monitorAt(deskG, s.hue, -0.4);
      parts.bars = [];
      for (let i = 0; i < 4; i++) {
        const b = box(0.2, 1, 0.2, M(hsl(s.hue + i * 15, 0.65, 0.55), { emissive: hsl(s.hue, 0.6, 0.3), emissiveIntensity: 0.25 }));
        b.position.set(0.55 + (i % 2) * 0.28, 1.2, -0.15 + Math.floor(i / 2) * 0.28); b.scale.y = 0.15; deskG.add(dyn(b)); parts.bars.push(b);
      }
    }
    if (s.prop === 'podium') {
      for (const [x, h, c] of [[0, 1.0, 0.82], [-0.95, 0.68, 0.72], [0.95, 0.45, 0.66]]) { const st = rbox(0.92, h, 0.92, P(hsl(s.hue, 0.4, c)), 0.05); st.position.set(x, h / 2, 1.5); g.add(st); }
      const gold = P(0xe7b54a, { metalness: 0.85, roughness: 0.22, emissive: 0x6b4a10, emissiveIntensity: 0.25 });
      const trophy = dyn(new THREE.Group()); trophy.position.set(0, 1.0, 1.5); g.add(trophy);
      const tb = cyl(0.22, 0.28, 0.14, gold); tb.position.y = 0.07; trophy.add(tb);
      const stem = cyl(0.06, 0.08, 0.35, gold, 10); stem.position.y = 0.3; trophy.add(stem);
      const cup = cyl(0.34, 0.14, 0.5, gold); cup.position.y = 0.72; trophy.add(cup);
      parts.trophy = trophy;
      parts.board = new THREE.Group(); parts.board.position.set(-2.2, 0, 0.4); parts.board.rotation.y = 0.55; g.add(parts.board);
      const bb2 = rbox(1.6, 2.2, 0.08, M(0x2f3440), 0.03); bb2.position.y = 2.0; parts.board.add(bb2);
      const bl = box(0.1, 1.0, 0.1, metal); bl.position.y = 0.5; parts.board.add(bl);
      parts.cards = dyn(new THREE.Group()); parts.board.add(parts.cards);
    }
    if (s.prop === 'network') {
      // the Connector: a laptop, a tray of letters and a cork board of people joined by red string
      deskAt(deskG, 2.6, 1.05);
      const lap = new THREE.Group(); lap.position.set(-0.2, 1.05, 0.05); deskG.add(lap);
      const base = rbox(0.86, 0.04, 0.58, metal, 0.015); base.position.y = 0.02; lap.add(base);
      const lid = new THREE.Group(); lid.position.set(0, 0.04, -0.28); lid.rotation.x = -0.32; lap.add(lid);
      const lb = rbox(0.86, 0.56, 0.03, metal, 0.015); lb.position.y = 0.28; lid.add(lb);
      parts.screen = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.48), M(hsl(s.hue, 0.5, 0.6), { emissive: hsl(s.hue, 0.7, 0.45), emissiveIntensity: 0.6 }, true));
      parts.screen.position.set(0, 0.28, 0.017); lid.add(parts.screen);
      const tray = rbox(0.6, 0.08, 0.42, darkWood, 0.02); tray.position.set(0.85, 1.09, 0.05); deskG.add(tray);
      const envM = M(0xfff4dc, { roughness: 0.9 });
      for (let i = 0; i < 4; i++) { const e = box(0.5, 0.02, 0.32, envM); e.position.set(0.85, 1.15 + i * 0.025, 0.05); e.rotation.y = (i - 1.5) * 0.08; deskG.add(e); }
      const cork = rbox(2.8, 1.7, 0.08, M(0xc8a27a, { roughness: 1 }), 0.03); cork.position.set(0, 2.25, -1.9); g.add(cork);
      const frame = rbox(2.92, 1.82, 0.05, darkWood, 0.03); frame.position.set(0, 2.25, -1.95); g.add(frame);
      for (const x of [-1.3, 1.3]) { const l = cyl(0.04, 0.04, 1.4, metal, 8); l.position.set(x, 0.7, -1.9); g.add(l); }
      const pts = [[-1.0, 2.75], [-0.1, 2.85], [0.9, 2.7], [-0.75, 1.85], [0.3, 1.95], [1.05, 1.8]];
      parts.people = [];
      pts.forEach(([x, y], i) => {
        const t = canvasTex(96, 120, (gg, w, h) => { gg.fillStyle = '#fff'; gg.fillRect(0, 0, w, h); gg.fillStyle = `hsl(${(i * 67) % 360} 55% 62%)`; gg.fillRect(6, 6, w - 12, h - 30); gg.fillStyle = '#fff'; gg.beginPath(); gg.arc(w / 2, 42, 17, 0, Math.PI * 2); gg.fill(); gg.beginPath(); gg.ellipse(w / 2, 86, 28, 18, 0, Math.PI, 0); gg.fill(); gg.fillStyle = '#555'; gg.fillRect(16, h - 18, w - 32, 5); });
        const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }); owned.add(m);
        const c = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.48), m); c.position.set(x, y, -1.85); c.rotation.z = (i % 2 ? 1 : -1) * 0.06; g.add(dyn(c)); parts.people.push(c);
        const pin = sphere(0.035, glow(0xe0483d, 0.4), 8); pin.position.set(x, y + 0.22, -1.83); g.add(pin);
      });
      const stringM = M(0xd2483d, { emissive: 0x8a1a12, emissiveIntensity: 0.5 });
      for (const [a, b] of [[0, 1], [1, 2], [0, 3], [1, 4], [2, 5], [3, 4], [4, 5], [1, 5]]) {
        const p0 = new THREE.Vector3(pts[a][0], pts[a][1] + 0.22, -1.82), p1 = new THREE.Vector3(pts[b][0], pts[b][1] + 0.22, -1.82);
        const len = p0.distanceTo(p1), st = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 5), stringM);
        st.position.copy(p0).add(p1).multiplyScalar(0.5); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize()); g.add(st);
      }
    }
    const pile = dyn(new THREE.Group()); pile.position.set(-0.75, 1.07, 0.1); deskG.add(pile); parts.pile = pile; parts.count = 0;
    if (s.key === 'validate' || s.key === 'match') {
      // on the left of the desk: the walk out to the front of the desk passes on the right (sideOut → sideFront)
      const bin = cyl(0.42, 0.34, 0.8, P(0x6b717c), 24, true); bin.position.set(-1.9, 0.4, 1.1); g.add(bin);
      parts.bin = dyn(new THREE.Group()); parts.bin.position.set(-1.9, 0, 1.1); g.add(parts.bin); parts.binCount = 0;
    }
    stations[s.key] = parts;
  }
  // for the stages that follow
  Object.assign(office, { wood, darkWood, metal, paperM, stations });
}
