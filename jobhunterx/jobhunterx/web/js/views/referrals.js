// Referrals — the people who can put your resume in front of a human (services/referrals.py): contacts (added by hand
// or imported from LinkedIn's Connections.csv that you download yourself), and the asks you made, by status.
import { html, useEffect, useRef, useState, useCallback } from '../lib/preact.js';
import { Button, Badge, EmptyState, ErrorBox, Notice, PageHead, Skeleton, Icon } from '../components/ui.js';
import { loopApi, ASK_STATUSES, ASK_LABEL, RELATIONS, RELATION_LABEL } from '../lib/api_loop.js';
import { relTime, safeUrl } from '../lib/format.js';
import { toast, errorText } from '../actions.js';

const ASK_TONE = { to_ask: 'neutral', asked: 'info', agreed: 'success', referred: 'success', declined: 'danger', no_reply: 'warning' };
const EMPTY = { name: '', company: '', relation: 'alumni', linkedin_url: '', position: '', notes: '' };

function ContactForm({ onSaved }) {
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.currentTarget.value });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await loopApi.createContact(f); setF(EMPTY); onSaved(); } catch (x) { setErr(x.message || String(x)); } finally { setBusy(false); }
  };
  return html`<form class="ref-form" onSubmit=${save} aria-label="Add a contact">
    <input class="input input-sm" required placeholder="Name" value=${f.name} onInput=${set('name')} aria-label="Name" />
    <input class="input input-sm" placeholder="Company" value=${f.company} onInput=${set('company')} aria-label="Company" />
    <select class="input input-sm" value=${f.relation} onChange=${set('relation')} aria-label="How you know them">
      ${RELATIONS.map((r) => html`<option value=${r} key=${r}>${RELATION_LABEL[r]}</option>`)}
    </select>
    <input class="input input-sm" placeholder="Role (optional)" value=${f.position} onInput=${set('position')} aria-label="Role" />
    <input class="input input-sm" type="url" placeholder="LinkedIn URL (optional)" value=${f.linkedin_url} onInput=${set('linkedin_url')} aria-label="LinkedIn URL" />
    <${Button} type="submit" variant="primary" size="sm" icon="plus" busy=${busy}>Add contact</${Button}>
    ${err ? html`<span class="small tone-text-warning ref-form-err" role="alert">${err}</span>` : null}
  </form>`;
}

function ImportCsv({ onDone }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const pick = async (e) => {
    const file = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!file) return;
    setBusy(true); setMsg('');
    try {
      const r = await loopApi.importConnections(file);
      setMsg(`Imported ${r.added} new, updated ${r.updated}, ${r.skipped} unchanged (of ${r.rows}).`);
      onDone();
    } catch (x) { setMsg(x.message || String(x)); } finally { setBusy(false); }
  };
  return html`<div class="ref-import">
    <input ref=${ref} type="file" accept=".csv,text/csv" hidden onChange=${pick} />
    <${Button} size="sm" icon="upload" busy=${busy} onClick=${() => ref.current && ref.current.click()}>Import LinkedIn connections</${Button}>
    <span class="small muted">LinkedIn → Settings → Data privacy → Get a copy of your data → Connections. Upload the Connections.csv you get. Newer files may leave out company, role and email: names are still imported, and Today asks for the company when you pick someone.</span>
    ${msg ? html`<span class="small" role="status">${msg}</span>` : null}
  </div>`;
}

function ContactRow({ c, onChanged }) {
  const [edit, setEdit] = useState(false);
  const [notes, setNotes] = useState(c.notes || '');
  const [relation, setRelation] = useState(c.relation);
  const [busy, setBusy] = useState(false);
  const run = async (call) => { setBusy(true); try { await call(); setEdit(false); onChanged(); } catch (x) { toast(errorText(x), 'danger'); } finally { setBusy(false); } };
  const save = () => run(() => loopApi.updateContact(c.id, { notes, relation }));
  const remove = () => run(() => loopApi.deleteContact(c.id));
  return html`<tr>
    <td data-label="Name"><strong>${c.name}</strong>${c.position ? html`<div class="small muted">${c.position}</div>` : null}</td>
    <td data-label="Company">${c.company || html`<span class="muted">—</span>`}</td>
    <td data-label="Relation">${edit ? html`<select class="input input-sm" value=${relation} onChange=${(e) => setRelation(e.currentTarget.value)} aria-label="Relation">
        ${RELATIONS.map((r) => html`<option value=${r} key=${r}>${RELATION_LABEL[r]}</option>`)}</select>`
      : RELATION_LABEL[c.relation] || c.relation}</td>
    <td class="ref-notes" data-label="Notes">${edit ? html`<input class="input input-sm" value=${notes} onInput=${(e) => setNotes(e.currentTarget.value)} aria-label="Notes" />`
      : html`<span class="small muted">${c.notes}</span>`}</td>
    <td class="ref-actions"><div class="row gap ref-actions-in">
      ${safeUrl(c.linkedin_url) ? html`<a class="btn btn-sm" href=${safeUrl(c.linkedin_url)} target="_blank" rel="noopener noreferrer" aria-label=${`${c.name} on LinkedIn`}><${Icon} name="external" size=${14} /></a>` : null}
      ${edit ? html`<${Button} size="sm" icon="check" busy=${busy} onClick=${save}>Save</${Button}>` : html`<${Button} size="sm" onClick=${() => setEdit(true)}>Edit</${Button}>`}
      <${Button} size="sm" icon="trash" aria-label=${`Delete ${c.name}`} disabled=${busy} onClick=${remove} />
    </div></td>
  </tr>`;
}

