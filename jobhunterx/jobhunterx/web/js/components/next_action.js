// Next action per job (intelligence/next_action.py): a small chip for job cards and a panel with the one button
// that does it. The job payloads from /api/jobs and /api/jobs/{id} carry `next_action`.
import { html, useState } from '../lib/preact.js';
import { Badge, Button, Icon, Notice, Spinner } from './ui.js';
import { loopApi, copyToClipboard, ASK_LABEL, RELATION_LABEL } from '../lib/api_loop.js';
import { fmtDate, safeUrl } from '../lib/format.js';

export const ACTION_TONE = {
  apply_now: 'success', referral_first: 'info', build_proof: 'warning', follow_up: 'info', prep_interview: 'success', skip: 'neutral',
};
export const ACTION_ICON = {
  apply_now: 'bolt', referral_first: 'users', build_proof: 'spark', follow_up: 'refresh', prep_interview: 'star', skip: 'minus',
};

function dueText(iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const hours = (t - Date.now()) / 3_600_000;
  if (hours < 0) return 'due now';
  if (hours < 24) return `within ${Math.max(1, Math.round(hours))} h`;
  return `by ${fmtDate(iso)}`;
}

/** Small chip: colour by kind, the reason as a tooltip, the due date when there is one. */
export function NextActionBadge({ action }) {
  if (!action) return null;
  const due = dueText(action.due_at);
  return html`<span class=${`na-badge na-${action.kind}`} title=${action.reason}>
    <${Badge} tone=${ACTION_TONE[action.kind] || 'neutral'} title=${action.reason}>${action.label}${due ? html`<span class="na-due"> · ${due}</span>` : null}</${Badge}>
  </span>`;
}

function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return html`<${Button} size="sm" icon=${done ? 'check' : 'doc'} onClick=${async () => { setDone(await copyToClipboard(text)); setTimeout(() => setDone(false), 1800); }}>
    ${done ? 'Copied' : label}</${Button}>`;
}

function greet(message, name) {
  const first = (name || '').trim().split(/\s+/)[0];
  return first ? (message || '').replace(/^Hi( there)?,/, `Hi ${first},`) : message || '';
}

function WarmPaths({ job }) {
  const [state, setState] = useState({ loading: false, data: null, error: '' });
  const [busy, setBusy] = useState('');
  const load = async (draft = 'saved') => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      setState({ loading: false, data: await loopApi.warmPaths(job.id, draft), error: '' });
    } catch (err) {
      setState({ loading: false, data: null, error: err.message || String(err) });
    }
  };
  const ask = async (contact) => {
    setBusy(contact.id);
    try {
      await (contact.ask ? loopApi.updateAsk(contact.ask.id, { status: 'asked' })
        : loopApi.createAsk({ contact_id: contact.id, job_id: job.id, status: 'asked' }));
      await load();
    } catch (err) {
      setState((s) => ({ ...s, error: err.message || String(err) }));
    } finally { setBusy(''); }
  };
  if (!state.data && !state.loading) {
    return html`<div class="row gap wrap">
      <${Button} size="sm" icon="users" onClick=${() => load()}>Show who you know at ${job.company || 'this company'}</${Button}>
      ${state.error ? html`<span class="small tone-text-warning">${state.error}</span>` : null}
    </div>`;
  }
  if (state.loading) return html`<div class="row gap small muted"><${Spinner} size=${14} /> Looking through your contacts…</div>`;
  const { contacts = [], draft } = state.data;
  return html`<div class="na-paths stack">
    ${contacts.length ? html`<ul class="na-contacts">${contacts.map((c) => html`<li key=${c.id} class="row gap wrap">
        <span class="grow"><strong>${c.name}</strong><span class="muted small"> · ${RELATION_LABEL[c.relation] || c.relation}${c.position ? ` · ${c.position}` : ''}</span></span>
        ${c.ask ? html`<${Badge} tone="info">${ASK_LABEL[c.ask.status] || c.ask.status}</${Badge}>` : null}
        ${safeUrl(c.linkedin_url) ? html`<a class="btn btn-sm" href=${safeUrl(c.linkedin_url)} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${14} /> Profile</a>` : null}
        ${draft ? html`<${CopyButton} text=${greet(draft.message, c.name)} label="Copy message" />` : null}
        ${!c.ask || c.ask.status === 'to_ask' ? html`<${Button} size="sm" busy=${busy === c.id} onClick=${() => ask(c)}>Mark asked</${Button}>` : null}
      </li>`)}</ul>`
      : html`<p class="small muted">No contacts at ${job.company || 'this company'} yet. Add people you know, or import your LinkedIn connections on the <a href="#/referrals">Referrals</a> page.</p>`}
    ${draft ? html`<details class="na-draft">
      <summary class="small">Referral ask draft${draft.method === 'llm' ? ' (AI, fact-checked)' : ''}</summary>
      <p class="small muted">Connection note (≤ 300 characters)</p>
      <pre class="na-pre">${draft.note}</pre>
      <div class="row gap"><${CopyButton} text=${draft.note} label="Copy note" /></div>
      <p class="small muted">Message</p>
      <pre class="na-pre">${draft.message}</pre>
      ${draft.referral && draft.referral.blurb ? html`<p class="small muted">For the referrer's portal</p><pre class="na-pre">${draft.referral.blurb}</pre>
        <div class="row gap"><${CopyButton} text=${draft.referral.blurb} label="Copy blurb" /></div>` : null}
      <div class="row gap"><${Button} size="sm" icon="spark" onClick=${() => load('llm')}>Write a fresh draft</${Button}></div>
    </details>` : null}
    ${state.error ? html`<${Notice} tone="warning">${state.error}</${Notice}>` : null}
  </div>`;
}

