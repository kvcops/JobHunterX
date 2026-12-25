// Discover: mission control — the live pipeline or the last run's summary when no job is selected.
import { html, useState } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { navigate, setList } from '../../actions.js';
import { RECOMMENDED_VERDICTS } from '../../state/domain.js';
import { Button, ErrorBox, Icon, Orb, CountUp, Drawer } from '../../components/ui.js';
import { ACTIVE, AgentWorld, runProgress, Elapsed, AgentRail, LiveFeed } from './run_status.js';

const OFFICE_KEY = 'jhx.office';
const readOffice = () => { try { return localStorage.getItem(OFFICE_KEY) === '1'; } catch { return false; } };
const IDLE_RUN = { id: 'idle', status: 'idle', counts: {}, total: 0, activity: [],
  stages: ['understand', 'plan', 'discover', 'normalize', 'dedupe', 'validate', 'extract', 'match', 'rank', 'connect'].map((key) => ({ key, status: 'pending' })) };

export function MissionControl() {
  const run = useStore((s) => s.search.run);
  const counts = useStore((s) => s.list.totals) || {};
  // the list may be showing another tab or order: only a job that fits may be offered as the best match
  const firstId = useStore((s) => s.list.ids.find((id) => RECOMMENDED_VERDICTS.has(((s.jobs.byId[id] || {}).match || {}).verdict)));
  const [plan, setPlan] = useState(false);
  const [office, setOffice] = useState(readOffice);
  const toggleOffice = (on) => { setOffice(on); try { localStorage.setItem(OFFICE_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ } };
  if (!run && office) {
    // no search yet: the agents' office is open anyway — everyone is on a break (nothing here claims search progress)
    return html`<div class="mission idle office">
      <div class="row space"><span class="feed-title">Agents' office · no search running</span>
        <button type="button" class="link-btn small" onClick=${() => toggleOffice(false)}>Close the office</button></div>
      <${AgentWorld} run=${IDLE_RUN} items=${[]} />
    </div>`;
  }
  if (!run) {
    return html`<div class="mission idle">
      <${Orb} size=${170} active=${false} />
      <h2>Ready when <span class="serif">you</span> are</h2>
      <p class="muted">Each search reads every posting, verifies it is real and still open, and explains the score — including when a role is not a fit. You can watch every step live here.</p>
      <div class="mission-stats">
        <div><span class="n"><${CountUp} value=${counts.recommended || 0} /></span><span class="l">recommended</span></div>
        <div><span class="n"><${CountUp} value=${counts.saved || 0} /></span><span class="l">saved</span></div>
        <div><span class="n"><${CountUp} value=${counts.applied || 0} /></span><span class="l">applied</span></div>
      </div>
      <button type="button" class="link-btn" onClick=${() => toggleOffice(true)}>Visit the agents' office</button>
    </div>`;
  }
  const active = ACTIVE.has(run.status);
  const c = run.counts;
  const pct = runProgress(run);
  const idx = run.stages.findIndex((st) => st.status === 'running');
  const cur = idx >= 0 ? run.stages[idx] : null;
  return html`<div class=${`mission live ${active ? 'is-active' : ''}`}>
    <div class="mc-top">
      <div class="mc-hero">
        <${Orb} size=${92} active=${active} done=${run.status === 'completed'} />
        <div class="grow">
          <span class="eyebrow">${active ? html`Live · <${Elapsed} run=${run} />` : html`Finished in <${Elapsed} run=${run} />`}</span>
          <h2>${active ? html`Discovery in <span class="serif">progress</span>` : run.status === 'completed' ? html`Search <span class="serif">complete</span>` : `Search ${run.status}`}</h2>
          <p class="muted small" aria-live="polite">${active ? (cur ? `Step ${idx + 1} of ${run.stages.length} · ${run.progress && run.progress.label ? run.progress.label : cur.label}` : 'Starting…')
            : c.scored ? `${c.recommended} worth applying to, out of ${c.scored} analysed` : 'This search analysed no new jobs.'}</p>
        </div>
        <div class="mc-pct"><span class="n"><${CountUp} value=${pct} /></span><span class="u">%</span></div>
      </div>
      <div class=${`mc-bar ${active ? 'is-active' : ''}`} role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${pct}>
        <div class="mc-fill" style=${{ width: `${pct}%` }}></div>
        ${run.stages.map((st, i) => html`<span class=${`mc-tick st-${st.status}`} style=${{ left: `${((i + 1) / run.stages.length) * 100}%` }} title=${st.label}></span>`)}
      </div>
      <${AgentRail} run=${run} />
      <div class="mc-stats">
        <div class="hl"><span class="n"><${CountUp} value=${c.recommended} /></span><span class="l">recommended</span></div>
        <div><span class="n"><${CountUp} value=${c.scored} /></span><span class="l">analysed</span></div>
        <div><span class="n"><${CountUp} value=${c.rejected} /></span><span class="l">not a fit</span></div>
        ${!active && firstId ? html`<${Button} size="sm" variant="primary" onClick=${() => navigate(`#/discover/job/${encodeURIComponent(firstId)}`)}>Open best match <${Icon} name="arrow" size=${15} /></${Button}>`
          : !active && c.rejected ? html`<${Button} size="sm" onClick=${() => setList({ view: 'rejected' })}>See why ${c.rejected} did not fit</${Button}>` : null}
      </div>
      ${run.error ? html`<${ErrorBox} message=${run.error} />` : null}
    </div>
    <${LiveFeed} active=${active} run=${run} />
    ${run.plan ? html`<div class="plan-box">
      <button type="button" class="link-btn" onClick=${() => setPlan(true)}>Show the exact search plan</button>
      ${plan ? html`<${Drawer} onClose=${() => setPlan(false)} label="Search plan"><div class="plan-drawer">
        <div class="row space"><h2>The exact search <span class="serif">plan</span></h2>
          <button type="button" class="icon-btn" aria-label="Close" onClick=${() => setPlan(false)}><${Icon} name="x" /></button></div>
        <p class="muted small">What this search looks for and every query it sends. Planned ${run.plan.method === 'llm' ? 'by the AI from your profile' : run.plan.method === 'watchlist' ? 'for a watchlist check' : 'from your profile'}.</p>
        <div><div class="sec-title">Titles</div><div class="chip-row">${run.plan.titles.map((t) => html`<span class="chip">${t}</span>`)}</div></div>
        <div><div class="sec-title">Locations</div><div class="chip-row">${run.plan.locations.map((t) => html`<span class="chip">${t}</span>`)}</div></div>
        ${run.plan.watchlist ? html`<div><div class="sec-title">Watchlist</div><p class="small">${run.plan.watchlist} researched companies' own job boards are checked directly.</p></div>` : null}
        ${run.mode === 'watch' ? html`<p class="small">Watchlist check: job boards are read directly, no web searches.</p>`
          : html`<div><div class="sec-title">Web searches · ${run.plan.queries.length}</div><ul class="queries">${run.plan.queries.map((q) => html`<li><code>${q}</code></li>`)}</ul></div>`}
      </div></${Drawer}>` : null}</div>` : null}
  </div>`;
}
