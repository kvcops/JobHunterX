// Office stage 4: pantry, server room, meeting room, game room, garden.
import * as THREE from '../../../vendor/three.module.min.js';
import { SEAT_H, STOOL_H, BENCH_H, hsl, V } from './constants.js';

export function buildRooms(office) {
  const {
    scene, owned, M, P, glow, shade, dyn, box, rbox, cyl, sphere, put, canvasTex, planterM, plants, wood, darkWood,
    metal, deskAt, monitorAt, chairAt
  } = office;
  Object.assign(office, { drawClock, drawArcade });
  // ------------------------------------------------------------------ pantry
  const white = P(0xf7f5f0, { roughness: 0.3 }), red = M(0xd2483d, { emissive: 0x7a1a12, emissiveIntensity: 0.4 }), teal = P(0x3c8f8a);
  put(rbox(1.0, 1.0, 6.4, darkWood, 0.04), -24.25, 0.5, 6.4);
  put(rbox(1.1, 0.08, 6.5, P(0xe8e2d8, { roughness: 0.25 }), 0.02), -24.25, 1.04, 6.4);
  const coffee = new THREE.Group();
put(coffee, -24.3, 1.08, 4.4);
  { const b = rbox(0.6, 0.8, 0.55, P(0x2a2c31, { metalness: 0.5, roughness: 0.3 }), 0.06); b.position.y = 0.4; coffee.add(b);
    const l = box(0.08, 0.08, 0.02, red); l.position.set(0.31, 0.62, 0); l.rotation.y = Math.PI / 2; coffee.add(l);
    const cup = cyl(0.09, 0.07, 0.14, white, 12); cup.position.set(0.18, 0.08, 0); coffee.add(cup); }
  const kettle = cyl(0.22, 0.26, 0.4, P(0xc0c4cc, { metalness: 0.85, roughness: 0.2 }));
put(kettle, -24.3, 1.28, 5.5);
  put(rbox(1.0, 2.3, 1.0, white, 0.08), -24.2, 1.15, 2.4);                           // fridge
  put(box(0.03, 0.9, 0.06, metal), -23.68, 1.5, 2.15);
  const cooler = new THREE.Group();
put(cooler, -15.8, 0, 10.6);
  { const b = rbox(0.6, 1.1, 0.6, white, 0.06); b.position.y = 0.55; cooler.add(b);
    const bottle = cyl(0.25, 0.25, 0.7, P(0x8fc8ff, { transparent: true, opacity: 0.7, roughness: 0.05 }), 16); bottle.position.y = 1.45; cooler.add(bottle); }
  const tableTop = cyl(0.95, 0.95, 0.08, wood, 40);
put(tableTop, -20, 0.8, 7.2);
  put(cyl(0.08, 0.1, 0.8, metal, 10), -20, 0.4, 7.2);
  for (const x of [-21.25, -18.75]) { put(cyl(0.32, 0.32, 0.08, teal, 16), x, STOOL_H - 0.04, 7.2); put(cyl(0.05, 0.05, STOOL_H - 0.08, metal, 8), x, (STOOL_H - 0.08) / 2, 7.2); }
  const sofa = new THREE.Group();
put(sofa, -21, 0, 10.8, Math.PI);
  { const sm = P(0x9a5d7a, { roughness: 0.9, clearcoat: 0, sheen: 1, sheenColor: new THREE.Color(0xd9a0bf) });
    const seat = rbox(3.0, 0.5, 1.0, sm, 0.15); seat.position.y = SEAT_H.sofa - 0.25; sofa.add(seat);
    const back = rbox(3.0, 0.9, 0.3, sm, 0.12); back.position.set(0, SEAT_H.sofa + 0.25, -0.42); sofa.add(back);
    for (const x of [-1.6, 1.6]) { const a = rbox(0.3, 0.6, 1.0, sm, 0.12); a.position.set(x, SEAT_H.sofa - 0.05, 0); sofa.add(a); } }
  // wall clock (real time) on the pantry wall
  const clockTex = canvasTex(256, 256, () => {});
  const clockMat = new THREE.MeshBasicMaterial({ map: clockTex, transparent: true });
owned.add(clockMat);
  const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), clockMat);
