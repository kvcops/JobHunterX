// Today — the daily home: what to do now (fresh jobs to apply to, follow-ups due, interviews to prepare, referral asks),
// the numbers that show whether it is working, and a box to paste a recruiter email so outcomes record themselves.
import { html, useEffect, useState, useCallback, useRef } from '../lib/preact.js';
import { useStore } from '../state/store.js';
import { recordOutcome, saveProfile, toast, errorText } from '../actions.js';
import { Button, ErrorBox, Notice, PageHead, ScoreRing, Skeleton, Icon } from '../components/ui.js';
import { NextActionPanel, WarmPaths, ACTION_ICON } from '../components/next_action.js';
import { loopApi, OUTCOME_LABEL, RELATIONS, RELATION_LABEL } from '../lib/api_loop.js';
import { relTime, safeUrl } from '../lib/format.js';

const SEEN_KEY = 'jhx.today.seenFresh';
const NOTIFY_ASKED_KEY = 'jhx.today.notifyAsked';

function readSeen() {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); }
}

function writeSeen(ids) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...ids].slice(-300))); } catch { /* storage full or blocked */ }
}

/** A native notification while the app is open, for fresh apply-now jobs not seen on an earlier visit. */
function notifyNewFresh(items) {
  const fresh = items.filter((i) => i.type === 'apply_now');
  const seen = readSeen();
  const fresher = fresh.filter((i) => !seen.has(i.job.id));
  fresh.forEach((i) => seen.add(i.job.id));
  writeSeen(seen);
  if (!fresher.length || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const first = fresher[0].job;
  try {
    const n = new Notification(fresher.length === 1 ? 'A fresh job to apply to' : `${fresher.length} fresh jobs to apply to`, {
      body: `${first.title} at ${first.company}${fresher.length > 1 ? ` and ${fresher.length - 1} more` : ''} — apply within 72 hours.`,
      tag: 'jhx-today-fresh',
      icon: '/assets/favicon.svg',
    });
    n.onclick = () => { window.focus(); location.hash = '#/today'; n.close(); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}

function NotifyAsk() {
  const supported = typeof Notification !== 'undefined';
  const [perm, setPerm] = useState(supported ? Notification.permission : 'unsupported');
  if (!supported || perm !== 'default') return null;
  return html`<${Button} size="sm" icon="bolt" onClick=${async () => {
    try { localStorage.setItem(NOTIFY_ASKED_KEY, '1'); } catch { /* ignore */ }
    setPerm(await Notification.requestPermission());
  }}>Notify me about fresh jobs</${Button}>`;
}

/** The numbers that show whether it is working, as one compact row. */
function StatRow({ c }) {
  if (!c || !c.applied_total) return null;              // a row of zeros tells nobody anything
  const per10 = c.interviews_per_10 == null ? '—' : c.interviews_per_10;
  const rate = c.response_rate == null ? '—' : `${Math.round(c.response_rate * 100)}%`;
  return html`<dl class="stat-row today-stats">
    <div class="stat-cell"><dt>Applied this week</dt><dd><strong>${c.applied_this_week}</strong></dd></div>
    <div class="stat-cell"><dt>Replies this week</dt><dd><strong>${c.replies_this_week}</strong><span class="stat-of"> · ${rate} reply rate</span></dd></div>
    <div class="stat-cell"><dt>Interviews per 10 applications</dt><dd><strong>${per10}</strong><span class="stat-of"> · ${c.interviews_total} of ${c.applied_total}</span></dd></div>
  </dl>
  <p class="small muted today-base">${c.base_rate.note}</p>`;
}

// Queue items grouped by what you do, in the order to do them.
const GROUPS = [
  { key: 'prep', types: ['prep_interview'], title: 'Prepare for interviews', icon: 'star', short: 'to prepare' },
  { key: 'follow', types: ['follow_up'], title: 'Follow up', icon: 'refresh', short: 'to follow up' },
  { key: 'apply', types: ['apply_now'], title: 'Apply while it is fresh', icon: 'bolt', short: 'to apply' },
  { key: 'refer', types: ['referral_first', 'referral_ask'], title: 'Message a person', icon: 'users', short: 'to ask' },
  { key: 'proof', types: ['build_proof'], title: 'Close a skill gap', icon: 'spark', short: 'skill gap' },
];

function itemKey(it) { return `${it.type}:${it.job.id}:${(it.ask && it.ask.id) || (it.contact && it.contact.id) || ''}`; }

function jumpTo(e, id) {
  e.preventDefault();
  const el = document.getElementById(id);
  if (el) { el.scrollIntoView({ block: 'start' }); el.focus({ preventScroll: true }); }
}

function Hero({ d }) {
  const fits = useStore((s) => (s.list.totals || {}).recommended || 0);       // not the filtered count
  const items = d.items;
  const n = items.length;
  const parts = GROUPS.map((g) => [g, items.filter((i) => g.types.includes(i.type)).length]).filter(([, k]) => k);
  return html`<section class="card today-hero" aria-labelledby="today-hero-title">
    <div class="today-hero-main">
      <div class=${`today-hero-count ${n ? '' : 'is-zero'}`} aria-hidden="true">${n ? n : html`<${Icon} name="check" size=${28} />`}</div>
      <div class="grow">
        <h2 id="today-hero-title" class="today-hero-title">${n ? html`${n === 1 ? 'One thing' : `${n} things`} to do <span class="serif">today</span>`
          : html`Nothing <span class="serif">urgent</span> today`}</h2>
        <p class="today-hero-sub">${n ? `A good day: up to ${d.plan.applications} well-matched applications and ${d.plan.messages} message to a person. More volume is not the goal.`
          : fits ? 'No follow-up is due and no posting is brand new. The older matches in your list are still worth a look.'
            : 'No follow-up is due and nothing in your list fits yet. A new search is the next step.'}</p>
        ${n ? null : html`<a class="btn btn-primary btn-sm" style=${{ marginTop: '12px' }} href="#/discover">${fits ? `Review ${fits} ${fits === 1 ? 'match' : 'matches'}` : 'Find new jobs'} <${Icon} name="arrow" size=${14} /></a>`}
        ${parts.length ? html`<ul class="today-hero-parts" aria-label="Jump to">${parts.map(([g, k]) => html`<li key=${g.key}>
          <a href=${`#/today`} onClick=${(e) => jumpTo(e, `today-${g.key}`)}><${Icon} name=${g.icon} size=${14} /> ${k} ${g.short}</a></li>`)}</ul>` : null}
      </div>
    </div>
    <${StatRow} c=${d.counters} />
  </section>`;
}

const RUNNING = new Set(['queued', 'running']);
/** Jobs exist, even when the filters of the list hide them all. */
const anyJobs = (s) => { const t = s.list.totals || {}; return (t.all || 0) + (t.rejected || 0) > 0 || Object.keys(s.jobs.byId).length > 0; };

/** First steps for someone who has not applied anywhere yet: each step is checked off from the app's own data. */
function GettingStarted({ counters }) {
  const hasProfile = useStore((s) => !!(s.profile.envelope && s.profile.envelope.profile));
  const hasJobs = useStore(anyJobs);
  const searching = useStore((s) => !!s.search.run && RUNNING.has(s.search.run.status));
  const counts = useStore((s) => s.list.totals) || {};
  const docs = useStore((s) => s.docs.items.length);
  const applied = (counters && counters.applied_total) || counts.applied || 0;
  if (applied) return null;
  const steps = [
    { done: hasProfile, title: 'Upload your resume', sub: 'Your skills, projects and internships are read from it.', href: '#/profile', cta: 'Open profile' },
    { done: hasJobs, title: 'Run your first search', sub: searching ? 'Searching now. The first jobs appear within a few minutes.' : 'Roles that fit your experience and cities, checked and explained.', href: '#/discover', cta: searching ? 'Watch it' : 'Search now' },
    { done: (counts.saved || 0) > 0, title: 'Save the roles you like', sub: 'Press the star on a job card. Saved jobs land in the Tracker.', href: '#/discover', cta: 'Pick roles' },
    { done: docs > 0, title: 'Make a tailored resume', sub: 'Open a job, then Application kit → resume for this job.', href: '#/discover', cta: 'Open a job' },
    { done: false, title: 'Apply, then mark it applied', sub: 'Follow-ups and interview prep then show up here by themselves.', href: '#/tracker', cta: 'Open tracker' },
  ];
  const next = steps.findIndex((st) => !st.done);
  const doneCount = steps.filter((st) => st.done).length;
  return html`<section class="card today-start" aria-labelledby="today-start-title">
    <div class="row space wrap">
      <h2 id="today-start-title" class="today-group-title"><${Icon} name="arrow" size=${16} /> Get your first application out</h2>
      <span class="small muted">${doneCount} of ${steps.length} done</span>
    </div>
    <ol class="start-steps">${steps.map((st, i) => html`<li key=${st.title} class=${`start-step ${st.done ? 'is-done' : ''} ${i === next ? 'is-next' : ''}`}>
      <span class="start-dot" aria-hidden="true">${st.done ? html`<${Icon} name="check" size=${13} />` : i + 1}</span>
      <div class="grow"><div class="start-title">${st.title}${st.done ? html`<span class="sr-only"> (done)</span>` : null}</div>
        ${i === next ? html`<div class="small muted">${st.sub}</div>` : null}</div>
      ${i === next ? html`<a class="btn btn-primary btn-sm" href=${st.href}>${st.cta} <${Icon} name="arrow" size=${14} /></a>` : null}
    </li>`)}</ol>
  </section>`;
}

function QueueCard({ item, onChanged }) {
  const [open, setOpen] = useState(false);
  const a = item.action;
  const job = item.job;
  const ask = item.type === 'referral_ask';
  const panelJob = { ...job, next_action: a };
  const apply = item.type === 'apply_now' && safeUrl(job.apply_url);
  const [saving, setSaving] = useState(false);
  const applied = async () => {
    setSaving(true);
    const ok = await recordOutcome(job.id, { tracking_status: 'applied' });
    setSaving(false);
    if (ok) onChanged();
  };
  const toggleLabel = { follow_up: 'Write the follow-up', referral_first: 'Find who you know', build_proof: 'See the gap', prep_interview: 'Details' }[item.type] || 'Do it';
  return html`<article class=${`today-card today-${item.type}`}>
    <span class="na-icon" aria-hidden="true"><${Icon} name=${ACTION_ICON[a.kind] || 'info'} size=${16} /></span>
    <div class="today-card-body">
      <div class="today-card-head">
        <div class="grow">
          <span class="today-do">${a.label}</span>
          <h3 class="today-title"><a href=${`#/discover/job/${encodeURIComponent(job.id)}`}>${job.title}</a></h3>
          <div class="today-job small">${[job.company, job.location, job.posted_at && `posted ${relTime(job.posted_at)}`].filter(Boolean).join(' · ')}</div>
        </div>
        ${typeof job.score === 'number' ? html`<${ScoreRing} score=${job.score} verdict=${job.verdict} size=${42} animate=${false} />` : null}
      </div>
      <p class="small muted today-reason">${a.reason}</p>
      <div class="row gap wrap today-actions">
        ${apply ? html`<a class="btn btn-primary btn-sm" href=${apply} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${14} /> Apply</a>` : null}
        ${item.type === 'prep_interview' ? html`<a class="btn btn-primary btn-sm" href=${`#/interview/${encodeURIComponent(job.id)}`}><${Icon} name="star" size=${14} /> Open interview prep</a>` : null}
        ${ask && safeUrl(item.contact.linkedin_url) ? html`<a class="btn btn-sm" href=${safeUrl(item.contact.linkedin_url)} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${14} /> ${item.contact.name}</a>` : null}
        ${ask ? html`<${Button} size="sm" onClick=${() => setOpen(!open)} aria-expanded=${open ? 'true' : 'false'}>${open ? 'Hide message' : 'Message'}</${Button}>` : null}
        ${ask ? html`<${AskButtons} item=${item} onChanged=${onChanged} />` : null}
        ${!ask && item.type !== 'apply_now' ? html`<${Button} size="sm" variant=${item.type === 'prep_interview' ? 'secondary' : 'primary'}
          onClick=${() => setOpen(!open)} aria-expanded=${open ? 'true' : 'false'}>${open ? 'Hide' : toggleLabel}</${Button}>` : null}
        ${item.type === 'apply_now' ? html`<a class="btn btn-sm" href=${`#/discover/job/${encodeURIComponent(job.id)}/kit`}><${Icon} name="doc" size=${14} /> Tailor my resume</a>
          <${Button} size="sm" icon="check" busy=${saving} onClick=${applied}>I applied</${Button}>` : null}
      </div>
      ${open && ask ? html`<${WarmPaths} job=${job} auto onChanged=${onChanged} />` : open ? html`<${NextActionPanel} job=${panelJob} onChanged=${onChanged} />` : null}
    </div>
  </article>`;
}

function QueueGroup({ g, items, onChanged }) {
  return html`<section class="today-group" id=${`today-${g.key}`} tabindex="-1" aria-labelledby=${`today-${g.key}-h`}>
    <h2 class="today-group-title" id=${`today-${g.key}-h`}><${Icon} name=${g.icon} size=${16} /> ${g.title} <span class="today-group-n">${items.length}</span></h2>
    <div class="today-queue">${items.map((it) => html`<${QueueCard} key=${itemKey(it)} item=${it} onChanged=${onChanged} />`)}</div>
  </section>`;
}

function AskButtons({ item, onChanged }) {
  const [busy, setBusy] = useState(false);
  const act = async (body) => {
    setBusy(true);
    try {
      await (item.ask ? loopApi.updateAsk(item.ask.id, body)
        : loopApi.createAsk({ contact_id: item.contact.id, job_id: item.job.id, ...body }));
      onChanged();
    } catch (err) { toast(errorText(err), 'danger'); } finally { setBusy(false); }
  };
  return !item.ask || item.ask.status === 'to_ask'
    ? html`<${Button} size="sm" variant="primary" busy=${busy} onClick=${() => act({ status: 'asked' })}>Mark asked</${Button}>`
    : html`<${Button} size="sm" variant="primary" busy=${busy} onClick=${() => act({ follow_up: true })}>Mark nudged</${Button}>
      <${Button} size="sm" onClick=${() => act({ status: 'agreed' })}>They agreed</${Button}>
      <${Button} size="sm" onClick=${() => act({ status: 'no_reply' })}>No reply</${Button}>`;
}

function KnowRow({ row, onAnswer, onSaved }) {
  const { job, company } = row;
  const [step, setStep] = useState('ask');            // ask | form | saved | nobody
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('alumni');
  const [busy, setBusy] = useState(false);
  const run = async (call, next) => {
    setBusy(true);
    try { await call(); onAnswer(); setStep(next); return true; } catch (err) { toast(errorText(err), 'danger'); return false; } finally { setBusy(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    if (await run(() => loopApi.knowSomeone({ job_id: job.id, name: name.trim(), relation }), 'saved')) onSaved();
  };
  return html`<li class="know-row">
    <div class="row gap wrap">
      <div class="grow"><strong>${company}</strong>
        <div class="small"><a href=${`#/discover/job/${encodeURIComponent(job.id)}`}>${job.title}</a>${row.openings > 1 ? html`<span class="muted"> and ${row.openings - 1} more</span>` : null}</div></div>
      ${step === 'ask' ? html`<${Button} size="sm" variant="primary" onClick=${() => setStep('form')}>I know someone</${Button}>
        <${Button} size="sm" busy=${busy} onClick=${() => run(() => loopApi.knowNobody(job.id), 'nobody')}>Nobody</${Button}>` : null}
    </div>
    ${step === 'form' ? html`<form class="row gap wrap" onSubmit=${save}>
      <input class="input input-sm grow" required maxlength="120" value=${name} onInput=${(e) => setName(e.currentTarget.value)} placeholder="Their name" aria-label=${`Who you know at ${company}`} />
      <select class="input input-sm" value=${relation} onChange=${(e) => setRelation(e.currentTarget.value)} aria-label="How you know them">
        ${RELATIONS.map((r) => html`<option key=${r} value=${r}>${RELATION_LABEL[r]}</option>`)}</select>
      <${Button} type="submit" size="sm" variant="primary" busy=${busy} disabled=${!name.trim()}>Save and draft a message</${Button}>
      <${Button} size="sm" onClick=${() => setStep('ask')}>Cancel</${Button}></form>` : null}
    ${step === 'saved' ? html`<${WarmPaths} job=${job} auto onChanged=${onSaved} />` : null}
    ${step === 'nobody' ? html`<p class="small muted" role="status">Noted, this company will not be asked about again. ${safeUrl(row.alumni_url)
      ? html`<a href=${safeUrl(row.alumni_url)} target="_blank" rel="noopener noreferrer">Look for people from your college there</a>`
      : html`Add your college to <a href="#/profile">your profile</a> to get a search for its alumni.`}</p>` : null}
  </li>`;
}

/** Companies with a job that fits and no saved contact. The rows stay put once one is answered, so its message stays open. */
function KnowHere({ people, onSaved }) {
  const [kept, setKept] = useState(null);
  const rows = kept || people;
  if (!rows.length) return null;
  return html`<section class="card know-here" aria-labelledby="know-h">
    <h2 class="today-group-title" id="know-h"><${Icon} name="users" size=${16} /> Who do you know here?</h2>
    <p class="small muted">These companies have a job that could fit you. A senior, a classmate or a past colleague is the best first message.</p>
    <ul class="know-list">${rows.map((r) => html`<${KnowRow} key=${r.job.id} row=${r} onAnswer=${() => setKept(rows)} onSaved=${onSaved} />`)}</ul>
  </section>`;
}

/** Asked once: the accepted employment types decide which openings are searched for at all. */
function WorkTypes({ onDone }) {
  const profile = useStore((s) => s.profile.envelope && s.profile.envelope.profile);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  if (!profile) return null;
  const toggle = (t) => setPicked(picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t]);
  const save = async () => {
    setBusy(true);
    try {
      const prefs = profile.preferences;
      if (picked.length && !(await saveProfile({ ...profile, preferences: { ...prefs, employment_types: [...new Set([...prefs.employment_types, ...picked])] } }, { quiet: true }))) {
        toast('Could not save this to your profile. Please try again.', 'danger');
        return;
      }
      await loopApi.workTypesAnswered();
      onDone();
    } catch (err) { toast(errorText(err), 'danger'); } finally { setBusy(false); }
  };
  return html`<section class="card know-here" aria-labelledby="wt-h">
    <h2 class="today-group-title" id="wt-h"><${Icon} name="search" size=${16} /> Are internships or contract roles fine too?</h2>
    <p class="small muted">Only full-time jobs are searched now. Many first openings are internships or contracts. You can change this later in your profile.</p>
    <div class="row gap wrap">
      ${[['internship', 'Internships'], ['contract', 'Contract roles']].map(([t, label]) => html`<label class="row gap small" key=${t}>
        <input type="checkbox" checked=${picked.includes(t)} onChange=${() => toggle(t)} /> ${label}</label>`)}
      <${Button} size="sm" variant="primary" busy=${busy} onClick=${save}>${picked.length ? 'Save' : 'No, full-time only'}</${Button}>
    </div>
  </section>`;
}

/** What the last background check found, in its own numbers. */
function WatchLine({ w }) {
  if (!w || !w.at || !w.drop) return null;
  const d = w.drop;
  const bits = [d.fit && `${d.fit} fit you`, d.weak && `${d.weak} weaker matches`, d.rejected && `${d.rejected} ruled out`, d.waiting && `${d.waiting} wait for the next check`].filter(Boolean);
  return html`<section class="card know-here" aria-labelledby="watch-h">
    <h2 class="today-group-title" id="watch-h"><${Icon} name="refresh" size=${16} /> Watchlist check <span class="small muted">${relTime(w.at)}</span></h2>
    <p class="small">${d.note}</p>
    ${d.seen ? html`<details><summary class="small">${d.seen} openings looked at</summary>
      <p class="small muted">${bits.join(' · ')}</p>
      ${d.reasons.length ? html`<ul class="bullets small">${d.reasons.map((r) => html`<li key=${r.key}>${r.label}: ${r.count}</li>`)}</ul>` : null}</details>` : null}
  </section>`;
}

function PasteEmail({ onRecorded }) {
  const [text, setText] = useState('');
  const [res, setRes] = useState(null);
  const [kind, setKind] = useState('');
  const [jobId, setJobId] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const classify = async () => {
    setBusy('read'); setMsg(''); setRes(null);
    try {
      const r = await loopApi.classifyEmail(text);
      setRes(r); setKind(r.kind); setJobId(r.candidates[0] ? r.candidates[0].job_id : '');
    } catch (err) { setMsg(err.message || String(err)); } finally { setBusy(''); }
  };
  const record = async () => {
    setBusy('save'); setMsg('');
    try {
      const r = await loopApi.applyEmail(jobId, kind, res && res.interview_at);
      setMsg(`Recorded: ${OUTCOME_LABEL[kind]} — ${r.job.title} at ${r.job.company}.`);
      setText(''); setRes(null);
      onRecorded();
    } catch (err) { setMsg(err.message || String(err)); } finally { setBusy(''); }
  };
  return html`<section class="card today-inbox" aria-labelledby="today-inbox-h">
    <h2 class="today-group-title" id="today-inbox-h"><${Icon} name="doc" size=${16} /> Got a reply? Paste it here</h2>
    <p class="small muted">Paste a recruiter email or message as it is. Your AI model reads it to find the application it belongs to. Nothing is sent to the recruiter.</p>
    <textarea class="input" rows="5" value=${text} onInput=${(e) => setText(e.currentTarget.value)}
      placeholder="Hi, thanks for applying to the … role. We'd like to schedule …" aria-label="Recruiter message"></textarea>
    <div class="row gap"><${Button} size="sm" icon="spark" busy=${busy === 'read'} disabled=${text.trim().length < 10} onClick=${classify}>Read it</${Button}></div>
    ${res ? html`<div class="stack today-inbox-result">
      <div class="row gap wrap small">
        <span>Looks like:</span>
        <select class="input input-sm" value=${kind} onChange=${(e) => setKind(e.currentTarget.value)} aria-label="Kind of message">
          ${Object.keys(OUTCOME_LABEL).map((k) => html`<option value=${k} key=${k}>${OUTCOME_LABEL[k]}</option>`)}
        </select>
        ${res.company ? html`<span class="fact">${res.company}</span>` : null}
        ${res.role ? html`<span class="fact">${res.role}</span>` : null}
        ${(res.dates || []).slice(0, 3).map((d) => html`<span class="fact" key=${d}>${d}</span>`)}
        <span class="muted">${res.method === 'llm' ? 'read by AI' : 'read by keywords'}</span>
      </div>
      ${res.summary ? html`<p class="small muted">${res.summary}</p>` : null}
      ${res.candidates.length ? html`<div class="stack today-candidates" role="radiogroup" aria-label="Which application">
        ${res.candidates.map((c) => html`<label class="row gap small" key=${c.job_id}>
          <input type="radio" name="inbox-job" checked=${jobId === c.job_id} onChange=${() => setJobId(c.job_id)} />
          <span class="grow">${c.title} · ${c.company}</span><span class="muted">${Math.round(c.match_score * 100)}% match</span>
        </label>`)}
      </div>` : html`<${Notice} tone="warning">No application matched. Mark the job as applied in the tracker first, then paste again.</${Notice}>`}
      <div class="row gap">
        <${Button} variant="primary" size="sm" icon="check" busy=${busy === 'save'} disabled=${!jobId || kind === 'other'} onClick=${record}>Record it</${Button}>
        <${Button} size="sm" onClick=${() => setRes(null)}>Cancel</${Button}>
      </div>
    </div>` : null}
    ${msg ? html`<p class="small" role="status">${msg}</p>` : null}
  </section>`;
}

export function TodayView() {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;                      // only the newest answer counts
    setState((s) => ({ ...s, loading: !s.data, error: '' }));
    try {
      const data = await loopApi.today(10);
      if (mine !== seq.current) return;
      setState({ loading: false, data, error: '' });
      notifyNewFresh(data.items || []);
    } catch (err) {
      if (mine === seq.current) setState((s) => ({ ...s, loading: false, error: err.message || String(err) }));
    }
  }, []);
  const finishedRun = useStore((s) => (s.search.run && !RUNNING.has(s.search.run.status) ? s.search.run.id : ''));
  useEffect(() => { load(); return () => { seq.current++; }; }, [load, finishedRun]);        // again when a search ends
  useEffect(() => {
    const t = setInterval(load, 15 * 60_000);        // the watchlist checks every few hours; a light refresh while open
    return () => clearInterval(t);
  }, [load]);

  const d = state.data;
  const hasJobs = useStore(anyJobs);
  const listKnown = useStore((s) => !!s.list.counts || s.list.status === 'error');
  const busyDay = !!d && d.items.length > 0;
  const brandNew = !!d && !busyDay && listKnown && !hasJobs && !d.counters.applied_total;   // only the first steps, no row of zeros
  const waiting = d ? !busyDay && !listKnown && !hasJobs : state.loading;
  const groups = d ? GROUPS.map((g) => [g, d.items.filter((i) => g.types.includes(i.type))]).filter(([, its]) => its.length) : [];
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return html`<div class="view view-today">
    <${PageHead} title="Today" sub=${today}
      actions=${html`<${NotifyAsk} /><${Button} size="sm" icon="refresh" busy=${state.loading && !!d} onClick=${load}>Refresh</${Button}>`} />
    <div class="page-scroll">
      <div class="today-grid">
        <div class="today-main">
          ${state.error ? html`<${ErrorBox} message=${state.error} onRetry=${load} />` : null}
          ${waiting ? html`<div class="today-loading" aria-busy="true"><span class="sr-only" role="status">Loading today's queue</span>
            <${Skeleton} card lines=${3} /><${Skeleton} rows=${3} /></div>` : null}
          ${d && !waiting && !brandNew ? html`<${Hero} d=${d} />` : null}
          ${d && !waiting ? html`<${GettingStarted} counters=${d.counters} />` : null}
          ${groups.map(([g, its]) => html`<${QueueGroup} key=${g.key} g=${g} items=${its} onChanged=${load} />`)}
          ${d ? html`<${KnowHere} people=${d.people} onSaved=${load} />` : null}
        </div>
        <aside class="today-side" aria-label="Replies and the watchlist">
          ${d && d.ask_work_types ? html`<${WorkTypes} onDone=${load} />` : null}
          ${d ? html`<${WatchLine} w=${d.watch} />` : null}
          <${PasteEmail} onRecorded=${load} />
        </aside>
      </div>
    </div>
  </div>`;
}
