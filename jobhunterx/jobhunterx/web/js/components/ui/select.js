// Portal-rendered select and combo input (never clipped by scrolling panes).
import { html, render, useState, useEffect, useRef, useId } from '../../lib/preact.js';
import { Icon } from './icons.js';

// ---------------------------------------------------------------------------- portal + select
/** Renders children into <body> so dropdowns are never clipped by scrolling panes or transformed cards. */
export function Portal({ children }) {
  const host = useRef(null);
  if (!host.current) { host.current = document.createElement('div'); host.current.className = 'portal'; }
  useEffect(() => {
    document.body.appendChild(host.current);
    return () => { render(null, host.current); host.current.remove(); };
  }, []);
  useEffect(() => { render(children, host.current); });
  return null;
}

/**
 * Styled dropdown replacing native <select>. options: [[value, label, hint?], ...].
 * Keyboard: ↑/↓ move, Enter/Space pick, Esc closes, typing a letter jumps.
 */
export function Select({ value, options, onChange, label, id, size, disabled, icon, block, tone }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState(null);
  const wrap = useRef();
  const btn = useRef();
  const idx = options.findIndex((o) => String(o[0]) === String(value));
  const cur = options[idx];
  const place = () => {
    const r = btn.current.getBoundingClientRect();
    const h = Math.min(320, options.length * 38 + 12);
    const below = window.innerHeight - r.bottom - 12;
    const up = below < h && r.top > below;
    setPos({ left: Math.min(r.left, window.innerWidth - Math.max(r.width, 200) - 8), width: r.width,
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }), up });
  };
  const show = () => { if (disabled) return; place(); setHi(idx < 0 ? 0 : idx); setOpen(true); };
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrap.current.contains(e.target) && !e.target.closest('.select-list')) setOpen(false); };
    const onScroll = (e) => { if (!(e.target.closest && e.target.closest('.select-list'))) setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => { document.removeEventListener('pointerdown', onDown, true); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll); };
  }, [open]);
  const pick = (v) => { setOpen(false); if (String(v) !== String(value)) onChange(v); btn.current && btn.current.focus(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { show(); return; }
      setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) pick(options[hi][0]); else show();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault(); e.stopPropagation(); setOpen(false);
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const j = options.findIndex((o) => String(o[1]).toLowerCase().startsWith(e.key.toLowerCase()));
      if (j >= 0) { if (open) setHi(j); else onChange(options[j][0]); }
    }
  };
  const listId = `${useId()}-list`;
  return html`<div class=${`select ${size === 'sm' ? 'select-sm' : ''} ${block ? 'select-block' : ''} ${open ? 'open' : ''} ${tone || ''}`} ref=${wrap}>
    <button type="button" id=${id} ref=${btn} class="select-btn" role="combobox" aria-haspopup="listbox" aria-expanded=${open ? 'true' : 'false'}
      aria-controls=${listId} aria-label=${label} disabled=${disabled} onClick=${() => (open ? setOpen(false) : show())} onKeyDown=${onKey}>
      ${tone ? html`<span class="select-dot"></span>` : icon ? html`<${Icon} name=${icon} size=${15} />` : null}
      <span class="select-value">${cur ? cur[1] : 'Choose…'}</span>
      <svg class="select-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
    </button>
    ${open && pos ? html`<${Portal}><ul id=${listId} class=${`select-list ${pos.up ? 'up' : ''}`} role="listbox" aria-label=${label}
        style=${{ left: `${pos.left}px`, minWidth: `${Math.max(pos.width, 180)}px`, ...(pos.up ? { bottom: `${pos.bottom}px` } : { top: `${pos.top}px` }) }}>
      ${options.map(([v, l, hint], i) => html`<li key=${String(v)} role="option" aria-selected=${i === idx ? 'true' : 'false'}
          class=${`${i === hi ? 'hi' : ''} ${i === idx ? 'sel' : ''}`} style=${{ '--i': i }} onPointerEnter=${() => setHi(i)} onClick=${() => pick(v)}>
        <span class="opt-text"><span>${l}</span>${hint ? html`<small>${hint}</small>` : null}</span>
        ${i === idx ? html`<${Icon} name="check" size=${15} />` : null}</li>`)}
    </ul></${Portal}>` : null}
  </div>`;
}

