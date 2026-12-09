// Discover: job cards, filters and the virtualised results list.
import { html, useState, useEffect, memo } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { setList, loadList, loadMoreList, toggleSaved, navigate, clearJobs } from '../../actions.js';
import { VirtualList } from '../../components/virtual.js';
import {
  Badge, ScoreRing, Skeleton, EmptyState, ErrorBox, Tabs, Icon, Field, Popover, Monogram, Select, Spinner, VERDICT_TONE,
} from '../../components/ui.js';
import {
  VERDICT_LABEL, VALIDATION_LABEL, VALIDATION_TONE, WORK_MODES, WORK_MODE_LABEL, relTime, fmtSalary, experienceText, EXPERIENCE_TONE, plural, REACH_SHORT, REACH_TONE, COMPANY_VERDICT_TONE,
} from '../../lib/format.js';
import { ACTIVE } from './run_status.js';
import { NextActionBadge } from '../../components/next_action.js';

// ---------------------------------------------------------------------------- job list
const openJob = (id) => navigate(`#/discover/job/${encodeURIComponent(id)}`);

function JobCardView({ job, onOpen = openJob, selected, index = 0, fresh, isNew }) {
  const pendingSave = useStore((s) => !!s.pending.save[job.id]);
  const m = job.match;
  const r = job.reach;
  const exp = m && m.experience;
  return html`<article class=${`job-card ${m && m.verdict === 'incompatible' ? 'is-rejected' : ''} ${selected ? 'is-selected' : ''} ${fresh ? 'is-fresh' : ''}`}
      style=${{ '--i': Math.min(index, 14) }}>
    <button type="button" class="job-main" onClick=${() => onOpen(job.id)} aria-label=${`Open ${job.title} at ${job.company}`} aria-current=${selected ? 'true' : undefined}>
      <div class="job-top">
        <${Monogram} name=${job.company} />
        <div class="job-body">
          <div class="job-company">${job.company || 'Unknown company'}<span class="job-when">${job.posted_at ? relTime(job.posted_at) : relTime(job.discovered_at)}</span></div>
          <h3 class="job-title">${job.title || 'Untitled role'}</h3>
          <div class="job-sub"><span>${job.location || 'Location not stated'}</span>
            ${job.work_mode !== 'unknown' ? html`<span>${WORK_MODE_LABEL[job.work_mode]}</span>` : null}
            ${job.salary ? html`<span>${fmtSalary(job.salary)}</span>` : null}</div>
        </div>
        <${ScoreRing} score=${m ? m.score : null} verdict=${m && m.verdict} size=${48} animate=${!!fresh} />
      </div>
      ${m && m.headline ? html`<p class="job-headline">${m.headline}</p>` : null}
      <div class="job-facts">
        <${NextActionBadge} action=${job.next_action} />
        ${isNew ? html`<${Badge} tone="accent">New this search</${Badge}>` : null}
        ${m ? html`<${Badge} tone=${VERDICT_TONE[m.verdict]}>${VERDICT_LABEL[m.verdict]}</${Badge}>` : html`<${Badge}>Not scored</${Badge}>`}
        <${Badge} tone=${VALIDATION_TONE[job.validation.status]}>${VALIDATION_LABEL[job.validation.status]}</${Badge}>
        ${job.match_stale ? html`<${Badge} tone="warning">Profile changed</${Badge}>` : null}
        ${job.needs_account ? html`<span title="This site makes you sign in before applying — auto-apply is off; documents still work"><${Badge} tone="warning">Sign-in needed</${Badge}></span>` : null}
        ${m && m.required_total ? html`<span class="fact">${m.required_matched}/${m.required_total} skills</span>` : null}
        ${exp && exp.fit !== 'unknown' ? html`<span class=${`fact tone-text-${EXPERIENCE_TONE[exp.fit]}`}>${experienceText(exp)}</span>` : null}
      </div>
      ${r ? html`<div class="job-reach" title=${r.headline}>
        <${Badge} tone=${REACH_TONE[r.level]}>${REACH_SHORT[r.level]}</${Badge}>
        ${r.application_email ? html`<${Badge} tone="success">Email route</${Badge}>` : null}
        ${r.company_verdict ? html`<${Badge} tone=${COMPANY_VERDICT_TONE[r.company_verdict]}>Watchlist</${Badge}>` : null}
        <span class="job-reach-why">${r.headline}</span>
      </div>` : null}
    </button>
    <button type="button" class=${`icon-btn save-btn ${job.saved ? 'on' : ''}`} aria-pressed=${job.saved ? 'true' : 'false'}
      aria-label=${job.saved ? 'Unsave job' : 'Save job'} disabled=${pendingSave} onClick=${() => toggleSaved(job.id)}>
      <${Icon} name="star" size=${15} />
    </button>
  </article>`;
}
/** Re-renders only when its own job (or selection / freshness) changes, not on every live update of the search. */
export const JobCard = memo(JobCardView);

