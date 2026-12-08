// Settings: overview, usage, account, office, data, and the page that holds every section.
import { html, useState, useEffect } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import {
  setTheme, resetEverything, clearJobs, loadUsage, loadSettings, loadDbHealth, repairDb, backupDb, setMotion, changePassword, setOfficeAI,
} from '../../actions.js';
import { PeopleManager } from '../people.js';
import { Button, Skeleton, ErrorBox, Icon, Field, PageHead, Seg, Notice } from '../../components/ui.js';
import { relTime, fmtNum } from '../../lib/format.js';
import { Toggle, AiSection, SearchSection, TuningSection, AgentSection } from './settings_sections.js';

const PROVIDER_NAMES = { google: 'Google', kilo: 'Kilo (free)', llm7: 'LLM7 (free)', nvidia: 'NVIDIA NIM', groq: 'Groq', mistral: 'Mistral' };
const SEARCH_NAMES = { tinyfish: 'TinyFish', tavily: 'Tavily', exa: 'Exa', brave: 'Brave Search', deep: 'Deep Search (free)', ddgs: 'DuckDuckGo (free)' };

function UsageBody({ u }) {
  const rows = u.llm.rows;
  const total = rows.reduce((a, r) => a + r.calls, 0) || 1;
  const search = u.web_search.providers.filter((p) => p.calls);
  return html`<p class="muted small">Each task asks its first model; when that model is busy (free tiers allow only a few calls a minute),
      the call goes straight to the next free model in the chain — so backups appear here once searches run several things at once.
      Answers served from the cache are not counted.</p>
    <table class="checks"><thead><tr><th>Model</th><th>Provider</th><th>Calls</th><th>Share</th><th>Tokens</th></tr></thead><tbody>
      ${rows.map((r) => html`<tr><td>${r.label}</td><td class="muted">${PROVIDER_NAMES[r.provider] || r.provider || '—'}</td><td>${fmtNum(r.calls)}</td>
        <td>${Math.round((r.calls / total) * 100)}%</td><td>${fmtNum(r.total_tokens)}</td></tr>`)}
      ${!rows.length ? html`<tr><td colspan="5" class="muted">No AI calls yet.</td></tr>` : null}</tbody></table>
    <h3 class="sub-title">Web search</h3>
    <table class="checks"><thead><tr><th>Provider</th><th>Calls</th><th>This month</th><th>Last used</th></tr></thead><tbody>
      ${search.map((p) => html`<tr><td>${SEARCH_NAMES[p.name] || p.name}</td><td>${fmtNum(p.calls)}</td><td>${fmtNum(p.calls_this_month || 0)}</td>
        <td class="muted">${p.last_used ? relTime(p.last_used.replace(' ', 'T') + 'Z') : '—'}</td></tr>`)}
      ${!search.length ? html`<tr><td colspan="4" class="muted">No web searches yet.</td></tr>` : null}</tbody></table>`;
}

function SettingsOverview({ d }) {
  if (!d) return null;
  const llm = ['google', 'kilo', 'llm7', 'nvidia', 'groq', 'mistral'];
  const search = d.search_providers || [];
  const on = (kind, p) => !d.providers || !d.providers[kind] || d.providers[kind][p] !== false;
  const llmReady = llm.filter((p) => (p === 'kilo' || p === 'llm7' || d[`${p}_configured`]) && on('llm', p)).length;
  const searchReady = search.filter((p) => (p === 'ddgs' || p === 'deep' || d[`${p}_configured`]) && on('search', p)).length;
  const item = (ok, label, value) => html`<div class=${`ov-item ${ok ? 'ok' : 'warn'}`}><span class="ov-dot"></span><span class="grow">${label}</span><strong>${value}</strong></div>`;
  return html`<div class="set-overview">
    ${item(llmReady > 0, 'AI providers', `${llmReady}/${llm.length}`)}
    ${item(searchReady > 0, 'Web search', `${searchReady}/${search.length}`)}
    ${item(true, 'Auto-apply', d.tunables && d.tunables.browser_show_window ? 'window + in-app' : 'in-app')}
  </div>`;
}