clockFace.position.set(-22.6, 1.85, 1.67);
scene.add(clockFace);
  let clockMinute = -1;
  function drawClock() {
    const d = new Date(); const m = d.getHours() * 60 + d.getMinutes();
    if (m === clockMinute) return; clockMinute = m;
    const c = clockTex.image, g = c.getContext('2d'), r = 120;
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = '#fbfaf7'; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.fill();
    g.lineWidth = 10; g.strokeStyle = '#2b2d33'; g.stroke();
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.lineWidth = i % 3 ? 3 : 7; g.beginPath(); g.moveTo(128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96); g.lineTo(128 + Math.sin(a) * 108, 128 - Math.cos(a) * 108); g.stroke(); }
    const hand = (a, len, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.sin(a) * len, 128 - Math.cos(a) * len); g.stroke(); };
    hand(((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2, 58, 9, '#2b2d33');
    hand(d.getMinutes() / 60 * Math.PI * 2, 86, 6, '#2b2d33');
    g.fillStyle = '#d2483d'; g.beginPath(); g.arc(128, 128, 8, 0, Math.PI * 2); g.fill();
    clockTex.needsUpdate = true;
  }
  const steamM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false });
owned.add(steamM);
  const steam = [];
for (let i = 0; i < 6; i++) { const p = dyn(new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), steamM.clone())); owned.add(p.material); p.visible = false; scene.add(p); steam.push({ p, t: i / 6 }); }
  office.brewing = 0;

  // ------------------------------------------------------------------ server room
  const rackM = P(0x23262d, { metalness: 0.4, roughness: 0.4 });
  const ledMats = [0x44e08a, 0x5aa8ff, 0xffb547].map((c) => M(c, { emissive: c, emissiveIntensity: 1.2 }, true));
  function rack(x, z, ry) {
    const g = new THREE.Group(); put(g, x, 0, z, ry);
    const b = rbox(1.2, 2.8, 0.9, rackM, 0.04); b.position.y = 1.4; g.add(b);
    for (let i = 0; i < 9; i++) {
      const u = box(1.0, 0.04, 0.02, M(0x3a3e47)); u.position.set(0, 0.4 + i * 0.27, 0.46); g.add(u);
      for (let j = 0; j < 3; j++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.05), ledMats[(i + j) % 3]); l.position.set(-0.38 + j * 0.12, 0.5 + i * 0.27, 0.461); g.add(l); }
    }
  }
  for (let i = 0; i < 5; i++) rack(-23.6 + i * 1.6, -10.35, 0);
  for (let i = 0; i < 3; i++) rack(-24.45, -7.6 + i * 1.6, Math.PI / 2);
  { const g = new THREE.Group(); put(g, -16.9, 0, -5.2, -Math.PI / 2); deskAt(g, 1.8, 0.8); monitorAt(g, 205, 0, -0.1); }

  // ------------------------------------------------------------------ meeting room
  put(rbox(1.7, 0.12, 9.2, wood, 0.05), 21, 0.8, -2.6);
  for (const z of [-6.6, 1.4]) put(rbox(0.3, 0.78, 0.3, metal, 0.04), 21, 0.39, z);
  const meetChairs = [];
  for (const z of [-6, -4, -2, 0]) for (const [x, ry] of [[19.55, Math.PI / 2], [22.45, -Math.PI / 2]]) {
    const g = new THREE.Group(); scene.add(g);
    chairAt(g, x, z, ry);
    meetChairs.push({ pos: V(x, z), face: ry, busy: false, h: SEAT_H.chair });
  }
  const boardTex = canvasTex(1024, 512, () => {});
  const tickerTex = canvasTex(1024, 320, () => {});
  for (const [tex, w, h, x, y, z] of [[boardTex, 5.4, 2.7, 21, 2.6, -10.94], [tickerTex, 3.4, 1.06, 0.2, 3.72, -10.96]]) {
    const m = new THREE.MeshBasicMaterial({ map: tex }); owned.add(m);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); s.position.set(x, y, z); scene.add(s);
    put(rbox(w + 0.2, h + 0.2, 0.06, M(0x1b1c21), 0.04), x, y, z - 0.04);
  }
  const loungeBags = [[24.4, 8.2, 0xe2a04a], [25.6, 9.6, 0x4a90c2], [23.4, 9.9, 0x8bbf6a]];
  for (const [x, z, c] of loungeBags) { const b = sphere(0.65, P(c, { roughness: 0.85, clearcoat: 0, sheen: 1 }), 20); b.scale.set(1, 0.6, 1); put(b, x, 0.4, z); }
  put(rbox(0.06, 1.6, 2.8, M(0xfcfcfa), 0.02), 27.0, 2.0, 3.2);                     // whiteboard

  // ------------------------------------------------------------------ game room
  const neon = (txt, color) => canvasTex(512, 160, (g, w, h) => { g.clearRect(0, 0, w, h); g.font = '800 104px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = color; g.shadowBlur = 24; g.fillStyle = color; g.fillText(txt, w / 2, h / 2); g.fillStyle = '#fff'; g.shadowBlur = 0; g.globalAlpha = 0.85; g.fillText(txt, w / 2, h / 2); });
  { const m = new THREE.MeshBasicMaterial({ map: neon('PLAY', '#d77dff'), transparent: true, toneMapped: false }); owned.add(m);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.0), m); s.position.set(-24.95, 2.9, 17.6); s.rotation.y = Math.PI / 2; scene.add(s); }
  const ttBlue = P(0x1f5fa8, { roughness: 0.4 }), lineW = M(0xffffff, { roughness: 0.5 });
  const TT = { x: -14, z: 16, len: 4.2, wid: 2.3, h: 0.95 };
  put(rbox(TT.len, 0.08, TT.wid, ttBlue, 0.03), TT.x, TT.h - 0.04, TT.z);
  put(box(TT.len, 0.005, 0.03, lineW), TT.x, TT.h + 0.003, TT.z);
  for (const [lx, lz] of [[-1.7, -0.95], [1.7, -0.95], [-1.7, 0.95], [1.7, 0.95]]) put(cyl(0.05, 0.05, TT.h - 0.08, metal, 8), TT.x + lx, (TT.h - 0.08) / 2, TT.z + lz);
  { const net = new THREE.Mesh(new THREE.PlaneGeometry(TT.wid + 0.2, 0.18), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, side: THREE.DoubleSide })); owned.add(net.material);
    net.position.set(TT.x, TT.h + 0.09, TT.z); net.rotation.y = Math.PI / 2; scene.add(net); }
  const ball = dyn(sphere(0.07, glow(0xfff4e0, 0.5), 12));
