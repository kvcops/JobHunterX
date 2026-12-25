// Settings sections: AI keys and models, search sources, tuning, the agent.
import { html, useState, useEffect } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { saveSettings, setModel, setPipelineMode, refreshModels, setProviders } from '../../actions.js';
import { Button, Badge, Skeleton, ErrorBox, Icon, Field, Seg, Select, Notice } from '../../components/ui.js';
import { api } from '../../lib/api.js';
import { fmtNum } from '../../lib/format.js';

// ---------------------------------------------------------------------------- settings
const LLM_META = {
  google: { name: 'Google AI Studio', field: 'google_api_key', hint: 'Gemini 3.5 Flash Lite — fast, the first choice for every task · the same key also runs Gemini Decision 2 for fast shortlisting, on its own free limits', url: 'aistudio.google.com' },
  kilo: { name: 'Kilo Gateway', field: 'kilo_api_key', hint: 'Free models with no key. The list comes live from Kilo, so new models appear here by themselves. All of them share one free hourly allowance', url: 'kilo.ai (key optional)',
    free: true, note: 'Free models may use your prompts (resume text, job posts) to train. Turn off if that matters to you.' },
  llm7: { name: 'LLM7', field: null, hint: 'Free models with no key — DeepSeek V4 Pro, MiniMax M3, GLM 5.3 Flash · one call at a time, small daily allowance, used as a backup after Kilo', url: 'llm7.io (no key)',
    free: true, note: 'Its privacy terms are not published, so treat prompts as public. When its daily allowance is used up, the next model answers instead.' },
  nvidia: { name: 'NVIDIA NIM', field: 'nvidia_api_key', hint: 'Recommended · the fastest free option tested (Mistral Large 4 ~187 tokens/s, Nemotron 3.5 Super VL ~85) · also Nemotron 3.5 Lightning / Bolt, Nemotron 3 Ultra, MiniMax M3.1 Flash, GPT-OSS 20B · free key, 40 requests/min for the whole account (paced at 36) · thinking off or low · leads every task and the browser agent when a key is set; busy models hand over automatically', url: 'build.nvidia.com' },
  groq: { name: 'Groq', field: 'groq_api_key', hint: 'GPT-OSS, Kimi K2, Qwen3 — very fast', url: 'console.groq.com' },
  mistral: { name: 'Mistral', field: 'mistral_api_key', hint: 'Mistral Medium / Small / Large (latest)', url: 'console.mistral.ai' },
};
const SEARCH_META = {
  tinyfish: { name: 'TinyFish', field: 'tinyfish_api_key', hint: 'Search API — free utility credits' },
  tavily: { name: 'Tavily', field: 'tavily_api_key', hint: 'Monthly free credits; good snippets' },
  exa: { name: 'Exa', field: 'exa_api_key', hint: 'Neural search; free monthly credits' },
  brave: { name: 'Brave Search', field: 'brave_api_key', hint: 'Independent index; free monthly queries' },
  deep: { name: 'Deep Search', field: null, hint: 'No key — asks 6 free engines at once, opens careers pages for real postings, AI ranks the results' },
  ddgs: { name: 'DuckDuckGo', field: null, hint: 'No key needed — always-available fallback' },
};
const STRATEGIES = [
  ['smart', 'Smart', 'Free Deep Search and one keyed provider answer every query together; results are merged and ranked by AI. Best results.'],
  ['fallback', 'Fallback', 'Ask providers in order; the first with results answers. Fewest calls.'],
  ['spread', 'Spread', 'Rotate queries across providers so free quotas are shared.'],
  ['combine', 'Combine', 'Two providers answer every query and results merge. Widest coverage, uses more quota.'],
];
const fmtLimit = (l) => [l.rpm && `${l.rpm} RPM`, l.rph && `${l.rph}/hour`, l.rpd && `${fmtNum(l.rpd)}/day`, l.tpm && `${fmtNum(l.tpm)} TPM`, l.tpd && `${fmtNum(l.tpd)} TPD`].filter(Boolean).join(' · ') || 'account limits';

