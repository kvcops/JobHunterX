// Motion hooks: the reduced-motion preference, count-up numbers, mount transitions.
import { html, useState, useEffect, useRef } from '../../lib/preact.js';

// ---------------------------------------------------------------------------- motion hooks
// Motion preference: html[data-motion] = full | reduced | system (system follows the OS setting).
export const reduced = () => {
  const m = document.documentElement.dataset.motion;
  if (m === 'reduced') return true;
  if (m === 'full') return false;
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};

/** Animate a number towards `value` (ease-out cubic). Starts from the previous value, so live counters glide. */
export function useCountUp(value, ms = 900, enabled = true) {
  const target = Number(value) || 0;
  const still = !enabled || reduced();
  const [v, setV] = useState(still ? target : 0);
  const cur = useRef(still ? target : 0);
  useEffect(() => {
    if (still) { cur.current = target; setV(target); return undefined; }
    const from = cur.current;
    const start = performance.now();
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / ms);
      const next = from + (target - from) * (1 - (1 - k) ** 3);
      cur.current = next;
      setV(next);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, still]);
  // Keep the precision of the target (1.6 yrs must not read as 2).
  const dp = Number.isInteger(target) ? 0 : Math.min(2, (String(target).split('.')[1] || '').length);
  return dp ? Number(v.toFixed(dp)) : Math.round(v);
}

export function CountUp({ value, ms }) {
  return html`${useCountUp(value, ms)}`;
}

/** true one frame after mount: lets CSS transitions run from their initial state. */
export function useMounted(enabled = true) {
  const [on, setOn] = useState(!enabled);
  useEffect(() => { if (!enabled) return undefined; const r = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(r); }, []);
  return on;
}
