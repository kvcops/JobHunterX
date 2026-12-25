// Discover: job cards, filters and the virtualised results list.
import { html, useState, useEffect, memo } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { setList, clearFilters, loadList, loadMoreList, toggleSaved, navigate, clearJobs } from '../../actions.js';
import { VirtualList } from '../../components/virtual.js';
import { Badge, Button, ScoreRing, Skeleton, EmptyState, ErrorBox, Tabs, Icon, Monogram, Spinner, VERDICT_TONE } from '../../components/ui.js';
import { VERDICT_LABEL, WORK_MODE_LABEL, relTime, fmtSalary, fmtRange, experienceText, plural, safeUrl, REACH_SHORT, REACH_TONE } from '../../lib/format.js';
import { hasFilters, jobType, setAside, JOB_TYPES } from '../../state/domain.js';
import { loopApi } from '../../lib/api_loop.js';
import { ACTIVE } from './run_status.js';
import { Filters } from './filters.js';

// ---------------------------------------------------------------------------- job list
const jobHref = (job) => `#/discover/job/${encodeURIComponent(job.id)}`;

/** The years a posting asks for, coloured by how reachable they are. */
function yearsAsked(m) {
  const exp = m && m.experience;
  if (!exp || (exp.required_min == null && exp.required_max == null)) return { text: 'Years not stated', tone: 'unknown' };
  const tone = m.years_out_of_reach ? 'danger' : exp.fit === 'within' ? 'success' : exp.fit === 'under' ? 'warning' : 'info';
  return { text: `${fmtRange(exp.required_min, exp.required_max)} asked`, tone, hint: experienceText(exp) };
}

/** What stands in the way or makes this job special; most jobs have none of these. */
function flagsOf(job, isNew, aside) {
  const m = job.match;
  return [
    isNew && ['accent', 'New this search'],
    aside === 'closed' && ['danger', 'Closed'],
    aside === 'old' && ['warning', 'Posted too long ago'],
    m && m.scam && ['high', 'critical'].includes(m.scam.level) && ['danger', 'Scam signals'],
    job.validation.status === 'stale' && ['warning', 'May be closed'],
    job.needs_account && ['warning', 'Sign-in needed', 'This site makes you sign in before applying. Auto-apply is off; documents still work.'],
    job.match_stale && ['warning', 'Profile changed', 'Scored before your last profile change'],
    job.reach && job.reach.application_email && ['success', 'Email route', 'The posting gives an address to write to'],
    job.reach && ['caution', 'avoid'].includes(job.reach.company_verdict) && ['warning', 'Company: be careful'],
  ].filter(Boolean);
}

/** The one thing to do about this job. Applying opens the posting; everything else is done on the job's own page. */
function MainAction({ job, aside }) {
  const a = aside ? null : job.next_action;
  if (a && a.kind === 'apply_now' && safeUrl(job.apply_url)) {
    return html`<a class="btn btn-primary btn-sm" href=${safeUrl(job.apply_url)} target="_blank" rel="noopener noreferrer" title=${a.reason}
      aria-label=${`${a.label}: ${job.title} at ${job.company}`}>${a.label} <${Icon} name="external" size=${13} /></a>`;
  }
  const quiet = !a || a.kind === 'skip';
  return html`<a class=${quiet ? 'job-why' : 'btn btn-sm'} href=${jobHref(job)} title=${a ? a.reason : undefined}
    aria-label=${`${quiet ? 'See why' : a.label}: ${job.title} at ${job.company}`}>${quiet ? 'See why' : a.label} <${Icon} name="arrow" size=${13} /></a>`;
}

