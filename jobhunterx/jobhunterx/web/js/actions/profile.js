// Profiles: the list of people on this install, the active profile, resume upload.
import { api, isAbortError } from '../lib/api.js';
import { getState, setSlice } from '../state/store.js';
import { toast, errorText } from './core.js';
import { setOnboardingStep } from './onboarding.js';

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
let profileCtrl = null;
export async function loadProfile() {
  profileCtrl?.abort();
  profileCtrl = new AbortController();
  setSlice('profile', { status: getState().profile.envelope ? 'refreshing' : 'loading', error: null });
  try {
    const env = await api.getProfile({ signal: profileCtrl.signal, timeout: 90_000 });
    setSlice('profile', { status: 'ready', envelope: env });
  } catch (err) {
    if (isAbortError(err)) return;
    setSlice('profile', { status: 'error', error: errorText(err) });
  }
}
/** A profile switch: a late answer for the previous profile must not fill the new one. */
export function forgetProfileRequest() { profileCtrl?.abort(); }
let uploadPoll = null;
function finishUpload(up, result) {
  clearInterval(uploadPoll); uploadPoll = null;
  const cur = getState().profile.upload;
  if (cur.id !== up.id || cur.status !== 'uploading') return;  // a newer upload replaced it, or the event and the poll both arrived
  if (up.status === 'failed') {
    setSlice('profile', (p) => ({ ...p, upload: { ...p.upload, status: 'error', stage: 'failed', error: up.error || 'Could not read the resume.' } }));
    return;
  }
  const { extraction, ...env } = result || {};
  setSlice('profile', (p) => ({ ...p, status: 'ready', envelope: result ? env : p.envelope,
    upload: { ...p.upload, status: 'done', stage: 'done', error: null, extraction: extraction || null } }));
  loadPeople();
  const partial = extraction && extraction.status === 'partial';
  if (getState().app.phase === 'onboarding') setOnboardingStep('review');
  toast(partial ? 'Resume read — please review the highlighted gaps.' : 'Resume read successfully.', partial ? 'warning' : 'success');
}
/** Background upload: the server answers at once and streams stages; we also poll in case a WS event is missed. */
export async function uploadResume(file) {
  if (!file) return;
  if (getState().profile.upload.status === 'uploading') return;
  setSlice('profile', (p) => ({ ...p, upload: { status: 'uploading', stage: 'sending', id: null, error: null, extraction: null, fileName: file.name, startedAt: Date.now() } }));
  try {
    const { upload } = await api.uploadProfile(file);
    setSlice('profile', (p) => ({ ...p, upload: { ...p.upload, id: upload.id, stage: upload.stage } }));
    clearInterval(uploadPoll);
    uploadPoll = setInterval(async () => {
      const cur = getState().profile.upload;
      if (cur.id !== upload.id || cur.status !== 'uploading') { clearInterval(uploadPoll); return; }
      try {
        const res = await api.uploadStatus(upload.id);
        onUploadEvent(res.upload, res.result);
      } catch (err) {         // 404 = the server restarted and forgot it; anything else is transient, keep polling
        if (err.status === 404) finishUpload({ ...upload, status: 'failed', error: 'The server restarted while reading your resume. Please upload it again.' });
      }
    }, 5000);
  } catch (err) {
    setSlice('profile', (p) => ({ ...p, upload: { ...p.upload, status: 'error', stage: 'failed', error: errorText(err) } }));
  }
}
export function onUploadEvent(up, result) {
  const cur = getState().profile.upload;
  if (!up || cur.id !== up.id || cur.status !== 'uploading') return;
  if (up.status === 'done' || up.status === 'failed') {
    if (up.status === 'done' && !result) {   // WS event carries no payload: fetch the result once
      api.uploadStatus(up.id).then((r) => finishUpload(r.upload, r.result)).catch(() => finishUpload(up, null));
      return;
    }
    finishUpload(up, result);
  } else {
    setSlice('profile', (p) => ({ ...p, upload: { ...p.upload, stage: up.stage } }));
  }
}

export async function saveProfile(profile, { quiet = false } = {}) {
  if (getState().profile.saving) return false;
  setSlice('profile', { saving: true, saveError: null, saveDetails: [] });
  try {
    const env = await api.putProfile(profile, { timeout: 90_000 });
    setSlice('profile', { saving: false, status: 'ready', envelope: env });
    if (!quiet) toast('Profile saved. Matches will refresh on the next search or rescore.', 'success');
    return true;
  } catch (err) {
    setSlice('profile', { saving: false, saveError: errorText(err), saveDetails: (err.details || []).map((d) => d.msg ? `${(d.loc || []).slice(1).join('.')}: ${d.msg}` : String(d)) });
    return false;
  }
}

// ---------------------------------------------------------------------------
// People (switchable profiles) and which one this tab opened
// ---------------------------------------------------------------------------
const PICK_KEY = 'jhx-picked';   // per browser session: which profile the user chose
export function readPicked() { try { return sessionStorage.getItem(PICK_KEY); } catch { return null; } }
export function writePicked(id) { try { if (id) sessionStorage.setItem(PICK_KEY, id); else sessionStorage.removeItem(PICK_KEY); } catch { /* ignore */ } }

export async function loadPeople() {
  setSlice('people', (p) => ({ ...p, status: p.items.length ? 'refreshing' : 'loading', error: null }));
  try {
    const { people, active } = await api.people();
    setSlice('people', { status: 'ready', items: people, active });
    return { people, active };
  } catch (err) {
    setSlice('people', { status: 'error', error: errorText(err) });
    throw err;
  }
}
