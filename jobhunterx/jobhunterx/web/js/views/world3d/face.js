// Face screens: the robot's visor face for each expression.
// ---------------------------------------------------------------------------------------------- face screens
/** Draws a face (glowing eyes, sometimes a mouth) for the robot's visor screen. Also used for the small faces on labels. */
export function drawFace(g, W, H, e, blink, look) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  const ox = look * 16, cy = H * 0.47, dx = W * 0.19;
  const L = W / 2 - dx + ox, R = W / 2 + dx + ox;
  const pill = (x, y, w, h) => { const r = Math.min(w, h) / 2; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, r); g.fill(); };
  const arc = (x, y, r, up = true, lw = 9) => { g.lineWidth = lw; g.beginPath(); if (up) g.arc(x, y + r * 0.45, r, Math.PI * 1.15, Math.PI * 1.85); else g.arc(x, y - r * 0.45, r, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); };
  const heart = (x, y, s) => { g.beginPath(); g.moveTo(x, y + s * 0.9); g.bezierCurveTo(x - s * 1.6, y - s * 0.2, x - s * 0.7, y - s * 1.3, x, y - s * 0.45); g.bezierCurveTo(x + s * 0.7, y - s * 1.3, x + s * 1.6, y - s * 0.2, x, y + s * 0.9); g.fill(); };
  const mouth = (kind) => {
    const mx = W / 2 + ox * 0.6, my = H * 0.78;
    g.lineWidth = 6;
    if (kind === 'smile') { g.beginPath(); g.arc(mx, my - 12, 14, Math.PI * 0.2, Math.PI * 0.8); g.stroke(); }
    if (kind === 'open') { g.beginPath(); g.moveTo(mx - 18, my - 8); g.quadraticCurveTo(mx, my + 16, mx + 18, my - 8); g.closePath(); g.fill(); }
    if (kind === 'o') { g.beginPath(); g.ellipse(mx, my, 7, 9, 0, 0, Math.PI * 2); g.fill(); }
    if (kind === 'frown') { g.beginPath(); g.arc(mx, my + 10, 13, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); }
    if (kind === 'flat') { g.beginPath(); g.moveTo(mx - 10, my); g.lineTo(mx + 10, my); g.stroke(); }
    if (kind === 'smirk') { g.beginPath(); g.moveTo(mx - 10, my); g.quadraticCurveTo(mx + 6, my + 4, mx + 14, my - 6); g.stroke(); }
  };
  if (blink && !['happy', 'laugh', 'sleepy', 'love', 'dizzy', 'wink', 'proud', 'sneaky', 'jealous', 'annoyed'].includes(e)) { pill(L, cy, 34, 6); pill(R, cy, 34, 6); return; }
  switch (e) {
    case 'furious': g.fillStyle = '#ff5a4f';
      for (const [x, s] of [[L, 1], [R, -1]]) { g.beginPath(); g.moveTo(x - 19, cy - 16 - 11 * s); g.lineTo(x + 19, cy - 16 + 11 * s); g.lineTo(x + 19, cy + 18); g.lineTo(x - 19, cy + 18); g.closePath(); g.fill(); }
      g.lineWidth = 7; g.strokeStyle = '#ff5a4f'; g.beginPath(); g.moveTo(W / 2 - 22 + ox * 0.6, H * 0.8); for (let k = 1; k <= 4; k++) g.lineTo(W / 2 - 22 + k * 11 + ox * 0.6, H * 0.8 + (k % 2 ? -7 : 0)); g.stroke(); break;
    case 'jealous': for (const x of [L, R]) { pill(x, cy + 6, 34, 14); g.fillStyle = '#000'; g.beginPath(); g.arc(x + 9, cy + 6, 5, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; }
      mouth('smirk'); break;
    case 'sneaky': pill(L, cy + 2, 32, 10); pill(R, cy + 2, 32, 10); mouth('smirk'); break;
    case 'annoyed': g.lineWidth = 8; for (const x of [L, R]) { g.beginPath(); g.moveTo(x - 17, cy - 4); g.lineTo(x + 17, cy - 4); g.stroke(); g.beginPath(); g.arc(x, cy - 4, 15, 0, Math.PI); g.stroke(); }
      mouth('flat'); break;
    case 'happy': arc(L, cy, 20); arc(R, cy, 20); mouth('smile'); break;
    case 'laugh': arc(L, cy - 4, 20, true, 10); arc(R, cy - 4, 20, true, 10); mouth('open'); break;
    case 'proud': arc(L, cy, 20); pill(R, cy + 2, 34, 14); mouth('smirk'); break;
    case 'wink': pill(L, cy, 28, 46); arc(R, cy, 20); mouth('smile'); break;
    case 'love': heart(L, cy, 16); heart(R, cy, 16); mouth('smile'); break;
    case 'sad': g.save(); g.translate(L, cy + 4); g.rotate(-0.25); pill(0, 0, 28, 30); g.restore(); g.save(); g.translate(R, cy + 4); g.rotate(0.25); pill(0, 0, 28, 30); g.restore();
      g.fillStyle = '#9fd8ff'; g.beginPath(); g.ellipse(R + 10, cy + 30, 5, 8, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; mouth('frown'); break;
    case 'angry': for (const [x, s] of [[L, 1], [R, -1]]) { g.beginPath(); g.moveTo(x - 17, cy - 12 - 9 * s); g.lineTo(x + 17, cy - 12 + 9 * s); g.lineTo(x + 17, cy + 20); g.lineTo(x - 17, cy + 20); g.closePath(); g.fill(); } mouth('flat'); break;
    case 'surprised': g.lineWidth = 8; for (const x of [L, R]) { g.beginPath(); g.arc(x, cy, 22, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(x, cy, 8, 0, Math.PI * 2); g.fill(); } mouth('o'); break;
    case 'scared': g.lineWidth = 7; for (const x of [L, R]) { g.beginPath(); g.arc(x, cy, 20, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(x, cy, 5, 0, Math.PI * 2); g.fill(); } mouth('open'); break;
    case 'sleepy': g.lineWidth = 7; for (const x of [L, R]) { g.beginPath(); g.moveTo(x - 17, cy + 4); g.quadraticCurveTo(x, cy + 12, x + 17, cy + 4); g.stroke(); }
      g.font = '700 22px system-ui, sans-serif'; g.fillText('z', W * 0.84, H * 0.3); g.font = '700 15px system-ui, sans-serif'; g.fillText('z', W * 0.92, H * 0.18); break;
    case 'tired': pill(L, cy + 6, 32, 16); pill(R, cy + 6, 32, 16); mouth('flat'); break;
    case 'focused': pill(L, cy, 36, 16); pill(R, cy, 36, 16); break;
    case 'dizzy': g.lineWidth = 5; for (const x of [L, R]) { g.beginPath(); for (let a = 0; a < Math.PI * 5; a += 0.2) { const r = 2 + a * 1.5; g.lineTo(x + Math.cos(a) * r, cy + Math.sin(a) * r); } g.stroke(); } mouth('o'); break;
    default: pill(L, cy, 28, 46); pill(R, cy, 28, 46);
  }
}