function KeyField({ field, configured, masked, source, label }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (v) => { setBusy(true); const ok = await saveSettings({ [field]: v }); setBusy(false); if (ok) { setEditing(false); setVal(''); } };
  if (!editing) {
    return html`<div class="key-row">
      <span class=${`key-pill ${configured ? 'on' : ''}`}><${Icon} name="key" size=${13} />${configured ? masked : 'No key'}</span>
      ${configured && source ? html`<span class="muted small">from ${source}</span>` : null}
      <${Button} size="sm" onClick=${() => setEditing(true)}>${configured ? 'Replace' : 'Add key'}</${Button}>
      ${configured ? html`<button type="button" class="link-btn small" onClick=${() => save('')}>Remove</button>` : null}
    </div>`;
  }
  return html`<div class="key-row editing">
    <input class="input" type="password" autocomplete="off" aria-label=${`${label} API key`} placeholder="Paste key" value=${val}
      onInput=${(e) => setVal(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && val.trim()) save(val.trim()); if (e.key === 'Escape') setEditing(false); }} />
    <${Button} size="sm" variant="primary" busy=${busy} disabled=${!val.trim()} onClick=${() => save(val.trim())}>Save</${Button}>
    <${Button} size="sm" onClick=${() => setEditing(false)}>Cancel</${Button}>
  </div>`;
}

export function Toggle({ on, onChange, label }) {
  return html`<label class="switch" title=${label}><input type="checkbox" checked=${on} aria-label=${label} onChange=${(e) => onChange(e.currentTarget.checked)} /><span class="switch-ui"></span></label>`;
}

export function AiSection({ d, models }) {
  const md = models.data;
  const own = !!d.restricted;       // prod mode, not the admin: only their own keys, no server switches
  const meta = Object.entries(LLM_META).filter(([, m]) => !(own && m.free));
  return html`<section class="set-section">
    <div class="row space"><h2>AI providers</h2>
      ${own ? null : html`<${Button} size="sm" icon="refresh" busy=${models.status === 'refreshing' || models.status === 'loading'} onClick=${refreshModels}>Check available models</${Button}>`}</div>
    <p class="muted small">${own
      ? 'Add your own free keys. They are saved encrypted in your account and used only for your searches — no one else can see or use them.'
      : 'Turn a provider off to never use it. Keys are read from your .env file (or system environment) and can be changed here — they are written back to .env.'}</p>
    <div class="prov-list">${meta.map(([k, m]) => {
      const st = md && md.providers[k];
      const on = d.providers.llm[k] !== false;
      return html`<div class=${`prov-card ${on ? '' : 'off'}`} key=${k}>
        <div class="prov-head"><div class="grow"><strong>${m.name}</strong><div class="muted small">${m.hint} · keys at ${m.url}</div></div>
          ${st && st.configured && !own ? html`<span class=${`status-dot ${st.reachable === false ? 'bad' : st.reachable ? 'good' : ''}`}
            title=${st.error || ''}>${st.reachable === false ? 'Key rejected / unreachable' : st.reachable ? `${st.models_listed} models available` : 'Not checked yet'}</span>` : null}
          ${own ? null : html`<${Toggle} on=${on} label=${`Use ${m.name}`} onChange=${(v) => setProviders({ llm: { [k]: v } })} />`}</div>
        ${k === 'kilo' && md ? html`<p class="muted small">Free right now: ${md.all_models.filter((x) => x.provider === 'kilo').map((x) => x.name.replace(' (Kilo, free)', '')).join(', ')}</p>` : null}
        ${m.free ? html`<div class="row gap small"><${Badge} tone="success">Works without a key</${Badge}><span class="muted">${m.note}</span></div>`
          : html`<${KeyField} field=${m.field} label=${m.name} configured=${d[`${k}_configured`]} masked=${d[`${k}_key_masked`]} source=${d[`${k}_source`]} />`}
      </div>`;
    })}</div>
    ${own ? null : html`<${ModelChains} md=${md} models=${models} />`}
  </section>`;
}

