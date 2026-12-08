// Office stage 15: live boards (real numbers only) and the light / dark theme.
import * as THREE from '../../../vendor/three.module.min.js';

export function buildBoards(office) {
  const {
    dark, renderer, scene, hemi, sun, fill, plankTexture, tileTexture, grassTexture, rubberTexture, slabMat, ground,
    floorMat, pantryFloor, serverFloor, carpet, gameFloor, grass, wallMat, trimMat, partMat, pools, boardTex,
    tickerTex, bulbM, world
  } = office;
  Object.assign(office, { drawBoards, setTheme });
  // ------------------------------------------------------------------ live boards (real numbers only)
  let boardSig = '';
  function drawBoards() {
    const c = world.counts || {}, st = world.status || 'idle';
    const sig = JSON.stringify([c.search_results, c.candidates, c.recommended, c.scored, c.rejected, st, world.total, document.documentElement.dataset.theme]);
    if (sig === boardSig) return; boardSig = sig;
    const rows = [['Search results', c.search_results], ['Postings read', c.candidates], ['Analysed', world.total ? `${c.scored || 0} / ${world.total}` : c.scored],
      ['Fit you', c.recommended], ['Not a fit', c.rejected]];
    const label = st === 'running' || st === 'queued' ? 'LIVE · searching' : st === 'completed' ? 'Last search' : st === 'idle' || !st ? 'No search yet' : st;
    { const g = boardTex.image.getContext('2d'), W = 1024, H = 512;
      g.fillStyle = '#14161b'; g.fillRect(0, 0, W, H);
      g.fillStyle = st === 'running' || st === 'queued' ? '#ff7a45' : '#7fd1a3'; g.font = '700 40px system-ui, sans-serif'; g.fillText(label, 48, 74);
      g.font = '500 34px system-ui, sans-serif';
      rows.forEach(([k, v], i) => { g.fillStyle = '#9aa3b2'; g.fillText(k, 48, 150 + i * 70); g.fillStyle = '#ffffff'; g.font = '700 40px system-ui, sans-serif'; g.fillText(v == null || v === '' ? '—' : String(v), 640, 150 + i * 70); g.font = '500 34px system-ui, sans-serif'; });
      boardTex.needsUpdate = true; }
    { const g = tickerTex.image.getContext('2d'), W = 1024, H = 320;
      g.fillStyle = '#14161b'; g.fillRect(0, 0, W, H);
      g.fillStyle = st === 'running' || st === 'queued' ? '#ff7a45' : '#7fd1a3'; g.font = '700 46px system-ui, sans-serif'; g.fillText(label, 40, 82);
      g.fillStyle = '#ffffff'; g.font = '600 60px system-ui, sans-serif';
      g.fillText(`${c.search_results ?? '—'} found · ${c.recommended ?? '—'} fit you`, 40, 196);
      g.fillStyle = '#9aa3b2'; g.font = '500 38px system-ui, sans-serif';
      g.fillText(world.total ? `${c.scored || 0} of ${world.total} analysed` : 'Waiting for the next search', 40, 270);
      tickerTex.needsUpdate = true; }
  }

  // ------------------------------------------------------------------ theme
  let isDarkNow = dark;
  function setTheme(isDark) {
    isDarkNow = isDark;
    for (const [m, fn] of [[floorMat, () => plankTexture(isDark)], [grass, () => grassTexture(isDark)], [gameFloor, () => rubberTexture(isDark)],
      [pantryFloor, () => tileTexture(isDark ? '#3b3a3f' : '#f3efe6', isDark ? '#2f2e33' : '#e2d9c8')],
      [serverFloor, () => tileTexture(isDark ? '#1d2027' : '#c9ced8', isDark ? '#23272f' : '#bcc2cd', 6)]]) {
      if (m.map) m.map.dispose(); m.map = fn(); m.needsUpdate = true;
    }
    const bg = isDark ? 0x15161b : 0xefe9e1;
    scene.background = new THREE.Color(bg);
    scene.fog = new THREE.Fog(bg, 150, 260);
    ground.material.color.set(isDark ? 0x1b1c22 : 0xe8e1d7);
    slabMat.color.set(isDark ? 0x2a2a31 : 0xd9cfc2);
    wallMat.color.set(isDark ? 0x2c2c33 : 0xf4ede4);
    partMat.color.set(isDark ? 0x35353d : 0xe9e0d4);
    trimMat.color.set(isDark ? 0x3a3a43 : 0xd8cabb);
    carpet.color.set(isDark ? 0x2f3850 : 0x6d7fa3);
    hemi.color.set(isDark ? 0xaab4ff : 0xfff6ec); hemi.groundColor.set(isDark ? 0x15151b : 0xc9b8a6);
    hemi.intensity = isDark ? 0.35 : 0.55; sun.intensity = isDark ? 0.9 : 2.4; sun.color.set(isDark ? 0xb8c4ff : 0xfff0dc);
    scene.environmentIntensity = isDark ? 0.28 : 0.5;
    fill.intensity = isDark ? 44 : 16;
    pools.forEach((m, i) => { m.opacity = isDark ? (i === pools.length - 1 ? 0.16 : 0.34) : 0.05; });
    bulbM.emissiveIntensity = isDark ? 3 : 0.35;
    renderer.toneMappingExposure = isDark ? 1.18 : 1.0;
    boardSig = '';
    renderer.shadowMap.needsUpdate = true;
  }
  setTheme(dark);
}
