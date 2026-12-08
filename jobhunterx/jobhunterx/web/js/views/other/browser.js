// Browser agent (auto-apply): the live browser view, its phases, the application kit and step log.
import { html, useState, useEffect, useRef } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { navigate, applyControl, applyLink } from '../../actions.js';
import { Button, Icon, Monogram, Orb, Spinner, Notice, reduced } from '../../components/ui.js';
import { api } from '../../lib/api.js';
import { safeUrl } from '../../lib/format.js';
import { ReconnectingSocket } from '../../lib/ws.js';

// ---------------------------------------------------------------------------- browser agent (auto-apply)
const PHASES = [
  { key: 'kit', label: 'Documents' }, { key: 'open', label: 'Open browser' },
  { key: 'fill', label: 'Fill the form' }, { key: 'submit', label: 'Submit' },
];
const STATUS_META = {
  idle: { label: 'Idle', tone: 'neutral' }, preparing: { label: 'Getting documents ready', tone: 'accent' },
  launching: { label: 'Opening the browser', tone: 'accent' }, running: { label: 'Working', tone: 'accent' },
  paused: { label: 'You are driving', tone: 'info' }, stopping: { label: 'Stopping…', tone: 'warning' },
  stopped: { label: 'Stopped — progress saved', tone: 'warning' }, needs_you: { label: 'Needs you', tone: 'warning' },
  applied: { label: 'Applied', tone: 'success' }, failed: { label: 'Could not finish', tone: 'danger' },
  closed: { label: 'Browser closed', tone: 'neutral' },
};
const WORKING = ['preparing', 'launching', 'running', 'stopping'];

function phaseIndex(sess) {
  if (!sess) return -1;
  const st = sess.status;
  if (st === 'applied') return 4;
  if (st === 'preparing') return 0;
  if (st === 'launching') return 1;
  if (st === 'needs_you') return 3;
  const kit = Object.values(sess.kit || {});
  const kitDone = kit.length && kit.every((k) => !['checking', 'generating'].includes(k.status)) && !kit.some((k) => k.status === 'failed');
  if (!sess.steps || !sess.steps.length) return kitDone || sess.runs ? 1 : 0;
  return 2;
}

function PhaseStepper({ sess }) {
  const at = phaseIndex(sess);
  const halted = sess && ['stopped', 'failed', 'needs_you', 'closed'].includes(sess.status);
  return html`<ol class="phases" aria-label="Progress">${PHASES.map((p, i) => {
    const state = i < at ? 'done' : i === at ? (halted ? 'halt' : 'now') : 'todo';
    return html`<li key=${p.key} class=${`ph ph-${state}`}><span class="ph-dot">${state === 'done' ? html`<${Icon} name="check" size=${12} />`
      : state === 'halt' ? html`<${Icon} name=${sess.status === 'failed' ? 'x' : 'stop'} size=${10} />` : i + 1}</span><span class="ph-label">${p.label}</span></li>`;
  })}</ol>`;
}

const KIT_ORDER = ['resume', 'cover_letter', 'cv'];
const KIT_STATE = {
  checking: { text: 'Checking…', icon: null }, generating: { text: 'Writing…', icon: null },
  found: { text: 'Ready', icon: 'check' }, made: { text: 'Written now', icon: 'spark' },
  skipped: { text: 'Skipped', icon: 'x' }, failed: { text: 'Failed', icon: 'alert' },
};
function KitList({ kit }) {
  const keys = KIT_ORDER.filter((k) => kit && kit[k]);
  if (!keys.length) return null;
  const settled = keys.every((k) => !['checking', 'generating', 'failed'].includes(kit[k].status));
  if (settled) {
    return html`<div class="kit-compact">${keys.map((k) => {
      const it = kit[k]; const ok = it.status !== 'skipped';
      const chip = html`<${Icon} name=${ok ? 'check' : 'x'} size=${12} />${it.label}${it.pages ? html`<em>${it.pages}p</em>` : null}`;
      return it.doc_id ? html`<a key=${k} class=${`kit-chip ${ok ? 'ok' : 'off'} ${it.pages > 1 ? 'long' : ''}`} href=${api.documentPdfUrl(it.doc_id)} target="_blank" rel="noopener" title=${`${it.note || ''} — open PDF`}>${chip}</a>`
        : html`<span key=${k} class=${`kit-chip ${ok ? 'ok' : 'off'}`} title=${it.note || ''}>${chip}</span>`;
    })}</div>`;
  }
  return html`<ul class="kit">${keys.map((k) => {
    const it = kit[k]; const m = KIT_STATE[it.status] || KIT_STATE.checking;
    const busy = it.status === 'checking' || it.status === 'generating';
    return html`<li key=${k} class=${`kit-row k-${it.status}`}>
      <span class="kit-ic">${busy ? html`<${Spinner} size=${14} />` : html`<${Icon} name=${m.icon} size=${14} />`}</span>
      <span class="grow"><strong>${it.label}</strong><span class="muted small">${it.note || m.text}</span></span>
      ${it.pages ? html`<span class=${`kit-pages ${it.pages === 1 ? 'one' : ''}`}>${it.pages} page${it.pages === 1 ? '' : 's'}</span>` : null}
      ${it.doc_id ? html`<a class="kit-open" href=${api.documentPdfUrl(it.doc_id)} target="_blank" rel="noopener" title="Open PDF"><${Icon} name="eye" size=${15} /></a>` : null}
    </li>`;
  })}</ul>`;
}