function JobCardView({ job, selected, index = 0, fresh, isNew }) {
  const pendingSave = useStore((s) => !!s.pending.save[job.id]);
  const m = job.match;
  const r = job.reach;
  const years = yearsAsked(m);
  const places = job.locations && job.locations.length ? job.locations.slice(0, 2).join(', ') + (job.locations.length > 2 ? ` +${job.locations.length - 2}` : '') : job.location;
  const type = jobType(job);
  const aside = setAside(job);
  const flags = flagsOf(job, isNew, aside);
  return html`<article class=${`job-card ${m && m.verdict === 'incompatible' ? 'is-rejected' : ''} ${selected ? 'is-selected' : ''} ${fresh ? 'is-fresh' : ''}`}
      style=${{ '--i': Math.min(index, 14) }}>
    <button type="button" class="job-main" onClick=${() => navigate(jobHref(job))} aria-label=${`Open ${job.title} at ${job.company}`} aria-current=${selected ? 'true' : undefined}>
      <div class="job-top">
        <${Monogram} name=${job.company} />
        <div class="job-body">
          <h3 class="job-title">${job.title || 'Untitled role'}</h3>
          <div class="job-sub"><strong>${job.company || 'Unknown company'}</strong><span title=${job.location}>${places || 'Place not stated'}</span>
            ${job.work_mode !== 'unknown' ? html`<span>${WORK_MODE_LABEL[job.work_mode]}</span>` : null}</div>
        </div>
        <${ScoreRing} score=${m ? m.score : null} verdict=${m && m.verdict} size=${44} animate=${!!fresh} />
      </div>
      <div class="job-facts">
        <span class="job-fact"><${Icon} name="calendar" size=${13} />${job.posted_at ? `Posted ${relTime(job.posted_at)}` : `Found ${relTime(job.first_seen_at || job.discovered_at)}`}</span>
        <span class=${`job-fact tone-text-${years.tone}`} title=${years.hint}><${Icon} name="user" size=${13} />${years.text}</span>
        ${type === 'internship' || type === 'contract' ? html`<span class="job-fact"><${Icon} name="doc" size=${13} />${JOB_TYPES.find((t) => t[0] === type)[1]}</span>` : null}
        ${job.salary ? html`<span class="job-fact">${fmtSalary(job.salary)}</span>` : null}
      </div>
      <p class="job-headline">${m ? html`<span class=${`job-verdict tone-${VERDICT_TONE[m.verdict]}`}>${VERDICT_LABEL[m.verdict]}</span>
        ${(m.headline || '').replace(/^Not a fit: /, '')}` : 'Not scored against your profile yet.'}</p>
      ${flags.length ? html`<div class="job-flags">${flags.map(([tone, text, hint]) => html`<${Badge} key=${text} tone=${tone} title=${hint}>${text}</${Badge}>`)}</div>` : null}
    </button>
    <div class="job-foot">
      <${MainAction} job=${job} aside=${aside} />
      ${r && !aside ? html`<span class=${`job-reach tone-${REACH_TONE[r.level]}`} title=${r.headline}>${REACH_SHORT[r.level]}</span>` : html`<span class="grow"></span>`}
      <button type="button" class=${`icon-btn save-btn ${job.saved ? 'on' : ''}`} aria-pressed=${job.saved ? 'true' : 'false'}
        aria-label=${job.saved ? 'Unsave job' : 'Save job'} disabled=${pendingSave} onClick=${() => toggleSaved(job.id)}>
        <${Icon} name="star" size=${15} /></button>
    </div>
  </article>`;
}
/** Re-renders only when its own job (or selection / freshness) changes, not on every live update of the search. */
export const JobCard = memo(JobCardView);

