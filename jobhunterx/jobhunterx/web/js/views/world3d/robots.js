// Office stage 8: the robot model, its styling per agent (colours, visor face) and gear.
import * as THREE from '../../../vendor/three.module.min.js';
import { GLTFLoader } from '../../../vendor/three-addons/GLTFLoader.js';
import { ROBOT_URL, ROBOT_HEIGHT, hsl, V3 } from './constants.js';
import { loadSaved } from './memory.js';

export async function loadRobots(office) {
  const { owned, M, P, glow, box, rbox, cyl, sphere, canvasTex } = office;
  Object.assign(office, { styleRobot });
  // ------------------------------------------------------------------ robots
  const gltf = await new GLTFLoader().loadAsync(ROBOT_URL);
  const src = gltf.scene;
  const bbox = new THREE.Box3().setFromObject(src);
  const robotScale = ROBOT_HEIGHT / (bbox.max.y - bbox.min.y);
  const clips = Object.fromEntries(gltf.animations.map((a) => [a.name, a]));
  const ONCE = new Set(['Wave', 'Yes', 'No', 'ThumbsUp', 'Punch', 'Jump', 'Standing', 'Sitting', 'Death', 'WalkJump']);
  office.speed = 1;
  office.runActive = false;
  const pickables = [];
  const saved = loadSaved();
  office.saveDirty = false;
  const faceTextures = [];

  // all nine robots share one skeleton, so their part shapes are identical: build each geometry once and share it
  const geoCache = new Map();
  const geo = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };
  /**
   * Builds one character on the model's skeleton: the original low-poly meshes are hidden and parts are attached to the
   * bones (so every animation still drives them). The look is a machine, not a toy: a satin light-grey shell (head,
   * chest, pelvis, upper arms, thighs) over a dark graphite frame (neck, forearms, shins, hands), dark metal joints,
   * accents in the agent's colour, a glowing chest light, a face screen and the agent's own gear.
   */
  function styleRobot(model, s) {
    const shell = M(0xeceae6, { roughness: 0.42, metalness: 0.08 });
    const frame = M(0x343842, { roughness: 0.4, metalness: 0.55 });
    const accent = M(hsl(s.hue, 0.55, 0.52), { roughness: 0.36, metalness: 0.12 }, true);
    const joint = M(0x1f2228, { roughness: 0.32, metalness: 0.7 });
    const coreM = M(hsl(s.hue, 0.9, 0.62), { emissive: hsl(s.hue, 0.95, 0.6), emissiveIntensity: 2.4, roughness: 0.3 }, true);
    model.traverse((o) => { if (o.isMesh) { o.visible = false; o.userData.hidden = true; } });
    model.updateMatrixWorld(true);
    const bones = {};
    model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
    const B = (n) => bones[n] || bones[n.replace(/([LR])$/, '.$1')];
    const at = (n) => B(n).getWorldPosition(new THREE.Vector3());
    const parts = [];
    const part = (mesh, bone) => { mesh.traverse((c) => { if (c.isMesh) { c.castShadow = false; c.receiveShadow = true; parts.push(c); } }); B(bone).attach(mesh); return mesh; };
    const unitSphere = geo('sphere', () => new THREE.SphereGeometry(1, 16, 12));
    /** a rounded limb from p0 to p1 */
    const limb = (p0, p1, r, m, bone, shrink = 0) => {
      const dir = p1.clone().sub(p0), len = Math.max(0.05, dir.length() - shrink * 2);
      const body = Math.max(0.01, len - r * 2);
      const g = new THREE.Mesh(geo(`cap|${r}|${body.toFixed(3)}`, () => new THREE.CapsuleGeometry(r, body, 4, 12)), m);
      g.position.copy(p0).add(p1).multiplyScalar(0.5);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      return part(g, bone);
    };
    const ball = (p, r, m, bone, sc = [1, 1, 1]) => { const g = new THREE.Mesh(unitSphere, m); g.position.copy(p); g.scale.set(r * sc[0], r * sc[1], r * sc[2]); return part(g, bone); };

    // pelvis, abdomen, chest, belt, chest light, neck
    const hip = at('Hips'), neck = at('Neck'), headB = at('Head');
    ball(hip.clone().add(V3(0, 0.03, 0)), 1, shell, 'Body', [0.27, 0.14, 0.21]);
    ball(V3(0, 0.88, -0.03), 1, frame, 'Body', [0.23, 0.15, 0.19]);
    const torsoC = V3(0, 1.07, -0.03);
    ball(torsoC, 1, shell, 'Body', [0.36, 0.29, 0.27]);
    const belt = new THREE.Mesh(geo('belt', () => new THREE.TorusGeometry(1, 0.11, 10, 28)), accent);
    belt.rotation.x = Math.PI / 2; belt.scale.set(0.28, 0.22, 0.28); belt.position.set(0, 0.79, -0.03); part(belt, 'Body');
    const core = new THREE.Mesh(geo('core', () => new THREE.CircleGeometry(0.075, 24)), coreM); core.position.set(0, 1.12, torsoC.z + 0.262); core.rotation.x = -0.12;
    const coreRing = new THREE.Mesh(geo('coreRing', () => new THREE.TorusGeometry(0.09, 0.016, 8, 24)), accent); coreRing.position.copy(core.position); coreRing.rotation.x = -0.12;
    part(core, 'Body'); part(coreRing, 'Body');
    limb(neck.clone().add(V3(0, -0.04, 0)), headB.clone().add(V3(0, 0.06, 0)), 0.07, frame, 'Body');

    // arms: shell upper arm, graphite forearm and hand
    for (const side of ['L', 'R']) {
      const sh = at(`Shoulder${side}`), el = at(`LowerArm${side}`), wr = at(`Palm2${side}`), mid = at(`Middle1${side}`);
      ball(sh, 0.118, accent, `Shoulder${side}`);
      limb(at(`UpperArm${side}`), el, 0.09, shell, `UpperArm${side}`);
      ball(el, 0.078, joint, `LowerArm${side}`);
      limb(el, wr, 0.072, frame, `LowerArm${side}`, 0.02);
      const hand = new THREE.Mesh(unitSphere, frame);
      hand.position.copy(wr).lerp(mid, 0.45); hand.scale.set(0.11, 0.09, 0.125);
      hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), mid.clone().sub(wr).normalize());
      part(hand, `Palm2${side}`);
    }
    // legs: shell thigh, graphite shin, a solid shoe in the agent's colour
    for (const side of ['L', 'R']) {
      const th = at(`UpperLeg${side}`), kn = at(`LowerLeg${side}`), ft = at(`Foot${side}`);
      limb(th, kn, 0.118, shell, `UpperLeg${side}`);
      ball(kn, 0.092, joint, `LowerLeg${side}`);
      limb(kn, ft.clone().add(V3(0, 0.08, 0)), 0.085, frame, `LowerLeg${side}`, 0.01);
      const shoe = rbox(0.24, 0.14, 0.4, accent, 0.065); shoe.position.copy(ft).add(V3(0, 0.065, 0.08)); part(shoe, `Foot${side}`);
    }

    // head: a helmet with a face screen, ears and an antenna (a little smaller than before: less of a bobble-head)
    const rx = 0.34, ry = 0.29, rz = 0.31;
    const head = new THREE.Group();
    head.position.set(headB.x, headB.y + ry + 0.06, headB.z + 0.02);
    const helmet = new THREE.Mesh(geo('helmet', () => new THREE.SphereGeometry(1, 32, 22)), shell); helmet.scale.set(rx, ry, rz); head.add(helmet);
    const fc = document.createElement('canvas'); fc.width = 256; fc.height = 160;
    const faceTex = new THREE.CanvasTexture(fc); faceTex.colorSpace = THREE.SRGBColorSpace; faceTextures.push(faceTex);
    const faceM = new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.15, metalness: 0.3,
      emissive: hsl(s.hue, 0.85, 0.8), emissiveMap: faceTex, emissiveIntensity: 2.4 });
    owned.add(faceM);
    const visor = new THREE.Mesh(geo('visor', () => new THREE.SphereGeometry(1, 32, 18, Math.PI / 2 - 0.8, 1.6, Math.PI / 2 - 0.52, 1.02)), faceM);
    visor.scale.set(rx * 1.02, ry * 1.02, rz * 1.02); head.add(visor);
    for (const sx of [-1, 1]) {
      const ear = cyl(0.095, 0.095, 0.07, joint, 16); ear.rotation.z = Math.PI / 2; ear.position.set(sx * rx * 0.97, -0.01, -0.02); head.add(ear);
      const ring = new THREE.Mesh(geo('earRing', () => new THREE.TorusGeometry(0.066, 0.015, 6, 18)), coreM); ring.rotation.y = Math.PI / 2; ring.position.set(sx * (rx * 0.97 + 0.04), -0.01, -0.02); head.add(ring);
    }
    const antenna = new THREE.Group(); antenna.position.set(0.09, ry * 0.93, -0.05); head.add(antenna);
    const stalk = cyl(0.011, 0.015, 0.2, joint, 6); stalk.position.y = 0.1; antenna.add(stalk);
    const tipM = M(hsl(s.hue, 0.9, 0.62), { emissive: hsl(s.hue, 0.9, 0.62), emissiveIntensity: 2, roughness: 0.4 }, true);
    const tip = sphere(0.042, tipM, 10); tip.position.y = 0.22; antenna.add(tip);
    gear(s.gear, head, { rx, ry, rz, hue: s.hue });
    part(head, 'Head');
    // gear worn on the body (tie, bow tie, scarf, backpack, lanyard), around the chest
    const body = new THREE.Group(); body.position.set(0, neck.y, torsoC.z);
    if (bodyGear(s.gear, body, s.hue, 0.27)) part(body, 'Body');
    for (const p of parts) p.userData.gear = true;
    return { head, headBase: head.quaternion.clone(), faceTex, fc, tipM, antenna, hand: B('Palm2R'), accent, coreM, parts };
  }
  function gear(kind, head, { rx, ry, rz, hue }) {
    const add = (o, x, y, z) => { o.position.set(x, y, z); head.add(o); return o; };
    if (kind === 'glasses') {
      const fm = P(0x2b2b2f, { metalness: 0.7, roughness: 0.25 });
      for (const sx of [-1, 1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.015, 8, 28), fm); add(r, sx * 0.125, 0.03, rz + 0.025); }
      add(box(0.07, 0.018, 0.018, fm), 0, 0.05, rz + 0.025);
      for (const sx of [-1, 1]) { const arm = box(0.018, 0.018, 0.3, fm); add(arm, sx * 0.22, 0.04, rz - 0.13); arm.rotation.y = sx * -0.28; }
    }
    if (kind === 'cap') {
      const cm = P(hsl(hue + 180, 0.62, 0.5), { roughness: 0.55, clearcoat: 0.2 });
      const crown = new THREE.Mesh(new THREE.SphereGeometry(1, 30, 14, 0, Math.PI * 2, 0, Math.PI / 2), cm); crown.scale.set(rx * 1.05, ry * 0.8, rz * 1.06); add(crown, 0, ry * 0.22, 0);
      const brim = cyl(0.24, 0.24, 0.025, cm, 28); brim.scale.set(1.15, 1, 1); add(brim, 0, ry * 0.3, rz * 0.82);
      add(sphere(0.03, cm, 8), 0, ry * 1.03, 0);
    }
    if (kind === 'fedora') {
      const fm = P(0x3b3530, { roughness: 0.65, clearcoat: 0.1 }), band = M(0x141414);
      const brim = cyl(rx * 1.45, rx * 1.45, 0.025, fm, 36); add(brim, 0, ry * 0.74, 0); brim.rotation.x = 0.06;
      add(cyl(rx * 0.8, rx * 0.9, 0.3, fm, 30), 0, ry * 0.74 + 0.16, 0);
      add(cyl(rx * 0.91, rx * 0.91, 0.06, band, 30), 0, ry * 0.74 + 0.05, 0);
    }
    if (kind === 'headphones') {
      const hm = P(0x1d1f26, { metalness: 0.5, roughness: 0.3 }), pad = P(hsl(hue, 0.6, 0.5));
      add(new THREE.Mesh(new THREE.TorusGeometry(rx * 1.07, 0.028, 8, 32, Math.PI), hm), 0, 0.02, -0.02);
      for (const sx of [-1, 1]) { const cup = cyl(0.13, 0.13, 0.11, pad, 28); cup.rotation.z = Math.PI / 2; add(cup, sx * (rx + 0.06), -0.01, -0.02); }
    }
    if (kind === 'crown') {
      const gold = P(0xf2c14e, { metalness: 0.9, roughness: 0.18, emissive: 0x6b4a10, emissiveIntensity: 0.3 });
      add(cyl(0.16, 0.16, 0.09, gold, 24, true), 0, ry + 0.01, 0);
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(cyl(0, 0.042, 0.11, gold, 6), Math.cos(a) * 0.15, ry + 0.11, Math.sin(a) * 0.15); }
      for (let i = 0; i < 5; i++) { const a = (i + 0.5) / 5 * Math.PI * 2; add(sphere(0.02, glow(0xff4d6d, 0.8), 6), Math.cos(a) * 0.162, ry + 0.01, Math.sin(a) * 0.162); }
    }
    if (kind === 'headset') {
      const hm = P(0x2a2d35, { metalness: 0.5, roughness: 0.3 });
      add(new THREE.Mesh(new THREE.TorusGeometry(rx * 1.04, 0.02, 8, 32, Math.PI), hm), 0, 0.02, -0.02);
      const cup = cyl(0.11, 0.11, 0.07, hm, 24); cup.rotation.z = Math.PI / 2; add(cup, -(rx + 0.03), -0.01, -0.02);
      const boom = cyl(0.011, 0.011, 0.34, hm, 6); boom.rotation.x = Math.PI / 2; boom.rotation.y = 0.55; add(boom, -(rx - 0.05), -0.13, rz * 0.42);
      add(sphere(0.032, glow(hsl(hue, 0.9, 0.6), 1.2), 8), -0.2, -0.17, rz * 0.92);
    }
    if (kind === 'tie') add(cyl(0.011, 0.011, 0.15, M(0xffd23f), 6), rx * 0.92, ry * 0.45, 0.04).rotation.z = 0.6;   // a pencil behind the ear
  }
  /** Gear around the chest; `body` sits at the base of the neck, `fz` is the chest's front surface. */
  function bodyGear(kind, body, hue, fz) {
    const add = (o, x, y, z) => { o.position.set(x, y, z); body.add(o); return o; };
    if (kind === 'tie') {
      const tm = P(hsl(hue + 20, 0.7, 0.45), { roughness: 0.5 });
      add(rbox(0.09, 0.07, 0.05, tm, 0.02), 0, -0.06, fz - 0.04);
      const t = rbox(0.11, 0.34, 0.03, tm, 0.015); add(t, 0, -0.25, fz - 0.005); t.rotation.x = -0.18;
      return true;
    }
    if (kind === 'bowtie') {
      const bm = P(0xd2483d, { roughness: 0.4 });
      for (const sx of [-1, 1]) { const c = cyl(0, 0.08, 0.16, bm, 4); c.rotation.z = sx * Math.PI / 2; add(c, sx * 0.08, -0.06, fz - 0.05); }
      add(sphere(0.035, bm, 8), 0, -0.06, fz - 0.04);
      return true;
    }
    if (kind === 'scarf') {
      const sm = P(0xe0644a, { roughness: 0.9, clearcoat: 0, sheen: 1 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.07, 12, 28), sm); ring.rotation.x = Math.PI / 2; add(ring, 0, -0.02, 0);
      const tail = rbox(0.12, 0.32, 0.05, sm, 0.025); add(tail, 0.09, -0.2, fz - 0.03); tail.rotation.z = 0.12; tail.rotation.x = -0.2;
      return true;
    }
    if (kind === 'cap') {                             // the Scout's little backpack
      add(rbox(0.38, 0.42, 0.18, P(hsl(hue + 180, 0.5, 0.45), { roughness: 0.55 }), 0.07), 0, -0.3, -fz - 0.05);
      return true;
    }
    if (kind === 'headset') {                         // a lanyard with a badge
      const lm = M(hsl(hue, 0.6, 0.45));
      for (const sx of [-1, 1]) { const st = box(0.022, 0.3, 0.01, lm); add(st, sx * 0.07, -0.15, fz - 0.02); st.rotation.z = -sx * 0.25; st.rotation.x = -0.2; }
      add(rbox(0.14, 0.17, 0.02, P(0xffffff), 0.02), 0, -0.33, fz + 0.005).rotation.x = -0.15;
      return true;
    }
    return false;
  }
  const paddleM = P(0xd23c3c, { roughness: 0.5 });
  // a soft contact shadow under each robot (much cheaper than nine more shadow-casting skeletons)
  const blobTex = canvasTex(128, 128, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });
owned.add(blobMat);
  const blobGeo = new THREE.PlaneGeometry(1.5, 1.5);

  const _yaw = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
  // for the stages that follow
  Object.assign(office, {
    src, robotScale, clips, ONCE, pickables, saved, faceTextures, paddleM, blobMat, blobGeo, _yaw, _up
  });
}