function ModelChains({ md, models }) {
  return html`
    <h3 class="sub-title">Model for each task</h3>
    <p class="muted small">The chosen model is tried first; if it's busy, rate limited or unavailable the next one in the list takes over automatically. Free-tier limits are shown for each model.</p>
    ${md ? html`<div class="form-grid">${Object.entries(md.chains).map(([key, ch]) => html`<${Field} label=${ch.name}>${(id) => html`<${Select} id=${id} block label=${ch.name}
        value=${ch.selected} onChange=${(v) => setModel(key, v)}
        options=${ch.options.map((mid) => { const m = md.all_models.find((x) => x.id === mid) || { name: mid, limits: {} };
          return [mid, `${m.name}${m.reason || m.tag ? ` — ${m.reason || m.tag}` : ''}`, fmtLimit(m.limits || {})]; })} />`}</${Field}>`)}</div>`
      : models.status === 'error' ? html`<${ErrorBox} message=${models.error} />` : html`<${Skeleton} lines=${3} />`}`;
}

/** Browser Use key: auto-apply runs in the user's own cloud browser instead of on this server. */
function BrowserKeyCard({ d }) {
  const b = d.browser || {};
  return html`<section class="set-section"><h2>Auto-apply browser</h2>
    <p class="muted small">With a <strong>Browser Use</strong> key, auto-apply opens your application in a cloud browser at Browser Use —
      nothing runs on this server, and it starts right away even when others are applying. New Browser Use accounts get free browser time.</p>
    ${b.cloud_required && !b.cloud ? html`<${Notice} tone="warning">Auto-apply on this server needs your own Browser Use key. Add it below to use the browser agent.</${Notice}>` : null}
    ${b.cloud ? html`<${Notice} tone="success">Auto-apply runs in your Browser Use cloud browser.</${Notice}>`
      : !b.cloud_required ? html`<p class="muted small">No key: the browser runs on this server (one person at a time).</p>` : null}
    <div class="prov-card"><div class="prov-head"><div class="grow"><strong>Browser Use</strong>
      <div class="muted small">Cloud browsers for the agent · <a href=${b.key_url || 'https://cloud.browser-use.com'} target="_blank" rel="noopener noreferrer">get a key <${Icon} name="external" size=${12} /></a></div></div></div>
      <${KeyField} field="browser_use_api_key" label="Browser Use" configured=${d.browser_use_configured} masked=${d.browser_use_key_masked} source=${d.browser_use_source} /></div>
  </section>`;
}

// No key needed. Server-wide switches, so hidden on shared (multi-user) servers.
const FREE_SOURCES = [
  { k: 'enable_yc_source', name: 'YC Work at a Startup', label: 'Use YC startup jobs',
    hint: "No key — YC startups' public job pages in India and remote. Each role shows the company's own minimum experience (many say \u201cnew grads ok\u201d) and the founder who is hiring." },
  { k: 'enable_reddit_source', name: 'Reddit', label: 'Use Reddit hiring posts',
    hint: 'No key — the monthly \u201cWho\u2019s hiring?\u201d thread, where small teams post roles with pay and experience. Reddit blocks some cloud servers; from a home connection it works.' },
  { k: 'enable_founder_posts', name: 'Founder hiring posts', label: 'Find founder posts',
    hint: '\u201cWe\u2019re hiring\u201d posts on X, found through your web search providers. JobHunterX never opens or logs in to X — you open the post yourself. (LinkedIn postings are never shown.)' },
  { k: 'enable_funding_signals', name: 'Funding news', label: 'Use funding news',
    hint: 'No key — startups that just raised money (Inc42, Entrackr, YourStory, Google News). Their openings come first and they get listed under Recently funded.' },
  { k: 'enable_domain_age_check', name: 'Website age check', label: 'Check website age',
    hint: 'No key — looks up when the apply site was registered (public domain registry). A site made weeks ago is a scam warning.' },
  { k: 'enable_hn_source', name: 'Hacker News', label: 'Use Hacker News jobs',
    hint: 'No key — YC startups\u2019 job posts and the monthly \u201cWho is hiring?\u201d thread. Only India or India-friendly remote roles in your field are kept; many posts give a direct hiring email.' },
];

