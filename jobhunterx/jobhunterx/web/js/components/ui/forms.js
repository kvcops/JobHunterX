// Form controls: chips input, auto-growing textarea, segmented control, tabs.
import { html, useState, useEffect, useLayoutEffect, useRef } from '../../lib/preact.js';
import { Icon } from './icons.js';

/**
 * Free-text chips (no fixed vocabulary). Enter, comma or Tab adds; pasting "Pune, Hyderabad; Remote" adds all;
 * Backspace on an empty field removes the last. `suggestions` are one-click additions shown underneath.
 */
export function ChipsInput({ value = [], onChange, placeholder, label, suggestions = [], max = 30, onQuery }) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef();
  // Leaving the field adds what was typed — but a tap on a suggestion also leaves the field first. Wait a moment, so
  // the tapped suggestion ("Bengaluru") wins over the half-typed text ("benga").
  const blurTimer = useRef(0);
  useEffect(() => () => clearTimeout(blurTimer.current), []);
  const has = (x) => value.some((v) => v.toLowerCase() === x.toLowerCase());
  const add = (raw) => {
    const parts = String(raw).split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    const next = [...value];
    parts.forEach((p) => { if (next.length < max && !next.some((v) => v.toLowerCase() === p.toLowerCase())) next.push(p); });
    if (next.length !== value.length) onChange(next);
    setDraft('');
    if (onQuery) onQuery('');
  };
  const sugg = [...new Map(suggestions.filter((x) => x && String(x).trim()).map((x) => [String(x).trim().toLowerCase(), String(x).trim()])).values()]
    .filter((x) => !has(x)).slice(0, 8);
  return html`<div class="chips-wrap">
    <div class="chips-input" onClick=${(e) => { if (e.target === e.currentTarget) inputRef.current && inputRef.current.focus(); }}>
      ${value.map((v, i) => html`<span class="chip chip-pop" key=${v}>${v}
        <button type="button" class="chip-x" aria-label=${`Remove ${v}`} onClick=${() => onChange(value.filter((_, j) => j !== i))}><${Icon} name="x" size=${12} /></button></span>`)}
      <input ref=${inputRef} aria-label=${label || placeholder} value=${draft} placeholder=${value.length ? 'Add another…' : placeholder}
        onInput=${(e) => { const v = e.currentTarget.value; if (/[,;]/.test(v)) add(v); else { setDraft(v); if (onQuery) onQuery(v); } }}
        onPaste=${(e) => { const t = (e.clipboardData || window.clipboardData).getData('text'); if (/[,;\n]/.test(t)) { e.preventDefault(); add(t); } }}
        onKeyDown=${(e) => {
          if ((e.key === 'Enter' || (e.key === 'Tab' && draft.trim())) && draft.trim()) { e.preventDefault(); add(draft); }
          else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur=${() => { clearTimeout(blurTimer.current); blurTimer.current = setTimeout(() => {
          const typedNow = inputRef.current ? inputRef.current.value : '';
          if (typedNow.trim()) add(typedNow);
        }, 200); }} />
      ${draft.trim() ? html`<button type="button" class="chip-add" onMouseDown=${(e) => e.preventDefault()} onClick=${() => add(draft)}>
        <${Icon} name="plus" size=${12} /> Add “${draft.trim()}”</button>` : null}
    </div>
    ${sugg.length ? html`<div class="chip-suggest" aria-label="Suggestions">${sugg.map((x) => html`<button type="button" key=${x} class="chip chip-ghost"
      onMouseDown=${(e) => e.preventDefault()} onClick=${() => { clearTimeout(blurTimer.current); add(x); }}><${Icon} name="plus" size=${11} />${x}</button>`)}</div>` : null}
  </div>`;
}

/** Textarea that grows with its content (no inner scrollbar, no manual resizing). */
export function AutoTextarea({ value, onInput, rows = 2, ...rest }) {
  const ref = useRef();
  const fit = () => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; };
  useLayoutEffect(fit, [value]);
  useEffect(() => {
    if (!window.ResizeObserver || !ref.current) return undefined;
    const ro = new ResizeObserver(() => fit());
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return html`<textarea ref=${ref} class="input auto-grow" rows=${rows} value=${value} onInput=${(e) => { onInput && onInput(e); fit(); }} ...${rest}></textarea>`;
}

export function Seg({ options, value, onChange, label, multi }) {
  const on = (k) => (multi ? value.includes(k) : value === k);
  const toggle = (k) => (multi ? onChange(on(k) ? value.filter((x) => x !== k) : [...value, k]) : onChange(k));
  return html`<div class="seg" role="group" aria-label=${label}>
    ${options.map(([k, l]) => html`<button type="button" key=${k} class=${`seg-btn ${on(k) ? 'on' : ''}`} aria-pressed=${on(k) ? 'true' : 'false'} onClick=${() => toggle(k)}>
      ${multi && on(k) ? html`<${Icon} name="check" size=${13} />` : null}${l}</button>`)}</div>`;
}

// ---------------------------------------------------------------------------- tabs (sliding indicator)
export function Tabs({ tabs, value, onChange, label, size }) {
  const ref = useRef();
  const [ind, setInd] = useState(null);
  const sig = tabs.map((t) => `${t.key}:${t.count ?? ''}`).join('|');
  const measure = () => {
    const el = ref.current && ref.current.querySelector('[aria-selected="true"]');
    if (el) setInd({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });   // y/h: small tab bars may wrap
  };
  useLayoutEffect(measure, [value, sig]);
  useEffect(() => {
    if (!window.ResizeObserver || !ref.current) return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const onKey = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabs.findIndex((t) => t.key === value);
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    onChange(n.key);
    requestAnimationFrame(() => { const el = ref.current && ref.current.querySelector('[aria-selected="true"]'); el && el.focus(); });
  };
  return html`<div class=${`tabs ${size === 'sm' ? 'tabs-sm' : ''}`} role="tablist" aria-label=${label} ref=${ref} onKeyDown=${onKey}>
    ${ind ? html`<span class="tab-ind" aria-hidden="true" style=${{ transform: `translate(${ind.x}px, ${ind.y - 4}px)`, width: `${ind.w}px`, height: `${ind.h}px`, bottom: 'auto' }}></span>` : null}
    ${tabs.map((t) => html`<button type="button" role="tab" key=${t.key} aria-selected=${value === t.key ? 'true' : 'false'} tabindex=${value === t.key ? '0' : '-1'}
      class=${`tab ${value === t.key ? 'active' : ''}`} onClick=${() => onChange(t.key)}>
      ${t.label}${typeof t.count === 'number' ? html`<span class="tab-count">${t.count}</span>` : null}</button>`)}</div>`;
}