ball.visible = false;
scene.add(ball);
  // foosball
  const FB = { x: -5, z: 19.4 };
  put(rbox(2.4, 0.5, 1.25, P(0x2d6a3e), 0.06), FB.x, 0.95, FB.z);
  put(rbox(2.2, 0.02, 1.05, M(0x3c9a54), 0.01), FB.x, 1.21, FB.z);
  for (const [lx, lz] of [[-1.05, -0.5], [1.05, -0.5], [-1.05, 0.5], [1.05, 0.5]]) put(rbox(0.12, 0.72, 0.12, darkWood, 0.03), FB.x + lx, 0.36, FB.z + lz);
  const rods = [];
  for (let i = 0; i < 4; i++) {
    const r = dyn(new THREE.Group()); put(r, FB.x - 0.75 + i * 0.5, 1.32, FB.z);
    const bar = cyl(0.02, 0.02, 1.7, metal, 6); bar.rotation.x = Math.PI / 2; r.add(bar);
    for (const z of [-0.3, 0, 0.3]) { const man = rbox(0.07, 0.22, 0.09, M(i % 2 ? 0xe3473b : 0x3b7ee3), 0.02); man.position.set(0, -0.08, z); r.add(man); }
    rods.push(r);
  }
  const fball = dyn(sphere(0.045, white, 10));
