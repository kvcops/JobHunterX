// Small presentational primitives: buttons, badges, score ring, meters, skeletons, empty / error states, fields.
import { html, useId } from '../../lib/preact.js';
import { VERDICT_LABEL } from '../../lib/format.js';
import { Icon } from './icons.js';
import { useCountUp, CountUp, useMounted } from './motion.js';

// ---------------------------------------------------------------------------- primitives
export function Spinner({ size = 16 }) {
  return html`<span class="spinner" style=${{ width: `${size}px`, height: `${size}px` }} aria-hidden="true"></span>`;
}

export function Button({ variant = 'secondary', size, icon, busy, disabled, children, class: cls = '', ...rest }) {
  return html`<button type="button" class=${`btn btn-${variant} ${size ? `btn-${size}` : ''} ${busy ? 'is-busy' : ''} ${cls}`}
    disabled=${disabled || busy} aria-busy=${busy ? 'true' : undefined} ...${rest}>
    ${busy ? html`<${Spinner} size=${15} />` : icon ? html`<${Icon} name=${icon} size=${16} />` : null}
    ${children ? html`<span class="btn-label">${children}</span>` : null}
  </button>`;
}

export function Badge({ tone = 'neutral', children, title }) {
  return html`<span class=${`badge tone-${tone}`} title=${title}>${children}</span>`;
}

export const VERDICT_TONE = { strong: 'success', good: 'info', stretch: 'warning', weak: 'danger', incompatible: 'danger' };

/** Thin ring that draws itself in on mount and glides between values; the number counts up with it. */
/** animate: count up and sweep the ring when it appears. Off in long lists, where rings appear constantly as you scroll. */
export function ScoreRing({ score, verdict, size = 52, animate = true }) {
  const has = typeof score === 'number';
  const tone = VERDICT_TONE[verdict] || 'unknown';
  const mounted = useMounted(animate);
  const shown = useCountUp(has ? score : 0, 1100, animate);
  const r = 21;
  const c = 2 * Math.PI * r;
  const pct = has && mounted ? Math.max(0, Math.min(100, score)) : 0;
  return html`<div class=${`score-ring tone-${tone} ${size >= 70 ? 'big' : ''}`} style=${{ width: `${size}px`, height: `${size}px` }}
      role="img" aria-label=${has ? `Match score ${score} of 100, ${VERDICT_LABEL[verdict] || ''}` : 'Not scored yet'}>
    <svg viewBox="0 0 48 48" width=${size} height=${size} aria-hidden="true">
      <circle cx="24" cy="24" r=${r} class="ring-bg" />
      <circle cx="24" cy="24" r=${r} class="ring-fg" stroke-dasharray=${`${(pct / 100) * c} ${c}`} transform="rotate(-90 24 24)" />
    </svg>
    <span class="score-num" aria-hidden="true">${has ? shown : '–'}</span>
  </div>`;
}

export function Stat({ label, value, hint, count }) {
  return html`<div class="stat"><div class="label">${label}</div>
    <div class="value">${typeof count === 'number' ? html`<${CountUp} value=${count} />` : value}</div>${hint ? html`<div class="hint">${hint}</div>` : null}</div>`;
}

export function Meter({ value, tone }) {
  const mounted = useMounted();
  const pct = Math.round(Math.max(0, Math.min(1, value || 0)) * 100);
  return html`<div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${pct}>
    <div class=${`meter-fill tone-${tone || (pct >= 70 ? 'success' : pct >= 45 ? 'warning' : 'danger')}`} style=${{ width: `${mounted ? pct : 0}%` }}></div>
  </div>`;
}

export function Skeleton({ lines = 3, card, rows }) {
  if (rows) {
    return html`<div class="sk-rows" aria-hidden="true">${Array.from({ length: rows }, (_, i) => html`<div class="sk-row" style=${{ '--i': i }}>
      <div class="sk-block sk-avatar"></div><div class="grow"><div class="sk-block" style=${{ width: '38%' }}></div>
      <div class="sk-block" style=${{ width: '72%', height: '14px', marginTop: '8px' }}></div><div class="sk-block" style=${{ width: '54%', marginTop: '8px' }}></div>
      <div class="sk-chips"><div class="sk-block sk-chip"></div><div class="sk-block sk-chip"></div><div class="sk-block sk-chip"></div></div></div>
      <div class="sk-block sk-ring"></div></div>`)}</div>`;
  }
  return html`<div class=${card ? 'skeleton-card' : 'skeleton'} aria-hidden="true">
    ${Array.from({ length: lines }, (_, i) => html`<div class="sk-block" style=${{ width: `${92 - i * 15}%` }}></div>`)}
  </div>`;
}

export function EmptyState({ icon = 'info', title, children, action }) {
  return html`<div class="empty"><div class="empty-icon"><span class="empty-halo"></span><${Icon} name=${icon} size=${26} /></div>
    <h3>${title}</h3>${children ? html`<p>${children}</p>` : null}${action || null}</div>`;
}

export function ErrorBox({ message, onRetry }) {
  return html`<div class="error-box" role="alert"><${Icon} name="alert" />
    <div class="grow">${message}</div>
    ${onRetry ? html`<${Button} size="sm" icon="refresh" onClick=${onRetry}>Retry</${Button}>` : null}</div>`;
}

export function Notice({ tone = 'info', children }) {
  return html`<div class=${`notice tone-${tone}`}><${Icon} name=${tone === 'warning' ? 'alert' : 'info'} size=${16} /><div>${children}</div></div>`;
}

export function Field({ label, hint, children, wide }) {
  const id = useId();
  return html`<label class=${`field ${wide ? 'field-wide' : ''}`} for=${id}>
    <span class="field-label">${label}</span>
    ${typeof children === 'function' ? children(id) : children}
    ${hint ? html`<span class="field-hint">${hint}</span>` : null}
  </label>`;
}

export function Monogram({ name, size }) {
  const ch = ((name || '?').trim()[0] || '?').toUpperCase();
  // Stable pastel per company so the list has gentle variety without random flicker.
  let h = 0;
  for (const c of name || '') h = (h * 31 + c.charCodeAt(0)) % 360;
  return html`<span class="monogram" style=${{ '--h': h, ...(size ? { width: `${size}px`, height: `${size}px` } : {}) }} aria-hidden="true">${ch}</span>`;
}

/** Compact page header: title (with a serif accent word) on the left, contextual actions on the right. */
export function PageHead({ title, sub, actions }) {
  return html`<div class="page-head"><div class="page-head-text"><h1>${title}</h1>${sub ? html`<p class="page-sub">${sub}</p>` : null}</div>
    ${actions ? html`<div class="page-actions">${actions}</div>` : null}</div>`;
}