function AccountSection() {
  const auth = useStore((s) => s.auth);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const user = auth.user || {};
  const save = async (e) => {
    e.preventDefault();
    if (!cur || next.length < 8) return;
    setBusy(true);
    if (await changePassword(cur, next)) { setCur(''); setNext(''); }
    setBusy(false);
  };
  return html`<section class="set-section"><h2>Account</h2>
    <p class="muted small">Signed in as <strong>${user.username}</strong>${user.is_admin ? ' (admin)' : ''}. Logging out clears everything this browser kept for the app.</p>
    ${user.is_admin ? html`<${Notice} tone="info">The admin password is set by ADMIN_PASSWORD in the server's .env file. Change it there and restart.</${Notice}>`
      : html`<form class="form-grid" onSubmit=${save} autocomplete="off">
        <${Field} label="Current password">${(id) => html`<input id=${id} class="input" type="password" autocomplete="current-password" value=${cur}
          onInput=${(e) => setCur(e.currentTarget.value)} />`}</${Field}>
        <${Field} label="New password" hint="At least 8 characters. Other devices are signed out.">${(id) => html`<input id=${id} class="input" type="password"
          autocomplete="new-password" value=${next} onInput=${(e) => setNext(e.currentTarget.value)} />`}</${Field}>
        <div class="row gap"><${Button} type="submit" variant="primary" busy=${busy} disabled=${!cur || next.length < 8}>Change password</${Button}></div>
      </form>`}
  </section>`;
}

function OfficeSection({ d }) {
  const on = d.office_ai_enabled !== false;
  return html`<section class="set-section"><h2>Agents office</h2>
    <p class="muted small">The 3D office in Discover shows the search agents at work. With AI on, their break-time chats are written by AI
      in batches every hour or two, and you can ask an agent a question. Off = built-in lines and plain summaries: no AI calls at all.</p>
    <div class="set-toggles"><div class="set-toggle"><div><strong>Use AI in the agents office</strong>
      <span class="muted small">${on ? 'On — uses a few AI calls an hour (never while a search runs).' : 'Off — saves every AI call for searches.'}</span></div>
      <${Toggle} on=${on} label="Use AI in the agents office" onChange=${setOfficeAI} /></div></div>
  </section>`;
}

function DataSection() {
  const db = useStore((s) => s.db);
  useEffect(() => { loadDbHealth(); }, []);
  const r = db.data;
  return html`<section class="set-section"><div class="row space"><h2>Data & database</h2>
      <div class="row gap"><${Button} size="sm" icon="download" onClick=${backupDb}>Back up</${Button}>
        <${Button} size="sm" icon="refresh" busy=${db.status === 'refreshing'} onClick=${repairDb}>Check & repair</${Button}></div></div>
    <p class="muted small">The database is checked every time JobHunterX starts; damaged files are set aside and recovered automatically.</p>
    ${db.status === 'error' ? html`<${ErrorBox} message=${db.error} onRetry=${loadDbHealth} />` : null}
    ${r ? html`<div class="health">
      <div class=${`health-badge h-${r.status}`}><${Icon} name=${r.status === 'ok' ? 'check' : 'alert'} size=${16} />${r.status === 'ok' ? 'Healthy' : r.status === 'warn' ? 'Needs attention' : 'Problems found'}
        <span class="muted small">schema v${r.schema_version || '?'} · ${(r.size_bytes / 1048576).toFixed(1)} MB · ${Object.entries(r.counts || {}).map(([k, v]) => `${v} ${k.replace('_', ' ')}`).join(' · ')}</span></div>
      ${r.preflight && r.preflight.status === 'recovered' ? html`<${Notice} tone="warning">${r.preflight.detail}</${Notice}>` : null}
      <ul class="health-list">${r.checks.map((c) => html`<li key=${c.name} class=${`h-${c.status}`}><span class="h-dot"></span><strong>${c.name}</strong><span class="muted small">${c.detail}</span></li>`)}</ul>
    </div>` : db.status !== 'error' ? html`<${Skeleton} lines=${4} />` : null}
    <h3 class="sub-title">Clean up</h3>
    <div class="row gap wrap"><${Button} onClick=${() => clearJobs('unsaved')}>Clear unsaved jobs</${Button}><${Button} onClick=${() => clearJobs('all')}>Clear all jobs</${Button}>
      <${Button} variant="danger" onClick=${resetEverything}>Reset everything</${Button}></div>
  </section>`;
}

const SETTINGS_SECTIONS = [
  { key: 'ai', label: 'AI providers', icon: 'spark' }, { key: 'search', label: 'Web search & browser', icon: 'search' },
  { key: 'tuning', label: 'Search tuning', icon: 'sliders' }, { key: 'usage', label: 'Usage', icon: 'chart' },
  { key: 'profiles', label: 'Profiles', icon: 'user' }, { key: 'agent', label: 'Auto-apply', icon: 'globe' },
  { key: 'office', label: 'Agents office', icon: 'users' }, { key: 'account', label: 'Account', icon: 'key' },
  { key: 'look', label: 'Appearance', icon: 'sun' }, { key: 'data', label: 'Data', icon: 'shield' },
];
const USER_SECTIONS = ['ai', 'search', 'profiles', 'account', 'look'];

export function SettingsView() {
  const st = useStore((s) => s.settings);
  const auth = useStore((s) => s.auth);
  const models = useStore((s) => s.models);
  const usage = useStore((s) => s.usage);
  const mode = useStore((s) => s.pipelineMode);
  const theme = useStore((s) => s.theme);
  const motion = useStore((s) => s.motion);
  const route = useStore((s) => s.route);
  const [sec, setSec] = useState(route.section || 'ai');
  useEffect(() => { if (route.section) setSec(route.section); }, [route.section]);
  const d = st.data;
  const restricted = !!(auth.enabled && auth.user && !auth.user.is_admin);
  // prod mode: a normal user gets only their own things; the admin and the local app get everything
  const sections = SETTINGS_SECTIONS.filter((x) => (restricted ? USER_SECTIONS.includes(x.key) : true) && (x.key !== 'account' || auth.enabled));
  const needData = ['ai', 'search', 'tuning', 'agent', 'office'].includes(sec);
  const body = () => {
    if (needData && !d) return st.status === 'error' ? html`<${ErrorBox} message=${st.error} onRetry=${loadSettings} />` : html`<${Skeleton} lines=${6} />`;
    switch (sec) {
      case 'ai': return html`<${AiSection} d=${d} models=${models} />`;
      case 'search': return html`<${SearchSection} d=${d} />`;
      case 'tuning': return html`<${TuningSection} key=${JSON.stringify(d.tunables)} d=${d} />`;
      case 'usage': return html`<section class="set-section"><div class="row space"><h2>Usage</h2><${Button} size="sm" icon="refresh" busy=${usage.status === 'refreshing'} onClick=${loadUsage}>Refresh</${Button}></div>
        ${usage.data ? html`<${UsageBody} u=${usage.data} />`
          : usage.status === 'error' ? html`<${ErrorBox} message=${usage.error} />` : html`<${Skeleton} lines=${3} />`}</section>`;
      case 'profiles': return html`<${PeopleManager} />`;
      case 'account': return html`<${AccountSection} />`;
      case 'office': return html`<${OfficeSection} d=${d} />`;
      case 'agent': return html`<${AgentSection} key=${JSON.stringify(d.tunables)} d=${d} mode=${mode} />`;
      case 'look': return html`<section class="set-section"><h2>Appearance</h2>
        <div class="field"><span class="field-label">Theme</span><${Seg} label="Theme" options=${[['light', 'Light'], ['dark', 'Dark']]} value=${theme} onChange=${setTheme} /></div>
        <div class="field" style=${{ marginTop: '16px' }}><span class="field-label">Motion</span>
          <${Seg} label="Motion" options=${[['full', 'Full'], ['reduced', 'Reduced'], ['system', 'Follow system']]} value=${motion} onChange=${setMotion} />
          <span class="field-hint">${motion === 'system' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'Your system currently asks for reduced motion (Windows: Settings → Accessibility → Visual effects → Animation effects), so animations are minimal.'
            : 'Full keeps every animation; Reduced keeps only loading indicators.'}</span></div></section>`;
      default: return html`<${DataSection} />`;
    }
  };
  return html`<div class="view view-settings">
    <${PageHead} title=${html`Settings`} sub=${restricted ? 'Your AI keys, profiles, account and look.' : 'Providers, keys, search behaviour, profiles and data — all in one place.'} />
    <div class="split split-settings">
      <nav class="pane card set-nav" aria-label="Settings sections">${sections.map((x) => html`<button type="button" key=${x.key}
        class=${`set-link ${sec === x.key ? 'active' : ''}`} aria-current=${sec === x.key ? 'true' : undefined} onClick=${() => setSec(x.key)}>
        <${Icon} name=${x.icon} size=${16} />${x.label}</button>`)}<${SettingsOverview} d=${d} /></nav>
      <section class="pane card"><div class="scroll pane-pad set-body" key=${sec}>${body()}</div></section>
    </div>
  </div>`;
}
