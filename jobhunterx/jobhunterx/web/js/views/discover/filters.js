// Discover: the filters of the jobs list, the chips that show which ones are on, and how many jobs they hide.
import { html, useState, useEffect } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { setList, clearFilters } from '../../actions.js';
import { Icon, Field, Popover, Select } from '../../components/ui.js';
import { WORK_MODES, WORK_MODE_LABEL, plural } from '../../lib/format.js';
import { JOB_TYPES, POSTED_WITHIN, NO_FILTERS, hasFilters } from '../../state/domain.js';

const SCORES = [[45, '45 and above', 'Includes stretch roles'], [60, '60 and above', 'Good matches'], [75, '75 and above', 'Strong matches only']];
const SORTS = [['chance', 'Best chance', 'Fit and how likely you are to be seen'], ['score', 'Best fit', 'Highest score first'],
  ['reach', 'Least crowded', 'Fresh posts, employer boards, email routes first'], ['recent', 'Newest first', 'By posting date']];
const labelOf = (options, value) => (options.find((o) => o[0] === value) || [])[1];

/** The filters that are on, as [key, text]. */
function activeFilters(l) {
  return [
    l.q.trim() && ['q', `“${l.q.trim()}”`],
    l.city && ['city', l.city],
    l.posted_days && ['posted_days', labelOf(POSTED_WITHIN, l.posted_days) || `Last ${l.posted_days} days`],
    l.experience && ['experience', 'Years within reach'],
    l.job_type && ['job_type', labelOf(JOB_TYPES, l.job_type)],
    l.work_mode && ['work_mode', WORK_MODE_LABEL[l.work_mode]],
    l.min_score && ['min_score', `Score ${l.min_score}+`],
  ].filter(Boolean);
}

function Pick({ name, label, any, options, value, onPick }) {
  return html`<${Field} label=${label}>${(id) => html`<${Select} id=${id} block label=${label} value=${value}
    options=${any ? [[NO_FILTERS[name], any], ...options] : options} onChange=${onPick || ((v) => setList({ [name]: v }))} />`}</${Field}>`;
}

export function Filters() {
  const list = useStore((s) => s.list);
  const run = useStore((s) => s.search.run);
  const [q, setQ] = useState(list.q);
  useEffect(() => { setQ(list.q); }, [list.q]);        // cleared from elsewhere (Clear all)
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (q === list.q) return undefined;
    const t = setTimeout(() => setList({ q }), 300);
    return () => clearTimeout(t);
  }, [q]);
  const on = activeFilters(list);
  const inPanel = on.filter(([k]) => k !== 'q').length;
  const counts = list.counts || {};
  const total = (list.totals || {})[list.view] || 0;
  const hidden = total - (counts[list.view] || 0);
  const cities = list.city && !list.cities.includes(list.city) ? [list.city, ...list.cities] : list.cities;
  return html`<div class=${`filter-block ${open ? 'is-open' : ''}`}><div class="filter-row">
    <label class="search-field"><${Icon} name="search" size=${15} />
      <input type="search" placeholder="Title, company or place" aria-label="Filter jobs" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} /></label>
    <div class="pop-anchor">
      <button type="button" class=${`filter-btn ${inPanel ? 'on' : ''}`} data-popover-anchor aria-expanded=${open ? 'true' : 'false'} onClick=${() => setOpen(!open)}>
        <${Icon} name="sliders" size=${15} />Filters${inPanel ? html`<span class="filter-count">${inPanel}</span>` : null}</button>
      <${Popover} open=${open} onClose=${() => setOpen(false)} label="Filters" align="right">
        <div class="filter-panel">
          <${Pick} name="city" label="City" any="Any city" value=${list.city} options=${cities.map((c) => [c, c])} />
          <${Pick} name="posted_days" label="Posted" any="Any time" value=${list.posted_days} options=${POSTED_WITHIN} />
          <${Pick} name="experience" label="Experience asked" any="Any" value=${list.experience}
            options=${[['within', 'Within my reach', 'Also when no years are stated']]} />
          <${Pick} name="job_type" label="Job type" any="Any type" value=${list.job_type} options=${JOB_TYPES} />
          <${Pick} name="work_mode" label="Work mode" any="Any work mode" value=${list.work_mode} options=${WORK_MODES.map((m) => [m, WORK_MODE_LABEL[m]])} />
          <${Pick} name="min_score" label="Match score" any="Any score" value=${list.min_score} options=${SCORES} />
          <div class="field-wide"><${Pick} name="sort" label="Sort by" value=${list.sort} options=${SORTS} /></div>
          ${run ? html`<label class="switch field-wide"><input type="checkbox" checked=${list.scope === 'run'}
            onChange=${(e) => setList(e.currentTarget.checked ? { scope: 'run', runId: run.id } : { scope: 'all' })} /><span class="switch-ui"></span> Latest search only</label>` : null}
        </div>
      </${Popover}>
    </div>
  </div>
  ${on.length || list.scope === 'run' ? html`<div class="filter-on">
    ${list.scope === 'run' ? html`<${FilterChip} text="Latest search only" onRemove=${() => setList({ scope: 'all' })} />` : null}
    ${on.map(([k, text]) => html`<${FilterChip} key=${k} text=${text} onRemove=${() => setList({ [k]: NO_FILTERS[k] })} />`)}
    ${on.length > 1 ? html`<button type="button" class="link-btn small" onClick=${clearFilters}>Clear all</button>` : null}
  </div>` : null}
  ${hasFilters(list) && !list.stale && (list.ids.length || list.unstated_more) ? html`<p class="filter-hides" role="status">
    ${hidden ? `Showing ${counts[list.view] || 0} of ${total}. Filters hide ${plural(hidden, 'job')}.` : `Filters hide none of the ${plural(total, 'job')} here.`}
    ${list.unstated_more ? html` <button type="button" class="link-btn small" onClick=${() => setList({ unstated: true })}>Also show ${list.unstated_more} that ${list.unstated_more === 1 ? 'does' : 'do'} not state this</button>` : null}
    ${list.unstated ? html` <button type="button" class="link-btn small" onClick=${() => setList({ unstated: false })}>Leave out jobs that do not state this</button>` : null}
  </p>` : null}
  </div>`;
}

function FilterChip({ text, onRemove }) {
  return html`<button type="button" class="chip filter-chip" onClick=${onRemove} aria-label=${`Remove filter: ${text}`}>${text}<${Icon} name="x" size=${12} /></button>`;
}
