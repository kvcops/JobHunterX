// Market insights from your own stored jobs and the researched watchlist. Nothing estimated: every number shows
// how many postings it comes from, and groups that are too small are hidden instead of shown.
import { html, useEffect, useState } from '../lib/preact.js';
import { growthApi, lpa, pct } from '../lib/api_growth.js';
import { Badge, PageHead, EmptyState, ErrorBox, Notice, Skeleton, Icon } from '../components/ui.js';

function NotEnough({ minN, what }) {
  return html`<p class="muted small gr-nodata">Not enough data${what ? ` for ${what}` : ''} yet (needs at least ${minN} postings that state it).</p>`;
}

function Bands({ title, data, minN, label }) {
  const groups = (data && data.groups) || [];
  return html`<div class="card pad stack">
    <div class="row space wrap"><h2>${title}</h2>
      ${data && data.hidden_groups ? html`<span class="muted small">${data.hidden_groups} smaller group(s) hidden (n &lt; ${minN})</span>` : null}</div>
    ${groups.length ? html`<div class="gr-table-wrap"><table class="gr-table">
      <thead><tr><th>${label}</th><th class="num">n</th><th class="num">p25</th><th class="num">Median</th><th class="num">p75</th></tr></thead>
      <tbody>${groups.map((g) => html`<tr key=${g.group}><td>${g.group}</td><td class="num mono">${g.n}</td>
        <td class="num mono">${lpa(g.p25)}</td><td class="num mono"><strong>${lpa(g.p50)}</strong></td><td class="num mono">${lpa(g.p75)}</td></tr>`)}</tbody>
    </table></div>` : html`<${NotEnough} minN=${minN} />`}
  </div>`;
}

function Ctc({ c, minN }) {
  if (!c) return null;
  const line = (label, pos, value) => (value == null ? html`<li>${label}: <span class="muted">not set in your profile</span></li>`
    : html`<li>${label}: <strong>${lpa(value)}</strong>${pos ? html` — higher than <strong>${pos.percentile}%</strong> of postings
      (${pos.vs_median >= 0 ? '+' : ''}${Math.round(pos.vs_median * 10) / 10} LPA vs median)` : null}</li>`);
  return html`<div class="card pad stack">
    <h2>Your CTC vs the market</h2>
    ${c.status === 'ok' ? html`<p class="muted small">Compared with ${c.market.n} ${c.scope} (median ${lpa(c.market.p50)}, middle half ${lpa(c.market.p25)}–${lpa(c.market.p75)}).</p>` : html`<${NotEnough} minN=${minN} what="postings like your titles" />`}
    <ul class="gr-ctc">${line('Current CTC', c.current, c.current_lpa)}${line('Expected CTC', c.expected, c.expected_lpa)}</ul>
  </div>`;
}