fball.position.set(FB.x, 1.26, FB.z);
scene.add(fball);
  // arcade cabinets with live screens
  const arcades = [];
  for (const [z, hue] of [[13.8, 290], [15.6, 190]]) {
    const g = new THREE.Group(); put(g, -24.4, 0, z, Math.PI / 2);
    const body = rbox(1.1, 2.3, 0.95, P(hsl(hue, 0.55, 0.32)), 0.06); body.position.y = 1.15; g.add(body);
    const panel = rbox(1.1, 0.12, 0.5, P(0x1a1b22), 0.03); panel.position.set(0, 1.12, 0.6); panel.rotation.x = -0.3; g.add(panel);
    for (const [x, c] of [[-0.25, 0xff4d4d], [0.05, 0x4dd2ff], [0.25, 0xffd84d]]) { const b = cyl(0.05, 0.05, 0.05, glow(c, 0.8), 10); b.position.set(x, 1.2, 0.65); g.add(b); }
    const tex = canvasTex(128, 112, (gg, w, h) => { gg.fillStyle = '#05060a'; gg.fillRect(0, 0, w, h); });
    const sm = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }); owned.add(sm);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.7), sm); scr.position.set(0, 1.75, 0.485); g.add(scr);
    const mq = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.25), glow(hsl(hue, 0.9, 0.6), 1.2)); mq.position.set(0, 2.18, 0.48); g.add(mq);
    arcades.push({ g, tex, busy: false, play: 0, t: 0, score: 0, spot: { pos: V(-23.15, z), face: -Math.PI / 2 } });
  }
  function drawArcade(a, dt) {
    a.t += dt; a.acc = (a.acc || 0) + dt;
    if (a.acc < 1 / 15) return;
    a.acc = 0;
    const g = a.tex.image.getContext('2d'), w = 128, h = 112;
    g.fillStyle = '#05060a'; g.fillRect(0, 0, w, h);
    if (!a.play) { g.fillStyle = `rgba(120,200,255,${0.4 + 0.3 * Math.sin(a.t * 3)})`; g.font = '700 14px monospace'; g.textAlign = 'center'; g.fillText('INSERT', w / 2, h / 2 - 6); g.fillText('COIN', w / 2, h / 2 + 12); a.tex.needsUpdate = true; return; }
    for (let i = 0; i < 18; i++) { g.fillStyle = `hsl(${(i * 40 + a.t * 120) % 360} 90% 60%)`; g.fillRect((i * 37 + a.t * 60) % w, (i * 23 + a.t * (30 + i * 4)) % h, 6, 6); }
    g.fillStyle = '#fff'; g.fillRect(w / 2 - 8 + Math.sin(a.t * 9) * 30, h - 16, 16, 8);
    g.font = '700 11px monospace'; g.textAlign = 'left'; g.fillText(`${Math.floor(a.score)}`, 6, 13);
    a.tex.needsUpdate = true;
  }
  const bagSpots = [];
  for (const [x, z, c] of [[-21.6, 19.7, 0xf06292], [-19.7, 20.0, 0xffb74d]]) { const b = sphere(0.72, P(c, { roughness: 0.85 }), 22); b.scale.set(1, 0.5, 1); put(b, x, 0.2, z); bagSpots.push({ pos: V(x, z), seat: true, face: 0, h: 0.42 }); }
  { const r = new THREE.Mesh(new THREE.CircleGeometry(2.4, 40), M(0x6a4fb3, { roughness: 1 })); r.rotation.x = -Math.PI / 2; r.position.set(-20.5, 0.02, 19.6); r.receiveShadow = true; scene.add(r); }

  // ------------------------------------------------------------------ garden
  const stoneM = M(0xd8d2c8, { roughness: 0.9 });
  for (const [x, z] of [[6, 12.3], [6.1, 13.3], [6.4, 14.3], [7.3, 15.0], [8.4, 14.7], [10.8, 14.6], [12, 15.2]]) { const s = cyl(0.42, 0.42, 0.05, stoneM, 14); s.scale.set(1, 1, 0.8); put(s, x, 0.03, z); }
  const FOUNT = { x: 9, z: 16.5, r: 1.4 };
  put(cyl(FOUNT.r + 0.15, FOUNT.r + 0.25, 0.5, P(0xcfc6b8, { roughness: 0.6 }), 40), FOUNT.x, 0.25, FOUNT.z);
  const water = new THREE.Mesh(new THREE.CircleGeometry(FOUNT.r, 40), P(0x6fb7e0, { roughness: 0.05, metalness: 0.1, transmission: 0, transparent: true, opacity: 0.85, emissive: 0x2a6f99, emissiveIntensity: 0.25 }, true));
  water.rotation.x = -Math.PI / 2;