/**
 * Text field with a styled suggestion list under it: type anything, or pick a suggestion (replaces the browser's
 * <datalist>, which cannot be styled and on phones shows as a bare grey strip). The list opens on focus with every
 * suggestion, narrows while typing, and picking one puts exactly that suggestion in the field.
 * Keyboard: ↑/↓ move, Enter picks, Esc closes.
 */
export function ComboInput({ id, value, onChange, options = [], placeholder, autocomplete = 'off', onBlur, label }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [hi, setHi] = useState(-1);
  const [pos, setPos] = useState(null);
  const input = useRef();
  const q = String(value || '').trim().toLowerCase();
  const all = [...new Set(options.filter((o) => o && String(o).trim()).map((o) => String(o).trim()))];
  const shown = (typed && q
    ? [...all.filter((o) => o.toLowerCase().startsWith(q)), ...all.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q))]
    : all).slice(0, 80);
  const place = () => {
    const el = input.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const up = below < 180 && r.top > below;
    setPos({ left: r.left, width: r.width, up, max: Math.max(120, Math.min(280, (up ? r.top : below) - 12)),
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
  };
  useEffect(() => {
    if (!open) return undefined;
    // follow the field (page scroll, phone keyboard opening) instead of closing under the user's finger
    const onMove = (e) => { if (!(e.target && e.target.closest && e.target.closest('.combo-list'))) place(); };
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => { window.removeEventListener('scroll', onMove, true); window.removeEventListener('resize', onMove); };
  }, [open]);
  const pick = (o) => { onChange(o); setOpen(false); setTyped(false); setHi(-1); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { place(); setOpen(true); return; }
      const n = shown.length;
      if (n) setHi((h) => (e.key === 'ArrowDown' ? (h + 1) % n : (h <= 0 ? n - 1 : h - 1)));
    } else if (e.key === 'Enter' && open && hi >= 0 && shown[hi]) {
      e.preventDefault(); pick(shown[hi]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault(); e.stopPropagation(); setOpen(false);
    }
  };
  const listId = `${useId()}-list`;
  return html`<div class="combo">
    <input id=${id} ref=${input} class="input" value=${value || ''} placeholder=${placeholder} autocomplete=${autocomplete} aria-label=${label}
      role="combobox" aria-autocomplete="list" aria-expanded=${open && shown.length ? 'true' : 'false'} aria-controls=${listId}
      onFocus=${() => { place(); setTyped(false); setHi(-1); setOpen(true); }}
      onClick=${() => { if (!open) { place(); setOpen(true); } }}
      onInput=${(e) => { onChange(e.currentTarget.value); setTyped(true); setHi(-1); place(); setOpen(true); }}
      onKeyDown=${onKey} onBlur=${(e) => { setOpen(false); if (onBlur) onBlur(e); }} />
    ${open && pos && shown.length ? html`<${Portal}><ul id=${listId} class=${`select-list combo-list ${pos.up ? 'up' : ''}`} role="listbox" aria-label=${label || placeholder}
        style=${{ left: `${pos.left}px`, width: `${pos.width}px`, maxHeight: `${pos.max}px`, ...(pos.up ? { bottom: `${pos.bottom}px` } : { top: `${pos.top}px` }) }}>
      ${shown.map((o, i) => html`<li key=${o} role="option" aria-selected=${String(o).toLowerCase() === q ? 'true' : 'false'}
          class=${`${i === hi ? 'hi' : ''} ${String(o).toLowerCase() === q ? 'sel' : ''}`} style=${{ '--i': Math.min(i, 8) }}
          onPointerEnter=${() => setHi(i)} onMouseDown=${(e) => e.preventDefault()} onClick=${() => pick(o)}>
        <span>${o}</span>${String(o).toLowerCase() === q ? html`<${Icon} name="check" size=${15} />` : null}</li>`)}
    </ul></${Portal}>` : null}
  </div>`;
}
