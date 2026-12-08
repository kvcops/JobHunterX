// Loaders and progress illustrations.
import { html, useState, useEffect } from '../../lib/preact.js';
import { Icon } from './icons.js';

// ---------------------------------------------------------------------------- loaders & illustrations
/** The signature loader: an orange core with breathing halos and orbiting satellites. */
export function Orb({ size = 160, active = true, done = false }) {
  return html`<div class=${`orb ${active ? 'is-active' : ''} ${done ? 'is-done' : ''}`} style=${{ '--s': `${size}px` }} aria-hidden="true">
    <span class="orb-wave"></span><span class="orb-wave w2"></span><span class="orb-wave w3"></span>
    <span class="orb-ring r1"><i></i></span><span class="orb-ring r2"><i></i></span><span class="orb-ring r3"><i></i></span>
    <span class="orb-core">${done ? html`<${Icon} name="check" size=${Math.round(size / 6)} />` : null}</span>
  </div>`;
}

/** A sheet of paper being read: a scanning beam sweeps while lines fill in. */
export function ScanDoc() {
  return html`<div class="scan-doc" aria-hidden="true">
    <div class="scan-sheet">
      <i class="l-title"></i><i class="l-sub"></i><i></i><i class="s"></i><i></i><i class="m"></i><i class="s"></i><i></i><i class="m"></i>
      <span class="scan-beam"></span>
    </div>
    <span class="scan-chip c1">Experience</span><span class="scan-chip c2">Skills</span><span class="scan-chip c3">Projects</span>
  </div>`;
}

/** Real time since `since` (ms epoch), ticking every second — honest feedback while a single long call runs. */
export function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const sec = Math.max(0, Math.round((now - (since || now)) / 1000));
  return html`<span class="elapsed">${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}</span>`;
}

/** Resume reading stages as the server reports them (`profile.upload` events). */
export const UPLOAD_STAGES = [
  ['sending', 'Uploading the PDF'], ['extracting', 'Reading roles, dates, skills and projects'], ['understanding', 'Working out your career tracks'],
];
export function uploadStageLabel(stage) {
  const hit = UPLOAD_STAGES.find(([k]) => k === (stage === 'received' ? 'extracting' : stage));
  return hit ? hit[1] : 'Reading your resume';
}