function FollowUp({ job, onChanged }) {
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const write = async () => {
    setBusy('draft'); setMsg('');
    try { setDraft(await loopApi.followupDraft(job.id)); } catch (err) { setMsg(err.message || String(err)); } finally { setBusy(''); }
  };
  const sent = async () => {
    setBusy('sent'); setMsg('');
    try {
      const r = await loopApi.recordFollowup(job.id, { force: true });
      setMsg(`Follow-up recorded (${r.state.count} of ${r.state.max}).`);
      if (onChanged) onChanged(r.job);
    } catch (err) { setMsg(err.message || String(err)); } finally { setBusy(''); }
  };
  return html`<div class="stack na-followup">
    <div class="row gap wrap">
      <${Button} size="sm" icon="spark" busy=${busy === 'draft'} onClick=${write}>Draft the follow-up</${Button}>
      <${Button} size="sm" icon="check" busy=${busy === 'sent'} onClick=${sent}>Mark sent</${Button}>
    </div>
    ${draft ? html`<div>
      <p class="small muted">${draft.subject}${draft.method === 'llm' ? ' · AI, fact-checked' : ' · template'}</p>
      <pre class="na-pre">${draft.message}</pre>
      <div class="row gap"><${CopyButton} text=${draft.message} label="Copy" /></div>
    </div>` : null}
    ${msg ? html`<p class="small muted" role="status">${msg}</p>` : null}
  </div>`;
}

/** The next action with the button that does it. Props: job (summary or detail payload), onApply(job) for apply_now,
 *  onChanged(job) after a follow-up is recorded. */
export function NextActionPanel({ job, onApply, onChanged }) {
  const a = job && job.next_action;
  if (!a) return null;
  return html`<section class=${`na-panel na-${a.kind}`} aria-label="Next step">
    <div class="row gap">
      <span class="na-icon"><${Icon} name=${ACTION_ICON[a.kind] || 'info'} size=${16} /></span>
      <div class="grow">
        <span class="na-eyebrow">Your next step</span>
        <div class="na-title">${a.label}${a.due_at ? html`<span class="muted small"> · ${dueText(a.due_at)}</span>` : null}</div>
        <p class="small muted na-reason">${a.reason}</p>
      </div>
    </div>
    ${a.kind === 'apply_now' ? html`<div class="row gap wrap">
      ${onApply ? html`<${Button} variant="primary" size="sm" icon="bolt" onClick=${() => onApply(job)}>Apply now</${Button}>` : null}
      ${safeUrl(job.apply_url) ? html`<a class="btn btn-sm" href=${safeUrl(job.apply_url)} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${14} /> Open posting</a>` : null}
    </div>` : null}
    ${a.kind === 'referral_first' ? html`<${WarmPaths} job=${job} />` : null}
    ${a.kind === 'follow_up' ? html`<${FollowUp} job=${job} onChanged=${onChanged} />` : null}
    ${a.kind === 'build_proof' ? html`<div class="row gap wrap">
      ${(a.skills || []).map((s) => html`<span class="chip chip-bad" key=${s}>${s}</span>`)}
      <a class="btn btn-sm" href="#/coach"><${Icon} name="spark" size=${14} /> Plan a project</a>
    </div>` : null}
    ${a.kind === 'prep_interview' ? html`<div class="row gap wrap">
      <a class="btn btn-sm" href="#/coach"><${Icon} name="star" size=${14} /> Prepare</a>
    </div>` : null}
  </section>`;
}
