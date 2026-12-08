// Discover: the search bar.
import { html, useState, useEffect } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { startSearch, cancelSearch, navigate } from '../../actions.js';
import { Button, ErrorBox, ChipsInput, Icon, Field, Notice, Popover, Seg } from '../../components/ui.js';
import { WORK_MODES, WORK_MODE_LABEL, humanize } from '../../lib/format.js';
import { defaultSearchRequest } from '../../state/domain.js';
import { ACTIVE } from './run_status.js';

// ---------------------------------------------------------------------------- search bar
export function SearchBar() {
  const env = useStore((s) => s.profile.envelope);
  const search = useStore((s) => s.search);
  const snap = env && env.snapshot;
  const [req, setReq] = useState(() => defaultSearchRequest(snap));
  const [open, setOpen] = useState(false);
  const hash = env && env.profile_hash;
  useEffect(() => { setReq(defaultSearchRequest(snap)); }, [hash]);

  if (!env || !env.profile) {
    return html`<div class="search-box empty-profile">
      <div><strong>Start with your profile</strong><p class="muted small">JobHunterX needs to understand your experience before it can find roles that fit.</p></div>
      <${Button} variant="primary" onClick=${() => navigate('#/profile')}>Set up profile</${Button}></div>`;
  }
  const running = search.run && ACTIVE.has(search.run.status);
  const where = req.locations.length ? req.locations.join(', ') : 'Profile locations';
  const modes = req.work_modes.length ? req.work_modes.map((m) => WORK_MODE_LABEL[m]).join(' · ') : 'Any mode';
  return html`<div class="search-box">
    <div class="search-identity">
      <span class="spark-dot"><${Icon} name="spark" size=${14} /></span>
      ${snap ? html`<span>${humanize(snap.seniority)} · ~${snap.professional_years} yrs${snap.role_families[0] ? ` · ${snap.role_families[0].label}` : ''}</span>`
        : html`<span class="muted">Understanding your profile…</span>`}
    </div>
    <button type="button" class="search-summary" data-popover-anchor aria-expanded=${open ? 'true' : 'false'} onClick=${() => setOpen(!open)}>
      <span class="ss-item"><${Icon} name="pin" size=${15} />${where}</span>
      <span class="ss-item"><${Icon} name="layers" size=${15} />${modes}${req.include_international ? ' · abroad' : ''}</span>
      ${req.role_focus.length ? html`<span class="ss-item"><${Icon} name="search" size=${15} />${req.role_focus.join(', ')}</span>` : null}
      <span class="ss-edit"><${Icon} name="sliders" size=${15} /> Tune</span>
    </button>
    <${Popover} open=${open} onClose=${() => setOpen(false)} label="Search options">
      <div class="stack" style=${{ gap: '14px' }}>
        <${Field} label="Locations" hint="Leave empty to use your profile preferences.">
          <${ChipsInput} label="Locations" value=${req.locations} onChange=${(v) => setReq((r) => ({ ...r, locations: v }))} placeholder="Add a city…"
            suggestions=${[...((env.profile.preferences || {}).locations || []), ...(snap ? snap.locations.map((p) => p.city) : []), (env.profile.location || '').split(',')[0].trim()]} />
        </${Field}>
        <${Field} label="Focus on roles (optional)">
          <${ChipsInput} label="Role focus" value=${req.role_focus} onChange=${(v) => setReq((r) => ({ ...r, role_focus: v }))} placeholder=${(snap && snap.target_titles[0]) || 'e.g. a title you want'}
            suggestions=${snap ? [...snap.target_titles, ...snap.adjacent_titles] : []} />
        </${Field}>
        <div class="field"><span class="field-label">Work mode</span>
          <${Seg} multi label="Work mode" options=${WORK_MODES.map((m) => [m, WORK_MODE_LABEL[m]])} value=${req.work_modes} onChange=${(v) => setReq((r) => ({ ...r, work_modes: v }))} /></div>
        <label class="switch"><input type="checkbox" checked=${req.include_international}
          onChange=${(e) => setReq((r) => ({ ...r, include_international: e.currentTarget.checked }))} /><span class="switch-ui"></span> Include roles abroad</label>
        <div class="row space"><button type="button" class="link-btn" onClick=${() => setReq(defaultSearchRequest(snap))}>Reset to profile</button>
          <${Button} size="sm" variant="primary" onClick=${() => setOpen(false)}>Done</${Button}></div>
      </div>
    </${Popover}>
    ${search.startError ? html`<${ErrorBox} message=${search.startError} onRetry=${() => startSearch(search.lastRequest || req)} />` : null}
    ${snap && snap.method === 'fallback' ? html`<${Notice} tone="warning">AI understanding is unavailable, so search uses your profile fields directly.</${Notice}>` : null}
    ${running
      ? html`<${Button} class="search-go" variant="danger" icon="stop" busy=${search.cancelling} onClick=${cancelSearch}>Stop search</${Button}>`
      : html`<${Button} class="search-go" variant="primary" busy=${search.starting} onClick=${() => { setOpen(false); startSearch(req); }}>Search now <${Icon} name="arrow" size=${16} /></${Button}>`}
  </div>`;
}