const VERB_ICON = [['Click', 'cursor'], ['Type', 'type'], ['Upload', 'upload'], ['Open', 'globe'], ['Choose', 'list'], ['Look', 'list'],
  ['Scroll', 'scroll'], ['Press', 'type'], ['Wait', 'refresh'], ['Read', 'eye'], ['Go back', 'back'], ['Switch', 'layers'], ['Finish', 'check']];
const verbIcon = (a) => (VERB_ICON.find(([v]) => a.startsWith(v)) || [null, 'bolt'])[1];

function StepLog({ steps, live }) {
  const box = useRef();
  const last = steps.length ? `${steps[steps.length - 1].n}:${steps[steps.length - 1].repeat}:${steps[steps.length - 1].status}` : '';
  useEffect(() => { if (box.current) box.current.scrollTo({ top: box.current.scrollHeight, behavior: reduced() ? 'auto' : 'smooth' }); }, [last]);
  if (!steps.length) return html`<div class="ap-log"><div class="ap-empty"><${Icon} name="info" size=${16} /> Each step appears here in plain words — what the agent is trying, what it clicked and typed, and whether it worked.</div></div>`;
  return html`<div class="scroll ap-log" ref=${box}><ol class="steps">${steps.map((s) => html`<li key=${s.n} class=${`step s-${s.status} ${live && s.status === 'running' ? 'is-now' : ''}`}>
    <span class="step-n">${s.status === 'running' && live ? html`<${Spinner} size=${13} />` : s.status === 'done' ? html`<${Icon} name="check" size=${12} />`
      : s.status === 'failed' ? html`<${Icon} name="x" size=${12} />` : s.n}</span>
    <div class="step-body">
      <div class="step-goal">${s.goal || 'Looking at the page'}${s.repeat > 1 ? html`<span class="step-rep" title="Tried this more than once">×${s.repeat}</span>` : null}</div>
      ${s.actions && s.actions.length ? html`<div class="step-acts">${s.actions.map((a, i) => html`<span class="act" key=${i}><${Icon} name=${verbIcon(a)} size=${12} />${a}</span>`)}</div>` : null}
      ${s.note ? html`<div class="step-note">${s.note}</div>` : null}
    </div></li>`)}</ol></div>`;
}

function useLiveFrames(canvas) {
  const [frame, setFrame] = useState(false);
  const sock = useRef();
  useEffect(() => {
    const ctx = canvas.current.getContext('2d');
    const img = new Image();
    let pending = null; let drawing = false;
    img.onload = () => {
      if (canvas.current.width !== img.width || canvas.current.height !== img.height) { canvas.current.width = img.width; canvas.current.height = img.height; }
      ctx.drawImage(img, 0, 0); setFrame(true); drawing = false;
      if (pending) { const p = pending; pending = null; drawing = true; img.src = p; }
    };
    const sendSize = () => {
      const r = canvas.current && canvas.current.parentElement.getBoundingClientRect();
      if (r && r.width > 0) sock.current && sock.current.send({ type: 'viewport', w: Math.round(r.width), h: Math.round(r.height) });
    };
    let t = 0;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(sendSize, 350); });
    ro.observe(canvas.current.parentElement);
    sock.current = new ReconnectingSocket('/ws/browser', {
      onOpen: sendSize,
      onMessage: (m) => {
        if (m.type === 'idle') { setFrame(false); return; }
        if (m.type !== 'frame' || typeof m.data !== 'string') return;
        const src = `data:image/jpeg;base64,${m.data}`;
        if (drawing) { pending = src; return; }          // drop stale frames instead of queueing them
        drawing = true; img.src = src;
      },
    });
    sock.current.connect();
    return () => { ro.disconnect(); clearTimeout(t); sock.current.close(); };
  }, []);
  return [frame, (msg) => sock.current && sock.current.send(msg)];
}

