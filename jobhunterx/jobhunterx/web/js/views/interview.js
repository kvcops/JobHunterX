// Interview prep for one job: likely questions tied to the job's own skills and to your own resume claims,
// the company's interview format (only from researched data), a 5-day plan, and mock practice with AI feedback.
import { html, useEffect, useState } from '../lib/preact.js';
import { growthApi, jobIdFromHash } from '../lib/api_growth.js';
import { Button, Badge, PageHead, EmptyState, ErrorBox, Notice, Skeleton, Icon } from '../components/ui.js';

/** For the job detail page: opens interview prep for this job. */
export function InterviewPrepButton({ jobId }) {
  if (!jobId) return null;
  return html`<a class="btn btn-sm gr-prep-btn" href=${`#/interview/${encodeURIComponent(jobId)}`}>
    <span class="btn-label">Prepare for the interview</span></a>`;
}

const SCORE_TONE = { 1: 'danger', 2: 'danger', 3: 'warning', 4: 'info', 5: 'success' };

function FormatCard({ f }) {
  if (!f) return null;
  const known = f.source === 'watchlist';
  return html`<div class="card pad stack">
    <div class="row space wrap"><h2>How ${f.company || 'they'} interview</h2>
      <${Badge} tone=${known ? 'info' : 'neutral'}>${known ? `Researched${f.researched_on ? ` · ${f.researched_on}` : ''}` : 'Unknown'}</${Badge}></div>
    <div class="row gap wrap"><span class="fact">Algorithm-heavy (DSA) rounds: <strong>${f.dsa_heavy_interviews || 'unknown'}</strong></span></div>
    ${f.review_summary ? html`<p class="small">${f.review_summary}</p>` : null}
    <p class="muted small">${f.note}</p>
  </div>`;
}

function Practice({ jobId, question, onAttempt }) {
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fb, setFb] = useState(null);
  useEffect(() => { setAnswer(''); setFb(null); setErr(''); }, [question]);
  const submit = async (e) => {
    e.preventDefault();
    if (!answer.trim()) return;
    setBusy(true); setErr('');
    try { const { attempt } = await growthApi.interviewAnswer(jobId, question, answer); setFb(attempt); onAttempt(attempt); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return html`<form class="card pad stack gr-practice" onSubmit=${submit} id="gr-practice">
    <h2>Practice</h2>
    <p class="gr-question">${question || 'Pick a question above to practise it.'}</p>
    ${question ? html`<textarea class="input" rows="7" maxlength="6000" placeholder="Answer as you would say it in the interview…"
      value=${answer} onInput=${(e) => setAnswer(e.currentTarget.value)}></textarea>
      <div><${Button} variant="primary" type="submit" busy=${busy} disabled=${!answer.trim()}>Get feedback</${Button}></div>` : null}
    ${err ? html`<${ErrorBox} message=${err} />` : null}
    ${fb ? html`<div class="stack gr-feedback">
      <div class="row gap"><${Badge} tone=${SCORE_TONE[fb.score] || 'neutral'}>Score ${fb.score}/5</${Badge}><span class="muted small">${fb.topic}</span></div>
      <div><strong>What was good:</strong> ${fb.what_was_good}</div>
      <div><strong>What was missing:</strong> ${fb.what_missing}</div>
      ${(fb.model_answer_outline || []).length ? html`<div><strong>A strong answer covers:</strong><ul>${fb.model_answer_outline.map((x, i) => html`<li key=${i}>${x}</li>`)}</ul></div>` : null}
      ${fb.follow_up_question ? html`<div class="row gap wrap"><span><strong>Follow-up:</strong> ${fb.follow_up_question}</span></div>` : null}
    </div>` : null}
  </form>`;
}

function QList({ title, items, render, onPick }) {
  if (!items || !items.length) return null;
  return html`<div class="card pad stack"><h2>${title}</h2>
    <ol class="gr-qlist">${items.map((q, i) => html`<li key=${i}>
      <span class="gr-qnum" aria-hidden="true">${i + 1}</span>
      <div class="grow">${render(q)}</div>
      ${onPick ? html`<button type="button" class="link-btn small" onClick=${() => onPick(q.question)}>Practise</button>` : null}
    </li>`)}</ol></div>`;
}

export function InterviewView({ jobId: jobIdProp } = {}) {
  const jobId = jobIdProp || jobIdFromHash();
  const [hist, setHist] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('');

  const load = async () => {
    setErr('');
    try { setHist(await growthApi.interview(jobId)); } catch (x) { setErr(x.message); }
  };
  useEffect(() => { if (jobId) load(); }, [jobId]);

  const makePack = async (refresh) => {
    setBusy(true); setErr('');
    try { const { pack } = await growthApi.interviewPack(jobId, refresh); setHist({ ...hist, pack, pack_outdated: false }); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const pick = (q) => { setQuestion(q); const el = document.getElementById('gr-practice'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const addAttempt = () => load();

  if (!jobId) return html`<div class="view view-growth"><${EmptyState} icon="info" title="No job chosen"
    action=${html`<a class="btn btn-primary" href="#/discover">Pick a job <${Icon} name="arrow" size=${16} /></a>`}>Open a job and press “Prepare for the interview”.</${EmptyState}></div>`;
  const pack = hist && hist.pack;
  const job = (hist && hist.job) || {};
  return html`<div class="view view-growth">
    <${PageHead} title=${html`Interview <span class="serif">prep</span>`}
      sub=${job.title ? `${job.title} · ${job.company}` : 'Loading the job…'}
      actions=${pack ? html`<${Button} icon="refresh" busy=${busy} onClick=${() => makePack(true)}>
        ${busy ? 'Writing…' : 'Write a fresh pack'}</${Button}>` : null} />
    <div class="page-scroll"><div class="page-stack">
      ${err ? html`<${ErrorBox} message=${err} onRetry=${load} />` : null}
      ${!hist && !err ? html`<${Skeleton} card lines=${6} />` : null}
      ${hist ? html`<${FormatCard} f=${hist.company_format} />` : null}
      ${hist && !pack ? html`<${EmptyState} icon="doc" title="No prep pack yet"
        action=${html`<${Button} variant="primary" icon="spark" busy=${busy} onClick=${() => makePack(false)}>Build my prep pack</${Button}>`}>Likely questions from this job's skills, questions about your own resume, and a 5-day plan.</${EmptyState}>` : null}
      ${hist && hist.pack_outdated ? html`<${Notice} tone="warning">Your profile changed since this pack was written. Write a fresh pack to match it.</${Notice}>` : null}
      ${pack && (pack.notes || []).length ? html`<${Notice} tone="info">${pack.notes.join(' ')}</${Notice}>` : null}
      ${pack ? html`
        <${QList} title="Likely technical questions" items=${pack.technical_questions} onPick=${pick}
          render=${(q) => html`<div>${q.question}</div><div class="muted small">${q.skill}${q.difficulty ? ` · ${q.difficulty}` : ''}${q.why_likely ? ` · ${q.why_likely}` : ''}</div>`} />
        <${QList} title="Defend your resume" items=${pack.resume_questions} onPick=${pick}
          render=${(q) => html`<div>${q.question}</div><blockquote class="gr-claim small">${q.probes_where}: “${q.probes}”</blockquote>`} />
        <${QList} title="Behavioural" items=${pack.behavioural_questions} onPick=${pick}
          render=${(q) => html`<div>${q.question}</div>${q.what_they_look_for ? html`<div class="muted small">${q.what_they_look_for}</div>` : null}`} />
        <div class="gr-grid">
          <div class="card pad stack"><h2>Ask them</h2><ul class="gr-ask">${(pack.questions_to_ask || []).map((q, i) => html`<li key=${i}>${q}</li>`)}</ul></div>
          <div class="card pad stack"><h2>5-day plan</h2><ol class="gr-days-list">${(pack.prep_plan || []).map((d) => html`<li key=${d.day}>
            <span class="gr-day-n">Day ${d.day}</span><div><strong>${d.focus}</strong><ul>${(d.tasks || []).map((t, i) => html`<li key=${i}>${t}</li>`)}</ul></div></li>`)}</ol></div>
        </div>
        <${Practice} jobId=${jobId} question=${question} onAttempt=${addAttempt} />` : null}
      ${hist && (hist.attempts || []).length ? html`<div class="gr-grid">
        <div class="card pad stack"><h2>Weakest topics</h2>
          <table class="gr-table"><thead><tr><th>Topic</th><th class="num">Avg</th><th class="num">Tries</th></tr></thead>
          <tbody>${hist.weakest_topics.map((t) => html`<tr key=${t.topic}><td>${t.topic}</td><td class="num mono">${t.avg_score}</td><td class="num mono">${t.attempts}</td></tr>`)}</tbody></table></div>
        <div class="card pad stack"><h2>History</h2>
          <ul class="gr-history">${hist.attempts.slice(0, 20).map((a) => html`<li key=${a.id}>
            <${Badge} tone=${SCORE_TONE[a.score] || 'neutral'}>${a.score}/5</${Badge}> <span>${a.question}</span>
            <button type="button" class="link-btn small" onClick=${() => pick(a.question)}>Retry</button></li>`)}</ul></div>
      </div>` : null}
    </div></div>
  </div>`;
}
