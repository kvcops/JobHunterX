// Draws the JPEG frames of a live browser view on a canvas. Frames that arrive while one is being decoded replace
// each other, so a slow device shows the newest picture instead of falling behind.
// `canvas` is a ref and is read for every frame: the element can appear late (a portal) or be gone (the page was left).
export function framePainter(canvas, onShown) {
  const img = new Image();
  let pending = null; let drawing = false; let stopped = false;
  const draw = (src) => { drawing = true; img.src = src; };
  const next = () => { drawing = false; const src = pending; pending = null; if (src && !stopped) draw(src); };
  img.onload = () => {
    const el = canvas.current;
    if (el && !stopped) {
      if (el.width !== img.width || el.height !== img.height) { el.width = img.width; el.height = img.height; }
      el.getContext('2d').drawImage(img, 0, 0);
      onShown();
    }
    next();
  };
  img.onerror = next;             // one broken frame must not freeze the view
  return {
    show(jpegBase64) { const src = `data:image/jpeg;base64,${jpegBase64}`; if (drawing) pending = src; else draw(src); },
    stop() { stopped = true; pending = null; },
  };
}