export function MarketView() {
  const [m, setM] = useState(null);
  const [err, setErr] = useState('');
  const load = async () => { setErr(''); try { setM(await growthApi.market()); } catch (x) { setErr(x.message); } };
  useEffect(() => { load(); }, []);
  const minN = (m && m.min_n) || 3;
  const ps = m && m.pay_skills;
  const ts = m && m.top_skills;
  const np = m && m.notice_period;
  return html`<div class="view view-growth">
    <${PageHead} title=${html`Market <span class="serif">insights</span>`}
      sub="What pays, which skills are asked for and who is hiring at your level — counted from the jobs your searches found. Sample sizes are shown everywhere." />
    <div class="page-scroll"><div class="page-stack">
      ${err ? html`<${ErrorBox} message=${err} onRetry=${load} />` : null}
      ${!m && !err ? html`<${Skeleton} card lines=${6} />` : null}
      ${m && m.status === 'no_jobs' ? html`<${EmptyState} icon="search" title="No jobs stored yet"
        action=${html`<a class="btn btn-primary" href="#/discover">Run a search <${Icon} name="arrow" size=${16} /></a>`}>Run a few searches; these numbers come only from postings the app has read.</${EmptyState}>` : null}
      ${m && m.status !== 'no_jobs' ? html`
        <${Notice} tone="info">${m.jobs_total} stored postings · ${m.jobs_with_salary} state a salary in rupees. Salaries are the middle of each stated range, in lakhs per year (LPA). Your titles: ${(m.your_title_families || []).join(', ') || 'not set'}.</${Notice}>
        <div class="gr-grid">
          <${Bands} title="Salary by title" data=${m.salary_by_title} minN=${minN} label="Title family" />
          <${Bands} title="Salary by experience asked" data=${m.salary_by_experience} minN=${minN} label="Experience" />
        </div>
        <${Ctc} c=${m.ctc} minN=${minN} />
        <div class="gr-grid">
          <div class="card pad stack"><div class="row space wrap"><h2>Skills asked in jobs like yours</h2><span class="muted small">n = ${ts.n} postings</span></div>
            ${ts.status === 'ok' ? html`<table class="gr-table"><thead><tr><th>Skill</th><th class="num">Jobs</th><th class="num">Share</th></tr></thead>
              <tbody>${ts.skills.map((s) => html`<tr key=${s.skill}><td>${s.skill}</td><td class="num mono">${s.jobs}</td><td class="num mono">${pct(s.share)}</td></tr>`)}</tbody></table>`
              : html`<${NotEnough} minN=${minN} what="your titles" />`}</div>
          <div class="card pad stack"><div class="row space wrap"><h2>Skills and pay</h2><span class="muted small">${ps.scope} · n = ${ps.n}</span></div>
            ${ps.status === 'ok' ? html`<table class="gr-table"><thead><tr><th>Skill</th><th class="num">Median with</th><th class="num">Median without</th><th class="num">Diff</th></tr></thead>
              <tbody>${ps.skills.map((s) => html`<tr key=${s.skill}><td>${s.skill}</td>
                <td class="num mono">${lpa(s.median_with)} <span class="muted">(${s.n_with})</span></td>
                <td class="num mono">${lpa(s.median_without)} <span class="muted">(${s.n_without})</span></td>
                <td class=${`num mono ${s.difference >= 0 ? 'tone-text-success' : 'tone-text-danger'}`}>${s.difference >= 0 ? '+' : ''}${Math.round(s.difference * 10) / 10}</td></tr>`)}</tbody></table>
              <p class="muted small">A correlation in these postings, not proof that the skill causes higher pay.</p>`
              : html`<${NotEnough} minN=${minN} what="a with / without comparison (both sides)" />`}</div>
        </div>
        <div class="gr-grid">
          ${[30, 90].map((d) => { const rows = m.hiring_companies[`last_${d}_days`] || []; return html`<div class="card pad stack" key=${d}>
            <h2>Hiring at your level · last ${d} days</h2>
            ${rows.length ? html`<table class="gr-table"><thead><tr><th>Company</th><th class="num">Postings</th></tr></thead>
              <tbody>${rows.map((r) => html`<tr key=${r.company}><td>${r.company}</td><td class="num mono">${r.postings}</td></tr>`)}</tbody></table>`
              : html`<p class="muted small">No stored postings at your level in this window.</p>`}</div>`; })}
        </div>
        <div class="card pad stack"><div class="row space wrap"><h2>Notice period asked</h2><span class="muted small">n = ${np.n} · ${np.stated} state it</span></div>
          <p>Immediate joiners (≤15 days) are asked for in <strong>${pct(np.immediate_share)}</strong> of all postings${np.immediate_share_of_stated != null ? html` and <strong>${pct(np.immediate_share_of_stated)}</strong> of those that state a notice period` : null}.</p>
          <div class="row gap wrap">${np.buckets.map((b) => html`<span class="fact" key=${b.bucket}>${b.bucket}: <strong>${b.jobs}</strong></span>`)}</div></div>
        ${(m.watchlist_early_career || []).length ? html`<div class="card pad stack"><h2>Researched employers that hire early-career</h2>
          <p class="muted small">From the hand-researched watchlist (pay signals are research notes, not computed).</p>
          <div class="gr-table-wrap"><table class="gr-table gr-table-wide gr-stack"><thead><tr><th>Company</th><th>Titles seen</th><th>Pay signal</th><th>DSA rounds</th></tr></thead>
          <tbody>${m.watchlist_early_career.map((c) => html`<tr key=${c.company}><td class="gr-cell-head">${c.company} ${c.hires_early_career === 'yes' ? html`<${Badge} tone="success">hires 1–3 yr</${Badge}>` : null}</td>
            <td class="small" data-label="Titles">${(c.role_titles_seen || []).join(', ')}</td><td class="small" data-label="Pay signal">${c.pay_signal}</td><td class="small" data-label="DSA rounds">${c.dsa_heavy_interviews}</td></tr>`)}</tbody></table></div></div>` : null}
      ` : null}
    </div></div>
  </div>`;
}
