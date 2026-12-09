// Proof-of-work coach: which skills block your own target jobs, and ONE two-week project that proves them.
// Counts come from your stored, scored jobs (deterministic); only the project spec is written by the AI.
import { html, useEffect, useState } from '../lib/preact.js';
import { growthApi, readProgress, saveProgress } from '../lib/api_growth.js';
import { Button, Badge, PageHead, EmptyState, ErrorBox, Notice, Skeleton, Icon } from '../components/ui.js';

const EVIDENCE_TONE = { missing: 'danger', related: 'warning', listed: 'warning', project: 'info', work: 'success' };

function UnlockBar({ value, max }) {
  const w = max ? Math.round((100 * value) / max) : 0;
  return html`<div class="gr-bar" role="img" aria-label=${`${value} jobs unlocked`}>
    <span class="gr-bar-fill" style=${{ width: `${w}%` }}></span><span class="gr-bar-num mono">${value}</span></div>`;
}

function SkillsTable({ a }) {
  const rows = a.blocking_skills || [];
  const max = Math.max(1, ...rows.map((r) => r.jobs_unlocked));
  return html`<div class="card pad stack">
    <div class="row space wrap">
      <h2>What blocks your target jobs</h2>
      <span class="muted small">From your last ${a.jobs_analysed} good / stretch / strong jobs · ${a.jobs_blocked} miss at least one required skill · ${a.jobs_clear} miss none</span>
    </div>
    ${a.best_pair ? html`<${Notice} tone="info">Proving <strong>${a.best_pair.skills.join(' + ')}</strong> together would clear every missing required skill in <strong>${a.best_pair.jobs_unlocked}</strong> of these jobs.</${Notice}>` : null}
    <div class="gr-table-wrap"><table class="gr-table gr-stack">
      <thead><tr><th>Skill</th><th>Your evidence</th><th class="num" title="Jobs that list it as required">Jobs asking</th>
        <th class="num" title="Jobs where it is a missing required skill">Missing in</th>
        <th title="Jobs with no missing required skill left if you prove only this one">Jobs unlocked</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr key=${r.key}>
        <td class="gr-cell-head"><strong>${r.skill}</strong>${r.jobs_mandatory ? html` <span class="muted small">(mandatory in ${r.jobs_mandatory})</span>` : null}
          ${r.related_via ? html`<div class="muted small">related: ${r.related_via}</div>` : null}</td>
        <td data-label="Evidence"><${Badge} tone=${EVIDENCE_TONE[r.evidence] || 'neutral'}>${r.evidence_label}</${Badge}></td>
        <td class="num mono" data-label="Jobs asking">${r.jobs_requiring}</td><td class="num mono" data-label="Missing in">${r.jobs_missing}</td>
        <td data-label="Unlocked"><${UnlockBar} value=${r.jobs_unlocked} max=${max} /></td></tr>`)}</tbody>
    </table></div>
    <p class="muted small">"Only listed" skills are on your resume without a job or project behind them — recruiters can't see proof.</p>
  </div>`;
}

function Milestones({ plan, planId }) {
  const [done, setDone] = useState(() => readProgress(planId));
  const toggle = (k) => { const next = { ...done, [k]: !done[k] }; setDone(next); saveProgress(planId, next); };
  const total = (plan.scope || []).reduce((n, m) => n + Math.max(1, (m.tasks || []).length), 0);
  const ticked = Object.values(done).filter(Boolean).length;
  return html`<div class="stack gr-milestones">
    <div class="row space"><h3>Two-week plan</h3><span class="muted small">${ticked}/${total} done · saved in this browser</span></div>
    ${(plan.scope || []).map((m, i) => html`<div class="gr-milestone" key=${i}>
      <div class="gr-days mono">Day ${m.days}</div>
      <div class="grow"><div class="gr-goal">${m.goal}</div>
        <ul class="gr-checks">${((m.tasks && m.tasks.length) ? m.tasks : [m.goal]).map((t, j) => {
          const k = `${i}:${j}`;
          return html`<li key=${k}><label><input type="checkbox" checked=${!!done[k]} onChange=${() => toggle(k)} /> <span class=${done[k] ? 'gr-done' : ''}>${t}</span></label></li>`;
        })}</ul></div></div>`)}
  </div>`;
}

function CompleteForm({ rec, onDone }) {
  const [f, setF] = useState({ repo_url: '', demo_url: '', metrics_text: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.currentTarget.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { onDone((await growthApi.completePlan(rec.id, f)).plan); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return html`<form class="stack gr-form" onSubmit=${submit}>
    <h3>Done? Add it to your profile</h3>
    <p class="muted small">It becomes a project in your profile, so tailored resumes can cite it. Only what you type here is added — fill the bullet's placeholders with numbers you actually measured.</p>
    <label class="field"><span class="field-label">Public repository link *</span>
      <input class="input" type="url" required placeholder="https://github.com/you/project" value=${f.repo_url} onInput=${set('repo_url')} /></label>
    <label class="field"><span class="field-label">Live demo link</span>
      <input class="input" type="url" placeholder="https://…" value=${f.demo_url} onInput=${set('demo_url')} /></label>
    <label class="field"><span class="field-label">One line: what it does (optional)</span>
      <input class="input" maxlength="600" value=${f.description} onInput=${set('description')} /></label>
    <label class="field"><span class="field-label">Results you measured</span>
      <textarea class="input" maxlength="1000" placeholder="e.g. p95 latency, users, accuracy — your real numbers" value=${f.metrics_text} onInput=${set('metrics_text')}></textarea></label>
    ${err ? html`<${ErrorBox} message=${err} />` : null}
    <div><${Button} variant="primary" type="submit" busy=${busy}>Add project to my profile</${Button}></div>
  </form>`;
}

function PlanView({ rec, onChange }) {
  const p = rec.plan || {};
  const d = p.deliverables || {};
  const done = rec.status === 'completed';
  return html`<article class="card pad stack gr-plan">
    <div class="row space wrap">
      <h2>${p.title}</h2>
      <${Badge} tone=${done ? 'success' : 'info'}>${done ? 'Completed' : 'In progress'}</${Badge}>
    </div>
    <p>${p.why}</p>
    <div class="row gap wrap">${(rec.evidence || []).map((e) => html`<span class="fact" key=${e.skill}>
      <strong>${e.skill}</strong> · ${e.jobs_requiring} jobs ask · unlocks ${e.jobs_unlocked}</span>`)}</div>
    ${(rec.notes || []).length ? html`<${Notice} tone="warning">${rec.notes.length === 1 ? rec.notes[0] : html`<ul class="gr-notes">${rec.notes.map((n) => html`<li key=${n}>${n}</li>`)}</ul>`}</${Notice}>` : null}
    <${Milestones} plan=${p} planId=${rec.id} />
    <div class="gr-grid">
      <div><h3>Deliverables</h3><ul>
        ${(d.repo_readme || []).length ? html`<li>README sections: ${d.repo_readme.join(', ')}</li>` : null}
        ${d.deployed_demo ? html`<li>Live demo: ${d.deployed_demo}</li>` : null}
        ${(d.metrics_to_report || []).length ? html`<li>Measure and report: ${d.metrics_to_report.join(', ')}</li>` : null}
      </ul></div>
      <div><h3>Resume bullet (template)</h3>
        <p class="gr-bullet mono">${p.resume_bullet_template}</p>
        <p class="muted small">Replace every &lt;placeholder&gt; with a number you measured. Never guess one.</p></div>
    </div>
    ${(p.stretch_goals || []).length ? html`<div><h3>Stretch goals</h3><ul>${p.stretch_goals.map((s) => html`<li key=${s}>${s}</li>`)}</ul></div>` : null}
    ${(p.good_first_issue_search_queries || []).length ? html`<div><h3>Or contribute: GitHub issue searches</h3>
      <ul class="gr-queries">${p.good_first_issue_search_queries.map((q) => html`<li key=${q}>
        <a href=${`https://github.com/search?type=issues&q=${encodeURIComponent(q)}`} target="_blank" rel="noopener noreferrer"><code>${q}</code></a></li>`)}</ul></div>` : null}
    ${done ? html`<${Notice} tone="success">Added to your profile as “${(rec.project || {}).title}”.</${Notice}>` : html`<${CompleteForm} rec=${rec} onDone=${onChange} />`}
  </article>`;
}

export function CoachView() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [genErr, setGenErr] = useState('');
  const [openId, setOpenId] = useState(null);

  const load = async () => {
    setErr('');
    try { const d = await growthApi.coach(); setData(d); if (!openId && d.plans && d.plans[0]) setOpenId(d.plans[0].id); } catch (x) { setErr(x.message); }
  };
  useEffect(() => { load(); }, []);

  const generate = async () => {
    setBusy(true); setGenErr('');
    try { const { plan } = await growthApi.createPlan([]); setOpenId(plan.id); await load(); } catch (x) { setGenErr(x.message); } finally { setBusy(false); }
  };
  const replace = (rec) => setData({ ...data, plans: data.plans.map((p) => (p.id === rec.id ? rec : p)) });

  const a = data && data.analysis;
  const plans = (data && data.plans) || [];
  const open = plans.find((p) => p.id === openId);
  return html`<div class="view view-growth">
    <${PageHead} title=${html`Proof of <span class="serif">work</span>`}
      sub="Recruiters reply to links, not lists. See which missing skills block the most of your own target jobs, then build one project that proves them."
      actions=${a && a.blocking_skills && a.blocking_skills.length ? html`<${Button} variant="primary" icon="plus" busy=${busy} onClick=${generate}>${busy ? 'Writing plan…' : 'Plan a project'}</${Button}>` : null} />
    <div class="page-scroll"><div class="page-stack">
      ${err ? html`<${ErrorBox} message=${err} onRetry=${load} />` : null}
      ${genErr ? html`<${ErrorBox} message=${genErr} />` : null}
      ${!data && !err ? html`<${Skeleton} card lines=${6} />` : null}
      ${a && !a.jobs_analysed ? html`<${EmptyState} icon="search" title="No scored target jobs yet"
        action=${html`<a class="btn btn-primary" href="#/discover">Run a search <${Icon} name="arrow" size=${16} /></a>`}>Run a search first. The coach reads the jobs rated strong, good or stretch for you.</${EmptyState}>` : null}
      ${a && a.jobs_analysed && !(a.blocking_skills || []).length ? html`<${EmptyState} icon="check" title="No skill gaps"
        action=${html`<a class="btn" href="#/today">Back to Today</a>`}>Your profile shows every required skill your target jobs ask for. Spend the time applying and asking for referrals.</${EmptyState}>` : null}
      ${a && (a.blocking_skills || []).length ? html`<${SkillsTable} a=${a} />` : null}
      ${plans.length > 1 ? html`<div class="row gap wrap">${plans.map((p) => html`<button type="button" key=${p.id}
        class=${`btn btn-sm ${p.id === openId ? 'btn-primary' : 'btn-secondary'}`} onClick=${() => setOpenId(p.id)}>${(p.plan || {}).title}</button>`)}</div>` : null}
      ${open ? html`<${PlanView} key=${open.id} rec=${open} onChange=${replace} />` : null}
    </div></div>
  </div>`;
}
