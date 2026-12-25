// Discover: the running search — progress, agent rail, live activity feed.
import { html, useState, useEffect, memo } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { navigate } from '../../actions.js';
import { ScoreRing, Tabs, Icon, CountUp, Spinner } from '../../components/ui.js';
import { lazyView } from '../../components/lazy.js';
import { relTime } from '../../lib/format.js';

export const ACTIVE = new Set(['queued', 'running']);
export const AgentWorld = lazyView(() => import('../agentworld.js'), 'AgentWorld', "Agents' office", () => html`<p class="muted small" role="status">Opening the office…</p>`);

// ---------------------------------------------------------------------------- run status
const AGENT_META = [
  { stage: 'understand', name: 'Profile analyst', icon: 'user', h: 18 },
  { stage: 'plan', name: 'Planner', icon: 'layers', h: 262 },
  { stage: 'discover', name: 'Scout', icon: 'search', h: 205 },
  { stage: 'normalize', name: 'Reader', icon: 'doc', h: 32 },
  { stage: 'dedupe', name: 'Curator', icon: 'board', h: 292 },
  { stage: 'validate', name: 'Verifier', icon: 'shield', h: 150 },
  { stage: 'extract', name: 'Analyst', icon: 'spark', h: 340, also: ['match'] },
  { stage: 'rank', name: 'Ranker', icon: 'chart', h: 46 },
  { stage: 'connect', name: 'Connector', icon: 'user', h: 92 },
];
const AGENT_BY_STAGE = Object.fromEntries(AGENT_META.flatMap((a) => [[a.stage, a], ...(a.also || []).map((x) => [x, a])]));

// Stage groups and how much of the bar each one fills. Inside a running group the bar only moves by
// real counts the server reports (searches done, boards checked, pages read, jobs analysed) — never by time.
const PROGRESS_GROUPS = [
  { keys: ['understand'], w: 3 }, { keys: ['plan'], w: 3 }, { keys: ['discover'], w: 20 }, { keys: ['normalize'], w: 14 },
  { keys: ['dedupe'], w: 2 }, { keys: ['validate', 'extract', 'match', 'rank'], w: 54 }, { keys: ['connect'], w: 4 },
];
/** Overall progress 0–100 from finished stages plus the real done/total of the running one. */
export function runProgress(run) {
  if (run.status === 'completed') return 100;
  const status = Object.fromEntries(run.stages.map((st) => [st.key, st.status]));
  const p = run.progress;
  let sum = 0;
  for (const g of PROGRESS_GROUPS) {
    if (g.keys.every((k) => status[k] === 'done' || status[k] === 'skipped')) { sum += g.w; continue; }
    if (p && p.total > 0 && g.keys.includes(p.stage)) sum += g.w * Math.min(1, p.done / p.total);
  }
  return Math.min(ACTIVE.has(run.status) ? 99 : 100, Math.round(sum));
}

function useNow(ms = 1000, on = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return undefined; const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [on, ms]);
  return now;
}