function JobApisCard({ d }) {
  const own = !!d.restricted;
  const apis = [
    { k: 'adzuna', name: 'Adzuna', hint: 'Official India job index, newest first. Paste both values as app_id:app_key', url: 'https://developer.adzuna.com' },
  ];
  return html`<section class="set-section"><h2>More job sources</h2>
    <p class="muted small">Optional. Their postings join every search and go through the same checks as all other jobs.</p>
    <div class="prov-list">
      ${apis.map((m) => html`<div class="prov-card" key=${m.k}>
        <div class="prov-head"><div class="grow"><strong>${m.name}</strong>
          <div class="muted small">${m.hint} · <a href=${m.url} target="_blank" rel="noopener noreferrer">get a key <${Icon} name="external" size=${12} /></a></div></div></div>
        <${KeyField} field=${`${m.k}_api_key`} label=${m.name} configured=${d[`${m.k}_configured`]} masked=${d[`${m.k}_key_masked`]} source=${d[`${m.k}_source`]} />
      </div>`)}
      ${own ? null : FREE_SOURCES.map((m) => html`<div class="prov-card" key=${m.k}><div class="prov-head"><div class="grow"><strong>${m.name}</strong>
        <div class="muted small">${m.hint}</div></div>
        <${Toggle} on=${d[m.k] !== false} label=${m.label} onChange=${(v) => saveSettings({ [m.k]: v })} /></div></div>`)}
    </div></section>`;
}

export function SearchSection({ d }) {
  if (d.restricted) return html`<${BrowserKeyCard} d=${d} /><${JobApisCard} d=${d} /><section class="set-section"><h2>Web search</h2>
    <p class="muted small">Optional. Without a key, the free Deep Search finds jobs for you. Your keys are saved encrypted in your account.</p>
    <div class="prov-list">${Object.entries(SEARCH_META).filter(([, m]) => m.field).map(([k, m]) => html`<div class="prov-card" key=${k}>
      <div class="prov-head"><div class="grow"><strong>${m.name}</strong><div class="muted small">${m.hint}</div></div></div>
      <${KeyField} field=${m.field} label=${m.name} configured=${d[`${k}_configured`]} masked=${d[`${k}_key_masked`]} source=${d[`${k}_source`]} />
    </div>`)}</div></section>`;
  const order = d.providers.search_order;
  const browserCard = html`<${BrowserKeyCard} d=${d} /><${JobApisCard} d=${d} />`;
  const move = (p, dir) => {
    const i = order.indexOf(p); const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = order.slice(); [next[i], next[j]] = [next[j], next[i]];
    setProviders({ search_order: next });
  };
  return html`${browserCard}<section class="set-section"><h2>Web search</h2>
    <p class="muted small">Providers are asked in this order. Turn any off; Deep Search and DuckDuckGo need no key and are the safety net.</p>
    <div class="field" style=${{ margin: '12px 0 16px' }}><span class="field-label">Strategy</span>
      <${Seg} label="Search strategy" options=${STRATEGIES.map(([k, l]) => [k, l])} value=${d.providers.search_strategy} onChange=${(v) => setProviders({ search_strategy: v })} />
      <span class="field-hint">${(STRATEGIES.find((x) => x[0] === d.providers.search_strategy) || STRATEGIES[0])[2]}</span></div>
    <div class="prov-list">${order.map((k, idx) => { const m = SEARCH_META[k]; if (!m) return null;
      const on = d.providers.search[k] !== false;
      return html`<div class=${`prov-card ${on ? '' : 'off'}`} key=${k}>
        <div class="prov-head"><span class="order-n">${idx + 1}</span>
          <div class="grow"><strong>${m.name}</strong><div class="muted small">${m.hint}</div></div>
          <div class="order-btns"><button type="button" class="icon-btn" aria-label=${`Move ${m.name} up`} disabled=${idx === 0} onClick=${() => move(k, -1)}><${Icon} name="back" size=${14} /></button>
            <button type="button" class="icon-btn" aria-label=${`Move ${m.name} down`} disabled=${idx === order.length - 1} onClick=${() => move(k, 1)}><${Icon} name="next" size=${14} /></button></div>
          <${Toggle} on=${on} label=${`Use ${m.name}`} onChange=${(v) => setProviders({ search: { [k]: v } })} /></div>
        ${m.field ? html`<${KeyField} field=${m.field} label=${m.name} configured=${d[`${k}_configured`]} masked=${d[`${k}_key_masked`]} source=${d[`${k}_source`]} />` : null}
      </div>`; })}</div>
    <div class="stack" style=${{ gap: '4px', marginTop: '16px' }}>
      <label class="switch"><input type="checkbox" checked=${d.enable_web_search_apis} onChange=${(e) => saveSettings({ enable_web_search_apis: e.currentTarget.checked })} /><span class="switch-ui"></span> Use keyed search APIs (off = free Deep Search + DuckDuckGo only)</label>
      <label class="switch"><input type="checkbox" checked=${d.strict_zero_spend_protection} onChange=${(e) => saveSettings({ strict_zero_spend_protection: e.currentTarget.checked })} /><span class="switch-ui"></span> Zero-spend protection (never exceed a provider's free allowance)</label>
    </div>
  </section>`;
}

