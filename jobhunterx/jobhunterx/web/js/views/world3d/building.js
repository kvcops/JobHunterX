// Office stage 2: the building — slab, floors, walls, glass, room plates, light pools, rug, plants.
import * as THREE from '../../../vendor/three.module.min.js';

export function buildBuilding(office) {
  const { scene, owned, M, P, box, rbox, cyl, sphere, put, canvasTex } = office;
  // ------------------------------------------------------------------ building (a diorama on a slab)
  const slabMat = M(0xd9cfc2, { roughness: 0.9 }, true);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(150, 64), M(0xe6ded3, { roughness: 1 }, true));
  ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.72;
ground.receiveShadow = true;
scene.add(ground);
  put(rbox(52.8, 0.7, 33.2, slabMat, 0.3), 1, -0.36, 4.75);
  const floorMat = M(0xffffff, { roughness: 0.62 }, true);
  const pantryFloor = M(0xffffff, { roughness: 0.5 }, true), serverFloor = M(0xffffff, { roughness: 0.45, metalness: 0.15 }, true), carpet = M(0x6d7fa3, { roughness: 0.98 }, true);
  const gameFloor = M(0xffffff, { roughness: 0.85 }, true), grass = M(0xffffff, { roughness: 0.95 }, true);
  const zone = (x0, x1, z0, z1, m, y = 0.008) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), m); p.rotation.x = -Math.PI / 2; p.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); p.receiveShadow = true; scene.add(p); return p; };
  zone(-25, 15, -11.5, 11.5, floorMat);
  zone(-25, -15, 1.5, 11.5, pantryFloor, 0.01);
zone(-25, -15, -11.5, -1, serverFloor, 0.01);
zone(15, 27, -11.5, 11.5, carpet, 0.01);
  zone(-25, -1, 11.5, 21, gameFloor, 0.01);
zone(-1, 27, 11.5, 21, grass, 0.01);

  const wallMat = M(0xf4ede4, { roughness: 0.85 }, true), trimMat = M(0xd8cabb, {}, true), partMat = M(0xe9e0d4, { roughness: 0.85 }, true);
  const glass = M(0xbfe0ff, { emissive: 0x9fd0ff, emissiveIntensity: 0.45, roughness: 0.15 });
  const glassPane = new THREE.MeshStandardMaterial({ color: 0xd5ebff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.2, depthWrite: false });
  owned.add(glassPane);
  put(box(52.5, 4.6, 0.5, wallMat), 1, 2.3, -11.25);                               // north
  put(box(0.5, 4.6, 32.5, wallMat), -25.25, 2.3, 4.75);                            // west (pantry, game room)
  put(box(0.5, 4.6, 23, wallMat), 27.25, 2.3, 0);                                  // east (meeting room)
  put(box(52.5, 0.28, 0.12, trimMat), 1, 0.14, -10.95);
  for (const x of [5.6, 12]) { put(box(3.4, 2.1, 0.08, glass), x, 2.6, -10.98); put(box(3.6, 0.12, 0.2, trimMat), x, 1.5, -10.95); }
  put(box(0.08, 2.1, 3.4, glass), -24.98, 2.6, 6.8);                              // pantry window
  // interior walls are low (2.4) so the camera sees into every room
  const part = (x, z, w, d) => put(box(w, 2.4, d, partMat), x, 1.2, z);
  part(-15, -5.85, 0.3, 10.3);
part(-15, 6.7, 0.3, 9.6);                           // west partition, door at z ≈ 0.6
  part(-23.05, -1, 3.9, 0.3);
part(-16.95, -1, 3.9, 0.3);                          // server room wall, door at x ≈ -20
  part(-23.05, 1.5, 3.9, 0.3);
part(-16.95, 1.5, 3.9, 0.3);                        // pantry wall, door at x ≈ -20
  function glassWall(x0, z0, x1, z1, h = 2.6) {
    const len = Math.hypot(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, ry = Math.atan2(x1 - x0, z1 - z0);
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, len), glassPane); g.position.set(cx, h / 2, cz); g.rotation.y = ry; scene.add(g);
    for (const y of [h, 0.06]) { const t = box(0.14, 0.1, len, trimMat); t.position.set(cx, y, cz); t.rotation.y = ry; scene.add(t); }
  }
  glassWall(15, -11, 15, 6.3);
glassWall(15, 8.9, 15, 11.5);                        // meeting room, door at z ≈ 7.6
  glassWall(-25, 11.5, -7.2, 11.5);
glassWall(-4.8, 11.5, -1, 11.5);                // game room, door at x ≈ -6
  glassWall(-1, 11.5, -1, 15.8);