function clock(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function ago(ts, now) {
  const s = Math.max(0, (now - Date.parse(ts)) / 1000);
  if (s < 4) return 'now';
  if (s < 60) return `${Math.floor(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return relTime(ts);
}

export function Elapsed({ run }) {
  const active = ACTIVE.has(run.status);
  const now = useNow(1000, active);
  const end = run.finished_at ? Date.parse(run.finished_at) : now;
  return html`<span class="elapsed">${clock((end - Date.parse(run.started_at)) / 1000)}</span>`;
}

export function RunStrip({ onOverview }) {
  const run = useStore((s) => s.search.run);
  const last = useStore((s) => { const it = s.search.feed.items; return it.length ? it[it.length - 1] : null; });
  if (!run) return null;
  const active = ACTIVE.has(run.status);
  const pct = runProgress(run);
  return html`<button type="button" class=${`run-strip ${active ? 'is-active' : ''}`} onClick=${onOverview} aria-label="Open search overview">
    <div class="row space">
      <span class="run-strip-title">${active ? html`<span class="pulse"></span>` : html`<${Icon} name="check" size=${14} />`}
        ${active ? html`Searching · <${CountUp} value=${pct} />%` : run.status === 'completed' ? `Last search${run.finished_at ? ` · ${relTime(run.finished_at)}` : ''}` : `Search ${run.status}`}</span>
      <span class="run-strip-counts"><strong><${CountUp} value=${run.counts.recommended} /></strong> fit · <${CountUp} value=${run.counts.scored} /> analysed</span>
    </div>
    ${active ? html`<div class="beam-bar is-active"><div style=${{ width: `${pct}%` }}></div></div>` : null}
    ${active && last ? html`<div class="run-strip-now" key=${last.id}><span class=${`k-dot k-${last.kind}`}></span><span class="run-strip-msg" title=${last.message}>${last.message}</span></div>` : null}
  </button>`;
}

export function AgentRail({ run }) {
  const speaking = useStore((s) => { const it = s.search.feed.items; return it.length ? it[it.length - 1].agent : ''; });
  const active = ACTIVE.has(run.status);
  const stateOf = (a) => {
    const sts = run.stages.filter((st) => st.key === a.stage || (a.also || []).includes(st.key)).map((st) => st.status);
    if (sts.includes('running')) return 'running';
    if (sts.includes('failed')) return 'failed';
    if (sts.length && sts.every((x) => x === 'done')) return 'done';
    if (sts.includes('skipped')) return 'skipped';
    return 'pending';
  };
  return html`<div class="agent-rail" aria-label="Agents">${AGENT_META.map((a, i) => {
    const st = stateOf(a);
    const talk = active && st === 'running' && speaking === a.name;
    return html`<div class=${`agent-chip a-${st} ${talk ? 'a-talk' : ''}`} key=${a.name} style=${{ '--h': a.h, '--i': i }} title=${`${a.name}: ${st}`}>
      <span class="agent-ava"><${Icon} name=${st === 'done' ? 'check' : a.icon} size=${13} /></span>
      <span class="agent-name">${a.name}</span>${talk ? html`<span class="typing" aria-hidden="true"><i></i><i></i><i></i></span>` : null}</div>`;
  })}</div>`;
}

function FeedItemView({ it, now, live }) {
  const a = AGENT_BY_STAGE[it.stage] || { name: it.agent, icon: 'spark', h: 20 };
  const job = it.job;
  const clickable = job && job.id && it.stage === 'match';
  const body = html`<span class="feed-ava" style=${{ '--h': a.h }}><${Icon} name=${a.icon} size=${13} /></span>
    <div class="feed-body">
      <div class="feed-meta"><strong>${it.agent}</strong><span class="feed-time">${ago(it.ts, now)}</span></div>
      <div class="feed-msg">${it.kind === 'work' && live ? html`<${Spinner} size=${12} />` : html`<span class=${`k-dot k-${it.kind}`}></span>`}<span>${it.message}</span></div>
    </div>
    ${job && typeof job.score === 'number' ? html`<${ScoreRing} score=${job.score} verdict=${job.verdict} size=${34} animate=${!!live} />` : null}`;
  return clickable
    ? html`<li class=${`feed-item k-${it.kind} is-link`}><button type="button" onClick=${() => navigate(`#/discover/job/${encodeURIComponent(job.id)}`)}>${body}</button></li>`
    : html`<li class=${`feed-item k-${it.kind}`}>${body}</li>`;
}
/** Old lines never re-render for a new event; their "2m ago" refreshes every 15 s instead of every second. */
const FeedItem = memo(FeedItemView);

const VIEW_KEY = 'jhx-activity-view';
function readView() { try { return localStorage.getItem(VIEW_KEY) === 'agents' ? 'agents' : 'feed'; } catch { return 'feed'; } }

export function LiveFeed({ active, run }) {
  const items = useStore((s) => s.search.feed.items);
  const now = useNow(1000, true);
  const [filter, setFilter] = useState('all');
  const [view, setViewState] = useState(readView);
  const setView = (v) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ } };
  const shown = items.filter((x) => filter === 'all' || (filter === 'jobs' ? x.stage === 'match' : x.kind === 'reject' || x.kind === 'warn'));
  const list = shown.slice().reverse();
  return html`<section class="feed" aria-label="Live activity">
    <div class="feed-head">
      <div class="row gap">
        <span class="feed-title">${active ? html`<span class="live-dot"></span>Live` : 'Activity'}</span>
        <div class="view-toggle" role="group" aria-label="How to show the activity">
          <button type="button" class=${view === 'feed' ? 'on' : ''} aria-pressed=${view === 'feed' ? 'true' : 'false'} onClick=${() => setView('feed')}>
            <${Icon} name="list" size=${13} /> Activity</button>
          <button type="button" class=${view === 'agents' ? 'on' : ''} aria-pressed=${view === 'agents' ? 'true' : 'false'} onClick=${() => setView('agents')}>
            <${Icon} name="user" size=${13} /> Agents at work</button>
        </div>
      </div>
      ${view === 'feed' ? html`<${Tabs} size="sm" label="Activity filter" value=${filter} onChange=${setFilter}
        tabs=${[{ key: 'all', label: 'Everything' }, { key: 'jobs', label: 'Verdicts' }, { key: 'issues', label: 'Issues' }]} />` : null}
    </div>
    ${view === 'agents' && run ? html`<${AgentWorld} run=${run} items=${items} />` : html`<ol class="feed-list" aria-live="polite">
      ${list.length ? list.map((it, k) => html`<${FeedItem} key=${it.id} it=${it} now=${k === 0 ? now : now - (now % 15000)} live=${active && k === 0} />`)
        : html`<li class="feed-empty">${active ? 'Warming up…' : 'Nothing to show for this filter.'}</li>`}
    </ol>`}
  </section>`;
}
