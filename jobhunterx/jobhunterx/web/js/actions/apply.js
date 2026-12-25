// Auto-apply: the browser agent's session and the interventions that wait for the user.
import { api } from '../lib/api.js';
import { getState, setSlice, setPending } from '../state/store.js';
import { toast, errorText, confirmAction, navigate, profileGuard } from './core.js';
import { loadTracker } from './jobs.js';

export async function autoApply(jobId) {
  if (getState().pending.apply[jobId]) return;
  const cur = getState().browser.session;
  if (cur && cur.job_id === jobId && ['needs_you', 'stopped'].includes(cur.status)) {
    navigate('#/browser');
    return;
  }
  const br = (getState().meta.data || {}).browser;
  if (br && !br.ready) {                 // signed up themselves and no Browser Use key yet: explain instead of failing
    if (await confirmAction({
      title: 'Add your Browser Use key first',
      body: 'On this server, auto-apply runs in your own Browser Use cloud browser (not on the server). Get a free key at cloud.browser-use.com — new accounts get free browser time — then paste it in Settings → Web search & browser.',
      confirm: 'Open Settings',
    })) navigate('#/settings/search');
    return;
  }
  if (!(await confirmAction({
    title: 'Apply with the browser agent?',
    body: 'First we check your resume, cover letter and CV for this job and write any that are missing (resume on one page). Then the agent opens the application right inside the Auto-apply tab — you can watch, stop, or take over any time.',
    confirm: 'Check documents & start',
  }))) return;
  setPending('apply', jobId, true);
  const switched = profileGuard();
  try {
    const { session } = await api.applyJob(jobId);
    if (switched()) return;
    if (session) setSlice('browser', { status: 'ready', session, error: null });
    navigate('#/browser');
  } catch (err) {
    toast(errorText(err), 'danger');
  } finally {
    if (!switched()) setPending('apply', jobId, false);
  }
}

/** Apply to a job found anywhere (a link to the company's posting): it becomes one of your jobs, then the agent
 *  applies as for any other. Returns true when the agent started. */
export async function applyLink(body) {
  const br = (getState().meta.data || {}).browser;
  if (br && !br.ready) {
    toast('Add your Browser Use key in Settings → Web search & browser first.', 'warning');
    navigate('#/settings/search');
    return false;
  }
  setSlice('browser', { busy: 'link' });
  try {
    const { session } = await api.applyLink(body);
    if (session) setSlice('browser', { status: 'ready', session, error: null });
    loadTracker();
    return true;
  } catch (err) {
    toast(errorText(err), 'danger');
    return false;
  } finally {
    setSlice('browser', { busy: '' });
  }
}

// ---------------------------------------------------------------------------
// Browser agent & interventions
// ---------------------------------------------------------------------------
let ivSeq = 0;      // a late answer for the previous profile never lands in the new one
export async function loadInterventions() {
  const seq = ++ivSeq;
  setSlice('interventions', (v) => ({ ...v, status: v.items.length ? 'refreshing' : 'loading', error: null }));
  try {
    const { interventions } = await api.interventions();
    if (seq !== ivSeq) return;
    setSlice('interventions', { status: 'ready', items: interventions });
  } catch (err) {
    if (seq !== ivSeq) return;
    setSlice('interventions', { status: 'error', error: errorText(err) });
  }
}
// An intervention stays listed until the application is really finished: submitted (by the agent or
// marked done by you) or dismissed. Taking over or continuing keeps it here.
export async function continueIntervention(item) {
  try {
    const { session } = await api.applyAction(item.job_id, 'continue');
    if (session) setSlice('browser', { status: 'ready', session });
    navigate('#/browser');
  } catch (err) { toast(errorText(err), 'danger'); }
  loadInterventions();
}
export async function markInterventionApplied(item) {
  try {
    const { session } = await api.applyAction(item.job_id, 'done');
    if (session) setSlice('browser', { status: 'ready', session });
    toast('Marked as applied 🎉', 'success');
  } catch (err) { toast(errorText(err), 'danger'); }
  loadInterventions();
}
export async function skipIntervention(item) {
  try {
    await api.resolveIntervention(item.id, 'skipped');
    toast('Dismissed — it no longer waits for you.', 'info');
  } catch (err) { toast(errorText(err), 'danger'); }
  loadInterventions();
}
export async function focusIntervention(item) {
  try {
    const { session } = await api.applyAction(item.job_id, 'take-over');
    if (session) setSlice('browser', { status: 'ready', session });
  } catch { /* the browser may be closed; the Auto-apply tab still shows the saved run */ }
  navigate('#/browser');
}
let applySeq = 0;
/** A profile switch: interventions / apply-session answers still on the way for the previous profile are dropped. */
export function forgetApplyRequests() { ivSeq++; applySeq++; }
export async function loadApplySession() {
  const seq = ++applySeq;
  setSlice('browser', (b) => ({ ...b, status: b.session ? 'refreshing' : 'loading', error: null }));
  try {
    const { session } = await api.applyCurrent();
    if (seq !== applySeq) return;
    setSlice('browser', { status: 'ready', session: session || null });
  } catch (err) {
    if (seq !== applySeq) return;
    setSlice('browser', { status: 'error', error: errorText(err) });
  }
}
const APPLY_DONE_TEXT = { stop: null, 'take-over': 'You have control — click and type right in the view.', release: 'Handed back to the agent.',
  continue: 'Continuing from where it stopped…', close: 'Browser closed.', done: 'Marked as applied 🎉' };
export async function applyControl(action) {
  const s = getState().browser.session;
  if (!s || getState().browser.busy) return;
  setSlice('browser', { busy: action });
  try {
    const { session } = await api.applyAction(s.job_id, action);
    if (session) setSlice('browser', { session });
    if (APPLY_DONE_TEXT[action]) toast(APPLY_DONE_TEXT[action], action === 'done' ? 'success' : 'info');
    if (action === 'continue' || action === 'done') loadInterventions();
  } catch (err) {
    toast(errorText(err), 'danger');
  } finally {
    setSlice('browser', { busy: '' });
  }
}
export function onApplySession(session) {
  if (!session) return;
  const s = getState();
  if (session.person_id && s.people.active && session.person_id !== s.people.active) return;
  const prev = s.browser.session;
  setSlice('browser', { status: 'ready', session });
  const changed = !prev || prev.job_id !== session.job_id || prev.status !== session.status;
  if (!changed) return;
  loadInterventions();                         // keep the Interventions list in step with every status change
  if (session.status === 'applied') toast(`Applied to ${session.company || 'the job'} 🎉`, 'success', 7000);
  if (session.status === 'needs_you') toast(session.notice || 'The agent needs your help.', 'warning', 8000);
  if (session.status === 'failed') toast(session.notice || 'The agent could not finish.', 'danger', 8000);
}
export function handleBrowserEvent(ev) {
  // Step-by-step progress now arrives as `apply.session`; only the "needs you" nudge is still a browser event.
  if (ev && ev.event_type === 'hitl_request') loadInterventions();
}