/** Apply to a job found anywhere: paste the link to the company's posting. */
function ApplyLink({ busy, compact }) {
  const [url, setUrl] = useState('');
  const [more, setMore] = useState(false);
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const ok = /^https?:\/\/\S+\.\S+/.test(url.trim());
  const go = async (e) => {
    e.preventDefault();
    if (!ok || busy) return;
    if (await applyLink({ url: url.trim(), title: title.trim(), company: company.trim() })) { setUrl(''); setTitle(''); setCompany(''); }
  };
  return html`<form class=${`apply-link ${compact ? 'compact' : ''}`} onSubmit=${go} aria-label="Apply to a job link">
    <span class="sec-title">Apply to any job link</span>
    <div class="apply-link-row">
      <input class="input" type="url" inputmode="url" placeholder="https://company.com/careers/job/123" aria-label="Link to the job posting"
        value=${url} onInput=${(e) => setUrl(e.currentTarget.value)} />
      <${Button} variant="primary" icon="play" type="submit" busy=${busy} disabled=${!ok}>Apply</${Button}>
    </div>
    ${more ? html`<div class="apply-link-row">
      <input class="input" placeholder="Job title (optional)" aria-label="Job title" value=${title} onInput=${(e) => setTitle(e.currentTarget.value)} />
      <input class="input" placeholder="Company (optional)" aria-label="Company" value=${company} onInput=${(e) => setCompany(e.currentTarget.value)} />
    </div>` : html`<button type="button" class="link-btn small" onClick=${() => setMore(true)}>Add title and company</button>`}
    <small class="muted">The job is added to your Tracker, your documents are written for it, then the agent applies — you can watch or take over. LinkedIn links are not automated.</small>
  </form>`;
}