function AskCard({ a, onChanged }) {
  const [busy, setBusy] = useState(false);
  const act = async (body) => {
    setBusy(true);
    try { await loopApi.updateAsk(a.id, body); onChanged(); } catch (x) { toast(errorText(x), 'danger'); } finally { setBusy(false); }
  };
  const next = { to_ask: 'asked', asked: 'agreed', agreed: 'referred' }[a.status];
  return html`<article class="ref-ask">
    <div class="small"><strong>${a.contact_name}</strong><span class="muted"> · ${RELATION_LABEL[a.contact_relation] || ''}</span></div>
    <div class="small"><a href=${`#/discover/job/${encodeURIComponent(a.job_id)}`}>${a.job_title}</a><span class="muted"> · ${a.job_company}</span></div>
    <div class="small muted">${a.asked_at ? `asked ${relTime(a.asked_at)}` : 'not asked yet'}${a.follow_ups ? ` · ${a.follow_ups}/2 nudges` : ''}</div>
    <div class="row gap wrap">
      ${next ? html`<${Button} size="sm" busy=${busy} onClick=${() => act({ status: next })}>${ASK_LABEL[next]}</${Button}>` : null}
      ${a.can_follow_up ? html`<${Button} size="sm" busy=${busy} onClick=${() => act({ follow_up: true })}>Nudged</${Button}>` : null}
      ${['to_ask', 'asked', 'agreed'].includes(a.status) ? html`<${Button} size="sm" onClick=${() => act({ status: a.status === 'to_ask' ? 'declined' : 'no_reply' })}>
        ${a.status === 'to_ask' ? 'Drop' : 'No reply'}</${Button}>` : null}
    </div>
  </article>`;
}

export function ReferralsView() {
  const [q, setQ] = useState('');
  const [contacts, setContacts] = useState(null);
  const [total, setTotal] = useState(0);
  const [asks, setAsks] = useState(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;                     // a slow answer for an older search text is dropped
    setError('');
    try {
      const [c, a] = await Promise.all([loopApi.contacts({ q, limit: 500 }), loopApi.asks()]);
      if (mine !== seq.current) return;
      setContacts(c.contacts); setTotal(c.total); setAsks(a.asks);
    } catch (x) { if (mine === seq.current) setError(x.message || String(x)); }
  }, [q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load]);

  return html`<div class="view view-referrals">
    <${PageHead} title="Referrals" sub="People who know your work are the best first message. Keep them here, and ask them about the jobs that fit." />
    <div class="page-scroll"><div class="page-stack">
    ${error ? html`<${ErrorBox} message=${error} onRetry=${load} />` : null}
    <section class="card pad stack" aria-labelledby="ref-asks-h">
      <h2 class="card-title" id="ref-asks-h">Asks</h2>
      ${asks === null ? html`<${Skeleton} lines=${2} />` : asks.length ? html`<div class="ref-board">
        ${ASK_STATUSES.map((s) => {
          const col = asks.filter((a) => a.status === s);
          return html`<div class="ref-col" key=${s}>
            <div class="row gap"><${Badge} tone=${ASK_TONE[s]}>${ASK_LABEL[s]}</${Badge}><span class="small muted">${col.length}</span></div>
            ${col.map((a) => html`<${AskCard} key=${a.id} a=${a} onChanged=${load} />`)}
          </div>`;
        })}
      </div>` : html`<${Notice}>No asks yet. Today asks who you know at companies with a job that fits you.</${Notice}>`}
    </section>
    <section class="card pad stack" aria-labelledby="ref-contacts-h">
      <div class="row space wrap"><h2 class="card-title" id="ref-contacts-h">Contacts <span class="count-pill">${total}</span></h2>
        <input class="input input-sm ref-search" type="search" placeholder="Search name, company, role" value=${q}
          onInput=${(e) => setQ(e.currentTarget.value)} aria-label="Search contacts" /></div>
      <${ImportCsv} onDone=${load} />
      <${ContactForm} onSaved=${load} />
      ${contacts === null ? html`<${Skeleton} lines=${3} />` : contacts.length ? html`<div class="ref-table-wrap"><table class="ref-table">
        <thead><tr><th>Name</th><th>Company</th><th>Relation</th><th>Notes</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${contacts.map((c) => html`<${ContactRow} key=${c.id} c=${c} onChanged=${load} />`)}</tbody>
      </table></div>` : html`<${EmptyState} icon="users" title=${q ? 'No contacts match' : 'No contacts yet'}>
        Add alumni, ex-colleagues and friends who work at companies you want — or import your LinkedIn connections.</${EmptyState}>`}
      <p class="small muted">Stored only in this app, for this profile. Delete a contact any time.</p>
    </section>
    </div></div>
  </div>`;
}
