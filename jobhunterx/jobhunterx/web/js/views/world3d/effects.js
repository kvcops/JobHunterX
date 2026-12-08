// Office stage 5: moving effects — paper piles, flying papers, result cards, paper planes, confetti, music notes.
import * as THREE from '../../../vendor/three.module.min.js';
import { hsl, V, rand } from './constants.js';

export function buildEffects(office) {
  const { scene, owned, M, dyn, rbox, canvasTex, paperM, stations } = office;
  Object.assign(office, { setPile, addToBin, addResultCard, launchPlane, throwConfetti, emitNote });
  // ------------------------------------------------------------------ papers, planes, cards, confetti, notes
  const paperGeo = new THREE.BoxGeometry(0.5, 0.025, 0.66);
  const tweens = [];
  const flying = [];
  function setPile(key, n) {
    const st = stations[key]; st.count = Math.max(0, n);
    const want = Math.min(10, st.count);
    while (st.pile.children.length < want) {
      const p = new THREE.Mesh(paperGeo, paperM);
      p.position.y = st.pile.children.length * 0.03; p.rotation.y = (Math.random() - 0.5) * 0.3; st.pile.add(p);
    }
    while (st.pile.children.length > want) st.pile.remove(st.pile.children[st.pile.children.length - 1]);
  }
  function addToBin(key) {
    const st = stations[key]; if (!st.bin) return;
    st.binCount++;
    if (st.bin.children.length < 6) {
      const p = new THREE.Mesh(paperGeo, paperM); p.scale.setScalar(0.7);
      p.position.set((Math.random() - 0.5) * 0.3, 0.15 + st.bin.children.length * 0.08, (Math.random() - 0.5) * 0.3);
      p.rotation.set(Math.random(), Math.random() * 3, Math.random()); st.bin.add(p);
    }
  }
  const cardM = M(0x67c08a, { emissive: 0x2f8a55, emissiveIntensity: 0.35 });
  function addResultCard() {
    const cards = stations.rank.cards; const i = cards.children.length; if (i >= 8) return;
    const c = rbox(0.62, 0.36, 0.03, cardM, 0.01);
    c.position.set(-0.36 + (i % 2) * 0.72, 2.85 - Math.floor(i / 2) * 0.48, 0.07); c.scale.set(0.01, 0.01, 1); cards.add(c);
    tweens.push({ t: 0, d: 0.5, fn: (k) => c.scale.set(k, k, 1) });
  }
  const planeGeo = new THREE.BufferGeometry();
  planeGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.32, -0.2, 0, -0.16, 0, 0.04, -0.12, 0, 0, 0.32, 0, 0.04, -0.12, 0.2, 0, -0.16], 3));
  planeGeo.computeVertexNormals();
  const planeM = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.8 });
owned.add(planeM);
  /** A paper plane from the Connector's desk out over the garden: a note on its way to a real person. */
  function launchPlane(from) {
    const p = new THREE.Mesh(planeGeo, planeM); p.position.copy(from); scene.add(p);
    const to = V(rand(-2, 14), rand(24, 30), rand(4, 7));
    flying.push({ p, from: from.clone(), to, t: 0, d: 2.6, plane: true });
  }
  const confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.08), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 220);
  owned.add(confetti.material);
confetti.visible = false;
scene.add(dyn(confetti));
  const conf = Array.from({ length: 220 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: rand(2, 6) }));
  { const c = new THREE.Color(); for (let i = 0; i < 220; i++) confetti.setColorAt(i, c.setHSL(Math.random(), 0.85, 0.6)); }
  office.partyUntil = 0;
  function throwConfetti(cx, cz) {
    office.partyUntil = office.clock + 14; confetti.visible = true;
    for (const c of conf) { c.p.set(cx + rand(-6, 6), rand(4, 9), cz + rand(-4, 4)); c.v.set(rand(-0.4, 0.4), rand(-1.6, -0.8), rand(-0.4, 0.4)); c.r.set(rand(0, 6), rand(0, 6), 0); }
  }
  const noteTex = canvasTex(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.font = '700 48px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('♪', 32, 34); });
  const notes = [];
  function emitNote(pos, hue) {
    const m = new THREE.SpriteMaterial({ map: noteTex, color: hsl(hue, 0.8, 0.65), transparent: true, depthWrite: false }); owned.add(m);
    const s = new THREE.Sprite(m); s.scale.setScalar(0.45); s.position.copy(pos); scene.add(s);
    notes.push({ s, t: 0, x0: pos.x, ph: Math.random() * 6 });
  }
  // for the stages that follow
  Object.assign(office, { paperGeo, tweens, flying, confetti, conf, noteTex, notes });
}