export function TuningSection({ d }) {
  const [t, setT] = useState(d.tunables);
  const dirty = JSON.stringify(t) !== JSON.stringify(d.tunables);
  const num = (k, label, hint, step = 1) => html`<${Field} label=${label} hint=${hint}>${(id) => html`<input id=${id} class="input" type="number" step=${step} value=${t[k]}
    onInput=${(e) => setT({ ...t, [k]: e.currentTarget.value })} />`}</${Field}>`;
  return html`<section class="set-section"><h2>Search tuning</h2><p class="muted small">Loaded from your .env file; saving writes them back.</p>
    <div class="form-grid">
      ${num('max_jobs_per_search', 'Jobs analysed per search', '5–200. More jobs = longer searches and more AI calls.')}
      ${num('max_llm_jd_extractions_per_search', 'Deep AI reads per search', 'How many postings get a full AI read.')}
      ${num('watch_interval_hours', 'Watchlist check (hours)', 'How often your watchlist companies are checked for new roles while the app is open. 0 = off.', 0.5)}
      ${num('fetch_timeout_s', 'Page fetch timeout (s)', 'How long to wait for a job page.', 0.5)}
      ${num('exa_search_num_results', 'Exa results per query', '1–50')}
      <${Field} label="Tavily depth">${(id) => html`<${Select} id=${id} block label="Tavily depth" value=${t.tavily_search_depth}
        onChange=${(v) => setT({ ...t, tavily_search_depth: v })} options=${[['basic', 'Basic', '1 credit'], ['advanced', 'Advanced', '2 credits']]} />`}</${Field}>
    </div>
    <div class="set-toggles" style=${{ margin: '12px 0' }}><div class="set-toggle"><div><strong>Safety-net track for freshers</strong>
      <span class="muted small">Under ~3 years: show large bulk-hiring programmes (tests, recruitment drives) in their own “Safety net” tab instead of hiding them.</span></div>
      <label class="switch"><input type="checkbox" checked=${t.fresher_floor_track !== false} onChange=${(e) => setT({ ...t, fresher_floor_track: e.currentTarget.checked })} /><span class="switch-ui"></span></label></div></div>
    <div class="row gap"><${Button} variant="primary" disabled=${!dirty} onClick=${() => saveSettings({ tunables: t })}>Save</${Button}>
      <${Button} disabled=${!dirty} onClick=${() => setT(d.tunables)}>Discard</${Button}></div>
  </section>`;
}

