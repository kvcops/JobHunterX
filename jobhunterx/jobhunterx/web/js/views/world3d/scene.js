// Office stage 1: renderer, scene, shared materials and mesh helpers, light, canvas textures.
import * as THREE from '../../../vendor/three.module.min.js';
import { RoomEnvironment } from '../../../vendor/three-addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from '../../../vendor/three-addons/geometries/RoundedBoxGeometry.js';

export function buildScene(office) {
  const { container } = office;
  Object.assign(office, { canvasTex, plankTexture, tileTexture, grassTexture, rubberTexture });
  // ------------------------------------------------------------------ renderer / scene / post-processing
  // Light on memory and GPU: no post-processing (a bloom pass kept several full-size render buffers alive), shadows
  // drawn once (robots use soft blob shadows, so the shadow map only holds furniture that never moves), a pixel ratio
  // of at most 1.5, and plain standard materials (no clearcoat / sheen shader variants).
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
  office.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(office.pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.className = 'aw3d-gl';
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 320);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.5;

  const owned = new Set();
  // identical materials are shared, so static props that look alike merge into one draw call (see bakeStatic);
  // a material that is changed later (theme colours, glowing screens) is made `unique`
  const matCache = new Map();
  const matKey = (kind, color, extra) => kind + JSON.stringify([color, extra], (k, v) => (v && v.isColor ? v.getHex() : v));
  const made = (kind, color, extra, unique, make) => {
    const key = unique ? null : matKey(kind, color, extra);
    if (key && matCache.has(key)) return matCache.get(key);
    const m = make(); owned.add(m); if (key) matCache.set(key, m); else m.userData.unique = true; return m;
  };
  const M = (color, extra = {}, unique = false) => made('S', color, extra, unique, () => new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.03, ...extra }));
  // "polished" surfaces: a standard material with lower roughness (clearcoat/sheen cost a second shading layer per pixel)
  const PHYSICAL_ONLY = ['clearcoat', 'clearcoatRoughness', 'sheen', 'sheenColor', 'transmission'];
  const P = (color, extra = {}, unique = false) => {
    const std = Object.fromEntries(Object.entries(extra).filter(([k]) => !PHYSICAL_ONLY.includes(k)));
    return M(color, { roughness: 0.35, metalness: 0.05, ...std }, unique);
  };
  const glow = (color, k = 1.6) => M(color, { emissive: color, emissiveIntensity: k, roughness: 0.4 });
  const shade = (o) => {
    o.traverse((c) => {
      if (!c.isMesh) return;
      if (!c.geometry.boundingSphere) c.geometry.computeBoundingSphere();
      c.castShadow = c.geometry.boundingSphere.radius > 0.22; c.receiveShadow = true;
    });
    return o;
  };
  const dyn = (o) => { o.userData.dyn = true; return o; };       // moves or changes shape: never baked
  const box = (w, h, d, m) => shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m));
  const rbox = (w, h, d, m, r = 0.05) => shade(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)), m));
  const cyl = (rt, rb, h, m, seg = 24, open = false) => shade(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), m));
  const sphere = (r, m, seg = 20) => shade(new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), m));
  const put = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; scene.add(o); return o; };

  // ------------------------------------------------------------------ light
  const hemi = new THREE.HemisphereLight(0xfff6ec, 0xc9b8a6, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.4);
  sun.position.set(14, 34, 26);
  sun.target.position.set(1, 0, 4.5);
scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 26, bottom: -26, near: 1, far: 110 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  scene.add(sun);
  // one warm fill light for the whole floor. Every extra point light is paid for on every pixel of every lit
  // material, so the rooms get their mood from emissive props (lamps, screens, LEDs, neon) instead of six lamps.
  const fill = new THREE.PointLight(0xffd9b0, 16, 46, 1.4);
fill.position.set(-2, 8, 4);
scene.add(fill);

  // ------------------------------------------------------------------ textures
  function canvasTex(w, h, draw, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
    return t;
  }
  function plankTexture(isDark) {
    return canvasTex(512, 512, (g) => {
      const base = isDark ? [58, 48, 42] : [214, 186, 152];
      for (let row = 0; row < 16; row++) {
        let x = -((row * 97) % 180);
        while (x < 512) {
          const w = 150 + ((row * 31 + Math.abs(x)) % 90);
          const v = ((row * 13 + Math.abs(x) * 7) % 21) - 10;
          g.fillStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v * 0.8})`; g.fillRect(x, row * 32, w, 32);
          for (let k = 0; k < 3; k++) { g.fillStyle = `rgba(0,0,0,${isDark ? 0.06 : 0.035})`; g.fillRect(x + 10, row * 32 + 6 + k * 9, w - 20, 1); }
          g.fillStyle = `rgba(0,0,0,${isDark ? 0.35 : 0.13})`; g.fillRect(x, row * 32, 2, 32);
          x += w;
        }
        g.fillStyle = `rgba(0,0,0,${isDark ? 0.4 : 0.15})`; g.fillRect(0, row * 32 + 31, 512, 1.5);
      }
    }, [8.5, 6]);
  }
  function tileTexture(a, b, n = 8, rep = [3, 3]) {
    return canvasTex(256, 256, (g, w) => {
      const s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = (i + j) % 2 ? a : b; g.fillRect(i * s, j * s, s, s); }
      g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 2;
      for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, w); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
    }, rep);
  }
  function grassTexture(isDark) {
    return canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = isDark ? '#2c4a33' : '#8cc47a'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        const l = isDark ? 18 + Math.random() * 16 : 38 + Math.random() * 22;
        g.fillStyle = `hsl(${100 + Math.random() * 30} ${40 + Math.random() * 20}% ${l}%)`;
        g.fillRect(Math.random() * w, Math.random() * h, 1.5, 3 + Math.random() * 3);
      }
    }, [7, 5]);
  }
  function rubberTexture(isDark) {
    return canvasTex(256, 256, (g, w) => {
      g.fillStyle = isDark ? '#24263a' : '#3d4470'; g.fillRect(0, 0, w, w);
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * w, 2, 2); }
      g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, w - 2);
    }, [6, 3]);
  }
  // for the stages that follow
  Object.assign(office, {
    renderer, scene, camera, envTex, owned, M, P, glow, shade, dyn, box, rbox, cyl, sphere, put, hemi, sun, fill
  });
}