glassWall(-1, 18.2, -1, 21);                       // game room ↔ garden, door at z ≈ 17
  glassWall(15, 11.5, 27, 11.5);                                                    // meeting room ↔ garden
  // garden: hedges to the work floor (gate at x ≈ 6), a low glass balustrade on the open sides
  const hedgeM = M(0x4f8f5a, { roughness: 0.95 }), planterM = M(0xb9a58d, { roughness: 0.8 });
  for (const [x0, x1] of [[-1, 4.9], [7.1, 15]]) {
    const w = x1 - x0, c = (x0 + x1) / 2;
    put(rbox(w, 0.55, 0.7, planterM, 0.08), c, 0.28, 11.5);
    const hd = rbox(w - 0.1, 0.6, 0.6, hedgeM, 0.25); put(hd, c, 0.85, 11.5);
  }
  const balM = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, roughness: 0.05, transparent: true, opacity: 0.25, depthWrite: false });
owned.add(balM);
  for (const [cx, cz, w, d] of [[13, 21, 28, 0.06], [27, 16.25, 0.06, 9.5]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), balM); b.position.set(cx, 0.55, cz); scene.add(b);
    put(box(w + 0.05, 0.08, d + 0.1, trimMat), cx, 1.12, cz);
  }
  // room name plates
  function plate(text, x, z, ry = 0, y = 2.15) {
    const t = canvasTex(512, 128, (g, w, h) => { g.fillStyle = '#1f2026'; g.beginPath(); g.roundRect(0, 0, w, h, 26); g.fill(); g.fillStyle = '#fff'; g.font = '600 56px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2); });
    const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.88 }); owned.add(m);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.38), m); p.position.set(x, y, z); p.rotation.y = ry; scene.add(p);
  }
  plate('Pantry', -18.2, 1.68);
plate('Server room', -18.2, -0.83);
plate('Meeting room', 15.08, 4.6, Math.PI / 2);
  plate('Game room', -10, 11.58, 0, 2.2);
plate('Garden', 4.2, 11.88, 0, 1.45);

  // each room's lamp as a soft pool of coloured light painted on its floor: no light source, so it costs a few pixels
  // instead of a lighting term on every lit pixel of the office (strong at night, faint by day; see setTheme)
  const poolTex = canvasTex(128, 128, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
  const pools = [[-20, 6.5, 6.5, 0xffa95c], [-20, -6.3, 6, 0x4f8cff], [21, -1.5, 9, 0xffe2b8], [-13, 16.2, 9, 0xb46bff], [12.5, 16.2, 10, 0xffc870], [0, 1, 12, 0xffd2a0]]
    .map(([x, z, r, c]) => {
      const m = new THREE.MeshBasicMaterial({ map: poolTex, color: c, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      owned.add(m);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), m); p.rotation.x = -Math.PI / 2; p.position.set(x, 0.024, z); p.renderOrder = 1; scene.add(p);
      return m;
    });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(13, 7.5), M(0xc96f4a, { roughness: 0.95 }));
  rug.rotation.x = -Math.PI / 2;
rug.position.set(0, 0.014, 0.6);
rug.receiveShadow = true;
scene.add(rug);
  const rugIn = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 6.1), M(0xe6c4a0, { roughness: 0.95 }));
  rugIn.rotation.x = -Math.PI / 2;
rugIn.position.set(0, 0.018, 0.6);
rugIn.receiveShadow = true;
scene.add(rugIn);
  const leafMs = [M(0x4f8f5a, { roughness: 0.8 }), M(0x5fa06a, { roughness: 0.8 }), M(0x3f7d4c, { roughness: 0.8 })], potM = P(0xb5684a, { roughness: 0.6, clearcoat: 0.3 });
  const plants = [];
  function plant(x, z, s) {
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    const p = cyl(0.5 * s, 0.36 * s, 0.75 * s, potM, 28); p.position.y = 0.38 * s; g.add(p);
    const rim = cyl(0.53 * s, 0.53 * s, 0.08 * s, potM, 28); rim.position.y = 0.76 * s; g.add(rim);
    for (let i = 0; i < 7; i++) { const b = sphere((0.42 + (i % 3) * 0.08) * s, leafMs[i % 3], 14); b.position.set(Math.cos(i * 1.9) * 0.3 * s, (1.0 + i * 0.2) * s, Math.sin(i * 1.9) * 0.3 * s); b.scale.set(1, 1.2, 1); g.add(b); }
    plants.push(g);
  }
  for (const [x, z, s] of [[-14, -10, 1.2], [14, -10, 1.0], [-14, 10.4, 1.1], [13.8, 10.6, 0.9], [26.2, 10.6, 1.1], [-15.9, -1.9, 0.8], [-24.2, 11, 0.8]]) plant(x, z, s);
  // for the stages that follow
  Object.assign(office, {
    slabMat, ground, floorMat, pantryFloor, serverFloor, carpet, gameFloor, grass, wallMat, trimMat, partMat,
    planterM, pools, plants
  });
}