water.position.set(FOUNT.x, 0.46, FOUNT.z);
scene.add(water);
  put(cyl(0.15, 0.22, 1.1, P(0xcfc6b8), 16), FOUNT.x, 0.75, FOUNT.z);
  put(cyl(0.6, 0.3, 0.16, P(0xcfc6b8), 24), FOUNT.x, 1.35, FOUNT.z);
  const jet = [];
for (let i = 0; i < 10; i++) { const d = sphere(0.05, M(0xbfe6ff, { transparent: true, opacity: 0.8, emissive: 0x6fb7e0, emissiveIntensity: 0.4 }), 6); scene.add(dyn(d)); jet.push({ d, t: i / 10, a: i / 10 * Math.PI * 2 }); }
  const ripples = [];
for (let i = 0; i < 2; i++) { const r = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 })); owned.add(r.material); r.rotation.x = -Math.PI / 2; r.position.set(FOUNT.x, 0.47, FOUNT.z); scene.add(dyn(r)); ripples.push({ r, t: 1 }); }
  const trunkM = M(0x7b5a3f, { roughness: 0.9 });
  function tree(x, z, s = 1, hue = 120) {
    const g = new THREE.Group(); put(g, x, 0, z);
    const t = cyl(0.14 * s, 0.22 * s, 2.2 * s, trunkM, 10); t.position.y = 1.1 * s; g.add(t);
    for (let i = 0; i < 6; i++) { const b = sphere((0.7 + (i % 3) * 0.18) * s, M(hsl(hue + i * 6, 0.42, 0.38 + (i % 3) * 0.06), { roughness: 0.85 }), 14); b.position.set(Math.cos(i * 2.1) * 0.55 * s, (2.5 + (i % 3) * 0.35) * s, Math.sin(i * 2.1) * 0.55 * s); g.add(b); }
    plants.push(g);
  }
  tree(1.6, 20.1, 1.05);