/** Why the list is empty, and the one thing to do about it. */
function NoJobs({ list, run }) {
  const counts = list.counts || {};
  const total = (list.totals || {})[list.view] || 0;
  const [hidden, setHidden] = useState(0);         // fitting jobs that are only too old to recommend
  const recommending = ['recommended', 'fresh'].includes(list.view);
  useEffect(() => { if (recommending) loopApi.jobAge().then((a) => setHidden(a.hidden)).catch(() => {}); }, [recommending, run && run.status]);
  if (hasFilters(list) && total) {                 // with nothing to filter, the reasons below are the honest ones
    return html`<${EmptyState} icon="sliders" title="No jobs match these filters"
      action=${html`<${Button} size="sm" onClick=${clearFilters}>Clear filters</${Button}>`}>${plural(total, 'job')} in this tab ${total === 1 ? 'is' : 'are'} hidden by them.</${EmptyState}>`;
  }
  if (run && ACTIVE.has(run.status)) {
    return html`<${EmptyState} icon="search" title="Looking for roles…">Matches appear here the moment each job is verified and analysed.</${EmptyState}>`;
  }
  if (['saved', 'applied', 'rejected', 'safety_net'].includes(list.view)) {
    return html`<${EmptyState} icon=${list.view === 'saved' ? 'star' : 'info'} title="Nothing here yet">${{ saved: 'Press the star on a job to keep it here.', applied: 'Mark a job as applied and it shows up here.',
      rejected: 'Jobs that do not fit, are closed or are too old land here, with the reason.' }[list.view] || ''}</${EmptyState}>`;
  }
  if (hidden) {
    return html`<${EmptyState} icon="calendar" title="Older jobs are hidden, run a new search"
      action=${html`<${Button} size="sm" onClick=${() => setList({ view: 'rejected' })}>Show them</${Button}>`}>
      ${plural(hidden, 'job')} that fit you ${hidden === 1 ? 'was' : 'were'} posted too long ago to be worth your time. Press Search now for fresh ones.</${EmptyState}>`;
  }
  if (counts.rejected) {
    return html`<${EmptyState} icon="spark" title=${list.view === 'fresh' ? 'Nothing new that fits' : 'Nothing worth applying to yet'}
      action=${html`<${Button} size="sm" onClick=${() => setList({ view: 'rejected' })}>See why ${plural(counts.rejected, 'job')} did not fit</${Button}>`}>
      The reasons show what to change: add a city or a role under Tune, then search again.</${EmptyState}>`;
  }
  if (run && run.status !== 'completed') {
    return html`<${EmptyState} icon="alert" title=${run.status === 'cancelled' ? 'The search was stopped' : 'The last search did not finish'}>${run.error || 'Press Search now to try again.'}</${EmptyState}>`;
  }
  return html`<${EmptyState} icon="spark" title=${run ? 'The last search found no jobs' : 'No jobs yet'}>${run ? 'Add a city or a role under Tune, then search again.'
    : 'Press Search now to find roles that fit your profile.'}</${EmptyState}>`;
}

export function JobList() {
  const list = useStore((s) => s.list);
  const byId = useStore((s) => s.jobs.byId);
  const run = useStore((s) => s.search.run);
  const streamed = useStore((s) => s.search.streamedIds);
  const route = useStore((s) => s.route);
  const counts = list.counts || {};
  const totals = list.totals || {};
  const tabs = [
    { key: 'recommended', label: 'For you', count: counts.recommended },
    { key: 'fresh', label: 'New', count: counts.fresh },
    { key: 'all', label: 'All', count: counts.all },
    { key: 'saved', label: 'Saved', count: counts.saved },
    { key: 'applied', label: 'Applied', count: counts.applied },
    { key: 'rejected', label: 'Not a fit', count: counts.rejected },
  ];
  // early career: large IT-services fresher programmes, kept out of the main list (shown when there are any)
  if (totals.safety_net || list.view === 'safety_net') tabs.splice(2, 0, { key: 'safety_net', label: 'Safety net', count: counts.safety_net });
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
    <${VirtualList} className=${`job-list ${list.stale ? 'is-stale' : ''}`} aria-busy=${list.status === 'loading' ? 'true' : 'false'}
      items=${jobs} itemKey=${(j) => j.id} estimate=${196} gap=${10} onNearEnd=${loadMoreList}
      renderItem=${(j) => html`<${JobCard} job=${j} selected=${route.jobId === j.id} fresh=${!!(runActive && recent.has(j.id))} isNew=${streamedSet.has(j.id)} />`}
      before=${html`
        ${list.view === 'rejected' && jobs.length ? html`<p class="tab-note">Not a fit, closed, or posted too long ago. Kept so you can check the reason.</p>` : null}
        ${list.status === 'error' ? html`<${ErrorBox} message=${list.error} onRetry=${loadList} />` : null}
        ${list.status === 'loading' && !jobs.length ? html`<${Skeleton} rows=${5} />` : null}
        ${list.status === 'ready' && !jobs.length ? html`<${NoJobs} list=${list} run=${run} />` : null}`}
      after=${jobs.length ? html`<div class="list-foot">
        <span>${list.more ? html`<${Spinner} size=${12} /> Loading more…` : list.hasMore && total ? `${jobs.length} of ${plural(total, 'job')} · scroll for more` : plural(jobs.length, 'job')}</span>
        <button type="button" class="link-btn" onClick=${() => clearJobs('unsaved')}>Clear unsaved</button></div>` : null} />
  </div>`;
}
