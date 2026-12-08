// Today — the daily home: what to do now (fresh jobs to apply to, follow-ups due, interviews to prepare, referral asks),
// the numbers that show whether it is working, and a box to paste a recruiter email so outcomes record themselves.
import { html, useEffect, useState, useCallback } from '../lib/preact.js';
import { Button, Badge, EmptyState, ErrorBox, Notice, PageHead, Skeleton, Icon } from '../components/ui.js';
import { NextActionBadge, NextActionPanel, ACTION_ICON } from '../components/next_action.js';
import { loopApi, OUTCOME_LABEL } from '../lib/api_loop.js';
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

function Counters({ c }) {
  if (!c) return null;
  const per10 = c.interviews_per_10 == null ? '—' : c.interviews_per_10;
  const rate = c.response_rate == null ? '—' : `${Math.round(c.response_rate * 100)}%`;
  return html`<div class="stats today-stats">
    <div class="stat"><div class="label">Applied this week</div><div class="value">${c.applied_this_week}</div>
      <div class="hint">aim ${c.weekly_target.min}–${c.weekly_target.max} tailored</div></div>
    <div class="stat"><div class="label">Replies this week</div><div class="value">${c.replies_this_week}</div>
      <div class="hint">${c.replies_total} in all · ${rate} reply rate</div></div>
    <div class="stat"><div class="label">Interviews per 10 applications</div><div class="value">${per10}</div>
      <div class="hint">${c.interviews_total} of ${c.applied_total} applications</div></div>
  </div>`;
}

function QueueCard({ item, onChanged }) {
  const [open, setOpen] = useState(false);
  const a = item.action;
  const job = item.job;
  const ask = item.type === 'referral_ask';
  const panelJob = { ...job, next_action: a };
  return html`<article class=${`card today-card today-${item.type}`}>
    <div class="row gap">
      <span class="na-icon"><${Icon} name=${ACTION_ICON[a.kind] || 'info'} size=${16} /></span>
      <div class="grow">
        <div class="today-title">${a.label}</div>
        <div class="small"><a href=${`#/discover/job/${encodeURIComponent(job.id)}`}>${job.title}</a><span class="muted"> · ${job.company}</span>
          ${job.posted_at ? html`<span class="muted"> · posted ${relTime(job.posted_at)}</span>` : null}</div>
        <p class="small muted today-reason">${a.reason}</p>
      </div>
      ${!ask ? html`<${NextActionBadge} action=${a} />` : html`<${Badge} tone="info">Referral</${Badge}>`}
    </div>
    <div class="row gap wrap today-actions">
      ${item.type === 'apply_now' && safeUrl(job.apply_url) ? html`<a class="btn btn-primary btn-sm" href=${safeUrl(job.apply_url)} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${14} /> Apply</a>` : null}
      ${ask && safeUrl(item.contact.linkedin_url) ? html`<a class="btn btn-sm" href=${safeUrl(item.contact.linkedin_url)} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${14} /> ${item.contact.name}</a>` : null}
      ${ask ? html`<${AskButtons} item=${item} onChanged=${onChanged} />` : null}
      ${!ask && item.type !== 'apply_now' ? html`<${Button} size="sm" onClick=${() => setOpen(!open)} aria-expanded=${open ? 'true' : 'false'}>${open ? 'Hide' : 'Do it'}</${Button}>` : null}
    </div>
    ${open ? html`<${NextActionPanel} job=${panelJob} onChanged=${onChanged} />` : null}
  </article>`;
}

function AskButtons({ item, onChanged }) {
  const [busy, setBusy] = useState(false);
  const act = async (body) => {
    setBusy(true);
    try { await loopApi.updateAsk(item.ask.id, body); onChanged(); } finally { setBusy(false); }
  };
  return item.ask.status === 'to_ask'
    ? html`<${Button} size="sm" busy=${busy} onClick=${() => act({ status: 'asked' })}>Mark asked</${Button}>`
    : html`<${Button} size="sm" busy=${busy} onClick=${() => act({ follow_up: true })}>Mark nudged</${Button}>
      <${Button} size="sm" onClick=${() => act({ status: 'agreed' })}>They agreed</${Button}>
      <${Button} size="sm" onClick=${() => act({ status: 'no_reply' })}>No reply</${Button}>`;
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
  return html`<section class="card today-inbox">
    <h2 class="sec-title">Got a reply? Paste it here</h2>
    <p class="small muted">Paste a recruiter email or message as it is. It is read here and matched to your application — nothing is sent anywhere.</p>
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
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: !s.data, error: '' }));
    try {
      const data = await loopApi.today(10);
      setState({ loading: false, data, error: '' });
      notifyNewFresh(data.items || []);
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message || String(err) }));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(load, 15 * 60_000);        // the watchlist checks every few hours; a light refresh while open
    return () => clearInterval(t);
  }, [load]);

  const d = state.data;
  return html`<div class="today stack">
    <${PageHead} title="Today" sub="About 20 minutes: apply early, follow up once, ask a person to refer you."
      actions=${html`<${NotifyAsk} /><${Button} size="sm" icon="refresh" onClick=${load}>Refresh</${Button}>`} />
    ${state.error ? html`<${ErrorBox} message=${state.error} onRetry=${load} />` : null}
    ${state.loading ? html`<${Skeleton} card lines=${4} />` : null}
    ${d ? html`<${Counters} c=${d.counters} />` : null}
    ${d && d.items.length ? html`<div class="stack today-queue">${d.items.map((it) => html`<${QueueCard}
        key=${`${it.type}:${it.job.id}:${(it.ask && it.ask.id) || ''}`} item=${it} onChanged=${load} />`)}</div>` : null}
    ${d && !d.items.length ? html`<${EmptyState} icon="check" title="Nothing urgent today"
        action=${html`<a class="btn btn-primary" href="#/discover">Find new jobs</a>`}>
        Run a search or check your companies — fresh postings show up here first.</${EmptyState}>` : null}
    <${PasteEmail} onRecorded=${load} />
  </div>`;
}