export function BrowserView() {
  const b = useStore((s) => s.browser);
  const br = useStore((s) => (s.meta.data || {}).browser);
  const waiting = useStore((s) => s.interventions.items.length);
  const sess = b.session;
  const canvas = useRef();
  const [hasFrame, send] = useLiveFrames(canvas);
  const status = sess ? sess.status : 'idle';
  const meta = STATUS_META[status] || STATUS_META.idle;
  const working = WORKING.includes(status) || status === 'paused';
  const youDrive = !!sess && sess.control === 'you';
  const canType = !!sess && sess.live && (youDrive || !WORKING.includes(status));
  const showFrame = hasFrame && sess && sess.live;
  const pos = (e) => { const r = canvas.current.getBoundingClientRect(); return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height }; };
  const input = (msg) => canType && send(msg);
  let host = '';
  try { host = sess && sess.url ? new URL(sess.url).host : ''; } catch { host = sess.url; }
  const steps = (sess && sess.steps) || [];
  const busy = b.busy;
  const ctl = (action, label, opts = {}) => html`<${Button} size="sm" variant=${opts.variant || 'secondary'} icon=${opts.icon}
    busy=${busy === action} disabled=${!!busy && busy !== action} onClick=${() => applyControl(action)}>${label}</${Button}>`;

  let controls = null;
  if (sess) {
    if (['preparing', 'launching', 'running'].includes(status)) {
      controls = html`${ctl('stop', 'Stop now', { variant: 'danger', icon: 'stop' })}
        ${status !== 'preparing' ? ctl('take-over', 'Take over', { icon: 'hand' }) : null}`;
    } else if (status === 'paused') {
      controls = html`${ctl('release', 'Give back to agent', { variant: 'primary', icon: 'play' })}${ctl('stop', 'Stop', { variant: 'danger', icon: 'stop' })}`;
    } else if (['stopped', 'needs_you', 'failed'].includes(status)) {
      controls = html`${ctl('continue', 'Continue', { variant: 'primary', icon: 'play' })}
        ${sess.live && !youDrive ? ctl('take-over', 'Take over', { icon: 'hand' }) : null}
        ${ctl('done', 'I submitted it', { icon: 'check' })}
        ${sess.live ? ctl('close', 'Close browser', { icon: 'x' }) : null}`;
    } else if (status === 'applied' || status === 'closed') {
      controls = html`<${Button} size="sm" variant="primary" icon="search" onClick=${() => navigate('#/discover')}>Find the next job</${Button}>
        ${status === 'closed' ? ctl('continue', 'Start again', { icon: 'refresh' }) : null}
        ${sess.live ? ctl('close', 'Close browser', { icon: 'x' }) : null}`;
    }
  }

  return html`<div class="view view-browser">
    <h1 class="sr-only">Auto-apply agent</h1>
    ${br && !br.ready ? html`<${Notice} tone="warning">Auto-apply needs your own <strong>Browser Use</strong> key on this server — the browser runs
      in your Browser Use cloud, not here. <a href="#/settings/search">Add it in Settings</a> (new Browser Use accounts get free browser time).</${Notice}>`
      : br && br.cloud ? html`<p class="muted small bw-note"><${Icon} name="globe" size=${13} /> Runs in your Browser Use cloud browser.</p>` : null}
    <div class="split split-browser">
      <section class=${`pane browser-window ${youDrive ? 'takeover' : ''} ${showFrame && working ? 'is-live' : ''}`} aria-label="Live browser">
        <div class="bw-chrome">
          <span class="bw-lights" aria-hidden="true"><i></i><i></i><i></i></span>
          <div class="bw-url"><${Icon} name="shield" size=${13} /><span class="bw-host">${host || (sess ? sess.company || 'Preparing' : 'Waiting for a job')}</span>
            ${sess && sess.title ? html`<span class="bw-title">${sess.title}</span>` : null}</div>
          ${showFrame ? html`<span class=${`live-pill ${youDrive ? 'you' : ''}`}><i></i>${youDrive ? 'You' : working ? 'Live' : 'Open'}</span>`
            : html`<span class="live-pill off"><i></i>${sess && WORKING.includes(status) ? 'Starting' : 'Offline'}</span>`}
        </div>
        <div class="bw-stage">
          <canvas ref=${canvas} tabindex="0" aria-label="Live browser view" class=${`${showFrame ? 'on' : ''} ${canType ? 'interactive' : ''}`}
            onMouseDown=${(e) => { canvas.current.focus(); }}
            onClick=${(e) => input({ type: 'mouse', action: 'click', button: 0, ...pos(e) })}
            onDblClick=${(e) => input({ type: 'mouse', action: 'dblclick', button: 0, ...pos(e) })}
            onWheel=${(e) => { if (canType) { e.preventDefault(); input({ type: 'wheel', deltaX: e.deltaX, deltaY: e.deltaY, ...pos(e) }); } }}
            onKeyDown=${(e) => { if (canType && !e.metaKey && !(e.ctrlKey && e.key !== 'v')) { e.preventDefault(); input({ type: 'keyboard', action: 'keyDown', key: e.key }); } }}
            onPaste=${(e) => { if (canType) { e.preventDefault(); input({ type: 'paste', text: e.clipboardData.getData('text') }); } }}></canvas>
          ${showFrame && youDrive ? html`<div class="control-banner"><${Icon} name="hand" size=${15} /> You're driving — click and type right here. Press “Give back” when done.</div>` : null}
          ${showFrame && !youDrive && working ? html`<div class="watch-banner"><${Icon} name="eye" size=${14} /> Watching the agent</div>` : null}
          ${!showFrame ? html`<div class="bw-idle">
            <div class="bw-illus" aria-hidden="true"><${Orb} size=${150} active=${WORKING.includes(status)} done=${status === 'applied'} />
              ${status === 'idle' ? html`<span class="bw-cursor"><svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 3l14 7-6 2-2 6z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg></span>` : null}</div>
            ${!sess ? html`<h2>The agent is <span class="serif">resting</span></h2>
              <p class="muted">Press Auto-apply on any job. You'll see every click and keystroke right here — no extra windows.</p>
              <${Button} variant="primary" onClick=${() => navigate('#/discover')}>Pick a job <${Icon} name="arrow" size=${16} /></${Button}>`
            : status === 'preparing' ? html`<h2>Getting your <span class="serif">documents</span> ready</h2><p class="muted">${sess.message}</p>`
            : status === 'launching' ? html`<h2>Opening a private <span class="serif">browser</span>…</h2><p class="muted">The live view appears as soon as the page loads.</p>`
            : status === 'applied' ? html`<h2>Application <span class="serif">sent</span> 🎉</h2><p class="muted">${sess.company} · ${sess.role}</p>`
            : html`<h2>${meta.label}</h2><p class="muted">${sess.live ? 'Waiting for the next frame…' : 'The browser is closed. Your steps are saved — press Continue to pick up from the last page.'}</p>`}
          </div>` : null}
        </div>
      </section>
      <aside class="pane card agent-panel" aria-label="Agent">
        <div class="ap-head">
          <div class="ap-top"><h2 class="ap-title">Auto-apply <span class="serif">agent</span></h2>
            <div class=${`ap-status tone-${meta.tone} ${WORKING.includes(status) ? 'is-working' : ''}`}><span class="ap-dot"></span>${meta.label}</div></div>
          ${sess ? html`<div class="ap-job"><${Monogram} name=${sess.company} size=${30} /><div class="grow"><div class="job-company">${sess.company}${sess.runs > 1 ? html` · run ${sess.runs}` : ''}</div>
            <strong>${sess.role}</strong></div>${sess.apply_url ? html`<a class="icon-btn" href=${safeUrl(sess.apply_url)} target="_blank" rel="noopener" title="Open the posting"><${Icon} name="external" size=${15} /></a>` : null}</div>
            <${PhaseStepper} sess=${sess} />` : html`<ol class="ap-guide"><li><span>1</span><div><strong>Pick a job</strong><small>Open any job in Discover and press Auto-apply</small></div></li>
              <li><span>2</span><div><strong>Documents first</strong><small>Resume (1 page), cover letter and CV are checked and written if missing</small></div></li>
              <li><span>3</span><div><strong>Watch it apply</strong><small>The browser shows here — stop or take over any time</small></div></li></ol>
              <div class="ap-tips"><span class="sec-title">Good to know</span>
                <div><${Icon} name="stop" size=${14} /><span><strong>Stop</strong> is instant — every step is saved</span></div>
                <div><${Icon} name="hand" size=${14} /><span><strong>Take over</strong> for a CAPTCHA, login or tricky field</span></div>
                <div><${Icon} name="play" size=${14} /><span><strong>Continue</strong> picks up from the last page, even after a restart</span></div>
                <div><${Icon} name="shield" size=${14} /><span>Nothing is invented — every document is fact-checked</span></div></div>`}
          ${sess && sess.message && WORKING.includes(status) ? html`<div class="ap-now" key=${sess.message}><${Spinner} size=${14} /><span>${sess.message}</span></div>` : null}
          ${sess && sess.notice ? html`<${Notice} tone=${status === 'failed' ? 'warning' : 'info'}>${sess.notice}</${Notice}>` : null}
          ${controls ? html`<div class="ap-controls">${controls}</div>` : null}
          ${!sess || ['applied', 'closed', 'failed', 'stopped'].includes(status) ? html`<${ApplyLink} busy=${busy === 'link'} compact=${!!sess} />` : null}
          ${waiting && status !== 'needs_you' ? html`<a class="ap-alert" href="#/interventions"><${Icon} name="alert" size=${15} /> ${waiting} application${waiting === 1 ? '' : 's'} waiting for you <${Icon} name="arrow" size=${14} /></a>` : null}
        </div>
        ${sess && sess.kit && Object.keys(sess.kit).length ? html`<div class="ap-sec"><span class="sec-title">Application kit</span><${KitList} kit=${sess.kit} /></div>` : null}
        ${sess ? html`<div class="ap-log-head"><span class="sec-title">What the agent did</span><span class="muted small">${steps.length} step${steps.length === 1 ? '' : 's'}</span></div>
        <${StepLog} steps=${steps} live=${status === 'running'} />` : null}
      </aside>
    </div></div>`;
}
