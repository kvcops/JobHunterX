// Overlays: focus trap, confirm dialog, toasts, drawer, phone pane, popover.
import { html, useState, useEffect, useLayoutEffect, useRef } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { closeConfirm, dismissToast } from '../../actions.js';
import { Icon } from './icons.js';
import { Button, Field } from './primitives.js';
import { Portal } from './select.js';

// ---------------------------------------------------------------------------- overlays
export function useFocusTrap(ref, onClose) {
  useEffect(() => {
    const prev = document.activeElement;
    const el = ref.current;
    const first = el && el.querySelector('input, button, select, textarea, [tabindex]');
    first && first.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab' && el) {
        const items = [...el.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')];
        if (!items.length) return;
        const a = items[0];
        const b = items[items.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
        else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); prev && prev.focus && prev.focus(); };
  }, []);
}

export function ConfirmDialog() {
  const c = useStore((s) => s.confirm);
  if (!c) return null;
  return html`<${ConfirmInner} c=${c} />`;
}
function ConfirmInner({ c }) {
  const ref = useRef();
  const [typed, setTyped] = useState('');
  useFocusTrap(ref, () => closeConfirm(false));
  const blocked = c.typeToConfirm && typed !== c.typeToConfirm;
  return html`<div class="overlay" onClick=${(e) => e.target === e.currentTarget && closeConfirm(false)}>
    <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" ref=${ref}>
      <div class=${`dialog-icon tone-${c.tone === 'danger' ? 'danger' : 'info'}`}><${Icon} name=${c.tone === 'danger' ? 'alert' : 'info'} size=${20} /></div>
      <h2 id="dlg-title">${c.title}</h2>
      <p class="muted">${c.body}</p>
      ${c.typeToConfirm ? html`<${Field} label=${`Type ${c.typeToConfirm} to confirm`}>${(id) => html`<input id=${id} class="input" value=${typed} onInput=${(e) => setTyped(e.currentTarget.value)} />`}</${Field}>` : null}
      <div class="dialog-actions">
        <${Button} onClick=${() => closeConfirm(false)}>Cancel</${Button}>
        <${Button} variant=${c.tone === 'danger' ? 'danger' : 'primary'} disabled=${blocked} onClick=${() => closeConfirm(true)}>${c.confirm || 'Confirm'}</${Button}>
      </div>
    </div></div>`;
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return html`<div class="toasts" role="status" aria-live="polite">
    ${toasts.map((t) => html`<div key=${t.id} class=${`toast tone-${t.tone}`}>
      <span class="toast-dot"></span><span class="grow">${t.message}</span>
      <button type="button" class="icon-btn" aria-label="Dismiss" onClick=${() => dismissToast(t.id)}><${Icon} name="x" size=${14} /></button>
      <span class="toast-time" style=${{ animationDuration: `${t.ms || 4500}ms` }}></span>
    </div>`)}</div>`;
}

export function Drawer({ onClose, children, label }) {
  const ref = useRef();
  useFocusTrap(ref, onClose);
  // in <body>: a frosted card around it would otherwise pin the "full screen" drawer inside that card
  return html`<${Portal}><div class="drawer-overlay" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <aside class="drawer" role="dialog" aria-modal="true" aria-label=${label} ref=${ref} tabindex="-1">${children}</aside></div></${Portal}>`;
}

const PHONE = '(max-width: 900px)';
/**
 * Phone layout shows either a list or the item opened from it, and the whole page scrolls. Opening an item starts it
 * at the top; going back returns to the spot in the list you left.
 */
export function usePhonePane(showingItem) {
  const listY = useRef(0);
  useLayoutEffect(() => {
    if (!window.matchMedia(PHONE).matches) return undefined;
    if (showingItem) { window.scrollTo(0, 0); return undefined; }
    window.scrollTo(0, listY.current);
    const keep = () => { listY.current = window.scrollY; };
    window.addEventListener('scroll', keep, { passive: true });
    return () => window.removeEventListener('scroll', keep);
  }, [showingItem]);
}

/** Anchored panel; closes on outside click or Escape. Parent must be position: relative. */
export function Popover({ open, onClose, children, label, align = 'left' }) {
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest('[data-popover-anchor], .select-list')) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); };
  }, [open]);
  if (!open) return null;
  return html`<div class=${`popover pop-${align}`} role="dialog" aria-label=${label} ref=${ref}>${children}</div>`;
}