tree(16.6, 20.4, 0.95, 105);
tree(25.6, 19.8, 1.1, 130);
tree(25.4, 12.9, 0.9, 95);
  for (const [x, z, c] of [[3.2, 12.4, 0xf06292], [10.5, 12.4, 0xffd54f], [19.5, 20.3, 0xba68c8], [23.5, 12.5, 0xff8a65]]) {
    put(rbox(1.8, 0.35, 0.8, planterM, 0.06), x, 0.18, z);
    for (let i = 0; i < 7; i++) { const f = sphere(0.1, M(c, { emissive: c, emissiveIntensity: 0.15 }), 8); put(f, x - 0.7 + i * 0.23, 0.45 + (i % 2) * 0.08, z + (i % 3 - 1) * 0.15); }
  }
  const benchM = M(0xa77b52, { roughness: 0.6 });
  { const g = new THREE.Group(); put(g, 14, 0, 19.75, 0);
    const s = rbox(2.6, 0.1, 0.6, benchM, 0.03); s.position.y = BENCH_H - 0.05; g.add(s);
    const b = rbox(2.6, 0.5, 0.08, benchM, 0.03); b.position.set(0, BENCH_H + 0.32, -0.3); b.rotation.x = -0.12; g.add(b);
    for (const x of [-1.1, 1.1]) { const l = rbox(0.1, BENCH_H - 0.07, 0.5, metal, 0.02); l.position.set(x, (BENCH_H - 0.07) / 2, 0); g.add(l); } }
  const benchSpots = [{ pos: V(13.4, 19.65), seat: true, face: 0, h: BENCH_H }, { pos: V(14.6, 19.65), seat: true, face: 0, h: BENCH_H }];
  // swing: an A-frame; the seat swings and whoever sits on it swings with it
  const SW = { x: 21.5, z: 16, top: 3.1 };
  for (const x of [SW.x - 1.3, SW.x + 1.3]) for (const dz of [-0.8, 0.8]) { const l = cyl(0.07, 0.07, 3.3, P(0xe8e2d8), 8); l.position.set(x, 1.55, SW.z + dz / 2); l.rotation.x = dz > 0 ? -0.26 : 0.26; scene.add(l); shade(l); }
  put(cyl(0.08, 0.08, 2.8, P(0xe8e2d8), 10), SW.x, SW.top, SW.z).rotation.z = Math.PI / 2;
  const swing = dyn(new THREE.Group());
swing.position.set(SW.x, SW.top, SW.z);
scene.add(swing);
  for (const x of [-0.42, 0.42]) { const r = cyl(0.015, 0.015, SW.top - 0.44, metal, 5); r.position.set(x, -(SW.top - 0.44) / 2, 0); swing.add(r); }
  const seat = rbox(1.0, 0.07, 0.42, benchM, 0.03);
seat.position.set(0, 0.44 - SW.top, 0);
swing.add(seat);
  const swingSpot = { pos: V(SW.x, SW.z), seat: true, face: 0, busy: false };
  office.swingAmp = 0; office.swingT = 0;
  // fairy lights on poles across the garden (they glow at night)
  const bulbM = M(0xffe2a8, { emissive: 0xffd27a, emissiveIntensity: 1.4 }, true);
  const wireM = new THREE.LineBasicMaterial({ color: 0x3a3a3a });
owned.add(wireM);
  const poles = [[-0.4, 12.2], [15, 12.4], [26.5, 12.2], [-0.4, 20.6], [15, 20.7], [26.5, 20.6]];
  for (const [x, z] of poles) { const p = cyl(0.06, 0.08, 3.4, metal, 8); put(p, x, 1.7, z); }
  for (const [a, b] of [[0, 1], [1, 2], [3, 4], [4, 5], [0, 4], [1, 5]]) {
    const p0 = V(poles[a][0], poles[a][1], 3.35), p1 = V(poles[b][0], poles[b][1], 3.35), n = Math.round(p0.distanceTo(p1) / 0.9);
    const wire = [];
    for (let i = 0; i <= n; i++) { const u = i / n; const q = p0.clone().lerp(p1, u); q.y -= Math.sin(Math.PI * u) * 0.7; wire.push(q); if (i > 0 && i < n) { const bb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), bulbM); bb.position.copy(q); scene.add(bb); } }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wire), wireM));
  }
  // for the stages that follow
  Object.assign(office, {
    clockTex, steam, ledMats, meetChairs, boardTex, tickerTex, TT, ball, FB, rods, fball, arcades, bagSpots, FOUNT,
    water, jet, ripples, benchSpots, SW, swing, seat, swingSpot, bulbM
  });
}