function Filters() {
  const list = useStore((s) => s.list);
  const run = useStore((s) => s.search.run);
  const [q, setQ] = useState(list.q);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (q === list.q) return undefined;
    const t = setTimeout(() => setList({ q }), 300);
    return () => clearTimeout(t);
  }, [q]);
  // Only filters the user set count here; "latest search only" is shown as its own chip below.
  const active = (list.work_mode ? 1 : 0) + (list.min_score ? 1 : 0) + (list.sort !== 'score' ? 1 : 0);
  return html`<div class="filter-block"><div class="filter-row">
    <label class="search-field"><${Icon} name="search" size=${15} />
      <input type="search" placeholder="Filter by title, company, place" aria-label="Filter jobs" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} /></label>
    <div class="pop-anchor">
      <button type="button" class=${`icon-btn filter-btn ${active ? 'on' : ''}`} data-popover-anchor aria-label="More filters" aria-expanded=${open ? 'true' : 'false'} onClick=${() => setOpen(!open)}>
        <${Icon} name="sliders" size=${16} />${active ? html`<span class="filter-count">${active}</span>` : null}</button>
      <${Popover} open=${open} onClose=${() => setOpen(false)} label="Filters" align="right">
        <div class="stack" style=${{ gap: '12px', minWidth: '240px' }}>
          ${run ? html`<label class="switch"><input type="checkbox" checked=${list.scope === 'run'}
            onChange=${(e) => setList(e.currentTarget.checked ? { scope: 'run', runId: run.id } : { scope: 'all' })} /><span class="switch-ui"></span> Latest search only</label>` : null}
          <${Field} label="Work mode">${(id) => html`<${Select} id=${id} block label="Work mode filter" value=${list.work_mode} onChange=${(v) => setList({ work_mode: v })}
            options=${[['', 'Any work mode'], ...WORK_MODES.map((m) => [m, WORK_MODE_LABEL[m]])]} />`}</${Field}>
          <${Field} label="Minimum score">${(id) => html`<${Select} id=${id} block label="Minimum score" value=${String(list.min_score || 0)} onChange=${(v) => setList({ min_score: Number(v) })}
            options=${[['0', 'Any score'], ['45', '45 and above', 'Includes stretch roles'], ['60', '60 and above', 'Good matches'], ['75', '75 and above', 'Strong matches only']]} />`}</${Field}>
          <${Field} label="Sort">${(id) => html`<${Select} id=${id} block label="Sort" value=${list.sort} onChange=${(v) => setList({ sort: v })}
            options=${[['score', 'Best fit', 'Highest score first'], ['chance', 'Best chance', 'Fit and how likely you are to be seen'],
              ['reach', 'Least crowded', 'Fresh posts, employer boards, email routes first'], ['recent', 'Most recent']]} />`}</${Field}>
        </div>
      </${Popover}>
    </div>
  </div>
  ${list.scope === 'run' ? html`<div class="scope-note">
    <span><${Icon} name="search" size=${12} /> Showing jobs from the latest search only</span>
    <button type="button" class="link-btn small" onClick=${() => setList({ scope: 'all' })}>Show all jobs</button>
  </div>` : null}
  </div>`;
}

export function JobList() {
  const list = useStore((s) => s.list);
  const byId = useStore((s) => s.jobs.byId);
  const run = useStore((s) => s.search.run);
  const streamed = useStore((s) => s.search.streamedIds);
  const route = useStore((s) => s.route);
  const counts = list.counts || {};
  const tabs = [
    { key: 'recommended', label: 'For you', count: counts.recommended },
    { key: 'fresh', label: 'New', count: counts.fresh },
    { key: 'all', label: 'All', count: counts.all },
    { key: 'saved', label: 'Saved', count: counts.saved },
    { key: 'applied', label: 'Applied', count: counts.applied },
    { key: 'rejected', label: 'Not a fit', count: counts.rejected },
  ];
  // early career: large IT-services fresher programmes, kept out of the main list (shown when there are any)
  if (counts.safety_net) tabs.splice(2, 0, { key: 'safety_net', label: 'Safety net', count: counts.safety_net });
  const jobs = list.ids.map((id) => byId[id]).filter(Boolean);
  const runActive = run && ACTIVE.has(run.status);
  const recent = new Set(streamed.slice(-3));
  const streamedSet = new Set(streamed);       // every job this search added, marked on its card
  const total = counts[list.view];
  return html`<div class="results" aria-label="Jobs">
    <div class="results-head">
      <${Tabs} label="Job views" tabs=${tabs} value=${list.view} onChange=${(v) => setList({ view: v })} size="sm" />
      <${Filters} />
    </div>
    <${VirtualList} className="job-list" aria-busy=${list.status === 'loading' ? 'true' : 'false'}
      items=${jobs} itemKey=${(j) => j.id} estimate=${190} gap=${10} onNearEnd=${loadMoreList}
      renderItem=${(j) => html`<${JobCard} job=${j} selected=${route.jobId === j.id} fresh=${!!(runActive && recent.has(j.id))} isNew=${streamedSet.has(j.id)} />`}
      before=${html`
        ${list.status === 'error' ? html`<${ErrorBox} message=${list.error} onRetry=${loadList} />` : null}
        ${list.status === 'loading' && !jobs.length ? html`<${Skeleton} rows=${5} />` : null}
        ${list.status !== 'loading' && list.status !== 'error' && !jobs.length ? (runActive
          ? html`<${EmptyState} icon="search" title="Looking for roles…">Matches appear here the moment each job is verified and analysed.</${EmptyState}>`
          : list.view === 'recommended'
            ? html`<${EmptyState} icon="spark" title="No recommendations yet">${run ? 'This search found no roles that fit well. Check “Not a fit” to see why, or tune locations and role focus.' : 'Run a search to discover roles that fit your profile.'}</${EmptyState}>`
            : html`<${EmptyState} icon="info" title="Nothing here">No jobs match these filters.</${EmptyState}>`) : null}`}
      after=${jobs.length ? html`<div class="list-foot">
        <span>${list.more ? html`<${Spinner} size=${12} /> Loading more…` : list.hasMore && total ? `${jobs.length} of ${plural(total, 'job')} · scroll for more` : plural(jobs.length, 'job')}</span>
        <button type="button" class="link-btn" onClick=${() => clearJobs('unsaved')}>Clear unsaved</button></div>` : null} />
  </div>`;
}