/** Interviews per 10 applications, per channel — and what to change when nothing is working. */
export function ResultsPanel() {
  const [data, setData] = useState(null);
  const jobsVersion = useStore((s) => s.tracker.ids.length);
  useEffect(() => { api.getOutcomes().then(setData).catch(() => setData(null)); }, [jobsVersion]);
  if (!data || !data.overall.applied) return html`<section class="card results-panel"><strong>Results</strong>
    <p class="muted small">Mark a job “Applied” and log what happens (on the job's page). After a few applications you'll see which route gets you replies.</p></section>`;
  const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
  const rows = Object.entries(data.by_channel).sort((a, b) => (b[1].interviews_per_10 || 0) - (a[1].interviews_per_10 || 0));
  const o = data.overall;
  return html`<section class="card results-panel">
    <div class="row gap wrap"><strong>Results</strong>
      <span class="muted small">${o.applied} applied · ${pct(o.response_rate)} got a human reply · ${o.interviews_per_10 ?? '—'} interviews per 10 applications</span></div>
    <p class="muted small">${data.base_rate.note}</p>
    ${data.diagnosis.length ? html`<${Notice} tone="warning"><ul class="bullets">${data.diagnosis.map((x, i) => html`<li key=${i}>${x}</li>`)}</ul></${Notice}>` : null}
    <table class="checks"><thead><tr><th>Route</th><th>Applied</th><th>Replies</th><th>Interviews</th><th>Per 10</th></tr></thead><tbody>
      ${rows.map(([k, r]) => html`<tr key=${k}><td>${r.label}</td><td>${r.applied}</td><td>${r.replies} (${pct(r.response_rate)})</td><td>${r.interviews}</td><td>${r.interviews_per_10 ?? '—'}</td></tr>`)}
    </tbody></table>
    <p class="muted small">With a person involved: ${pct(data.with_person.response_rate)} replies (${data.with_person.applied}) ·
      direct only: ${pct(data.direct_only.response_rate)} (${data.direct_only.applied})${data.interviews_from_unlocked_jobs ? ` · ${data.interviews_from_unlocked_jobs} interview(s) from jobs older versions hid` : ''}</p>
  </section>`;
}

export function AgentSection({ d, mode }) {
  const t0 = d.tunables;
  const [t, setT] = useState(t0);
  const dirty = JSON.stringify(t) !== JSON.stringify(t0);
  const sw = (k, label, hint) => html`<div class="set-toggle"><div><strong>${label}</strong><span class="muted small">${hint}</span></div>
    <label class="switch"><input type="checkbox" checked=${!!t[k]} onChange=${(e) => setT({ ...t, [k]: e.currentTarget.checked })} /><span class="switch-ui"></span></label></div>`;
  return html`<section class="set-section"><h2>Auto-apply</h2>
    <p class="muted small">How the browser agent works: <strong>1</strong> check your documents → <strong>2</strong> write what is missing → <strong>3</strong> fill the form live in the Auto-apply tab.</p>
    <h3 class="sub-title">Documents to attach</h3>
    <div class="set-toggles">
      <div class="set-toggle is-fixed"><div><strong>Resume</strong><span class="muted small">Always attached. Tailored to the job and kept to one page.</span></div><${Badge} tone="success">Always</${Badge}></div>
      ${sw('apply_with_cover_letter', 'Cover letter', 'Written for the job and uploaded when the form has a place for it.')}
      ${sw('apply_with_cv', 'CV', 'Your longer, general career story — used when a form asks for a CV.')}
    </div>
    <h3 class="sub-title">Agent behaviour</h3>
    <div class="form-grid">
      <${Field} label="Most steps per run" hint="10–150. The agent stops and asks you if it needs more.">${(id) => html`<input id=${id} class="input" type="number" min="10" max="150" value=${t.browser_max_steps}
        onInput=${(e) => setT({ ...t, browser_max_steps: e.currentTarget.value })} />`}</${Field}>
      <${Field} label="Pause between steps (s)" hint="A small pause looks more human and stays inside free AI limits.">${(id) => html`<input id=${id} class="input" type="number" min="0" max="20" step="0.5" value=${t.browser_step_delay_s}
        onInput=${(e) => setT({ ...t, browser_step_delay_s: e.currentTarget.value })} />`}</${Field}>
    </div>
    <div class="set-toggles">${sw('browser_show_window', 'Also show a separate Chrome window', 'Off = the browser is shown only inside the app (recommended). Turn on just for debugging.')}</div>
    <div class="row gap"><${Button} variant="primary" disabled=${!dirty} onClick=${() => saveSettings({ tunables: t })}>Save</${Button}>
      <${Button} disabled=${!dirty} onClick=${() => setT(t0)}>Discard</${Button}></div>
    <h3 class="sub-title">When to apply</h3>
    <${Seg} label="Pipeline mode" options=${[['manual', 'Only when I press Auto-apply'], ['automatic', 'Automatically for strong matches']]} value=${mode.mode} onChange=${setPipelineMode} />
  </section>`;
}
