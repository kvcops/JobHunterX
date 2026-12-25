// Session: first-run setup, opening / switching / creating profiles, the admin start screen.
import { api } from '../lib/api.js';
import { getState, setState, setSlice, initialState } from '../state/store.js';
import { withTransition, toast, errorText, confirmAction, navigate } from './core.js';
import { writeOnb, decidePhase } from './onboarding.js';
import { loadProfile, forgetProfileRequest, readPicked, writePicked, loadPeople } from './profile.js';
import { loadCurrentRun } from './search.js';
import { forgetCompanyRequests } from './companies.js';
import { loadList, loadTracker, forgetJobRequests, restoreFilters } from './jobs.js';
import { forgetDocRequests, loadDocuments } from './documents.js';
import { loadInterventions, forgetApplyRequests, loadApplySession } from './apply.js';
import { loadUsers } from './settings.js';

export async function retryBoot() {
  setSlice('app', { phase: 'booting', error: null });
  // The first start may have failed before it knew whether this server needs a login: start again from the top.
  try { await api.me(); window.location.reload(); } catch (err) { setSlice('app', { phase: 'error', error: errorText(err) }); }
}

/** Forget everything that belongs to the previous person (jobs, runs, documents…). */
function resetPersonState() {
  const fresh = initialState();
  forgetProfileRequest(); forgetDocRequests(); forgetApplyRequests(); forgetJobRequests(); forgetCompanyRequests();
  setState((s) => ({
    ...s,
    profile: fresh.profile, search: fresh.search, jobs: fresh.jobs, details: fresh.details, list: fresh.list,
    pending: fresh.pending, gen: fresh.gen, docs: fresh.docs, docDetails: fresh.docDetails, tracker: fresh.tracker,
    watch: fresh.watch, monitors: fresh.monitors,   // the Companies page loads again for the new profile
    browser: fresh.browser, interventions: fresh.interventions,   // the previous profile's application is not this one's
    activity: fresh.activity,
  }));
  // an open job of the previous profile does not exist in this one: go to the page itself
  const route = getState().route;
  if (route.jobId) navigate(`#/${route.page}`);
}

async function loadSessionData() {
  await Promise.all([loadProfile(), loadCurrentRun()]);
  decidePhase();
  restoreFilters();
  loadList();   // always every job you have; a running search adds to it (see actions/search.js)
  loadDocuments();
  loadInterventions();            // the nav badge counts this profile's own, right after a switch
  loadApplySession();
  if (getState().route.page === 'tracker') loadTracker();
}

// ---------------------------------------------------------------------------
// First-run setup: without an AI key nothing works, so it is asked for before anything else
// ---------------------------------------------------------------------------
async function loadSetup() {
  const data = await api.setup();
  setSlice('setup', { data, error: null });
  return data;
}
export async function testSetupKey(provider, key) {
  setSlice('setup', (s) => ({ ...s, tests: { ...s.tests, [provider]: { busy: true } } }));
  try {
    const res = await api.testKey(provider, key);
    setSlice('setup', (s) => ({ ...s, tests: { ...s.tests, [provider]: { busy: false, ok: res.ok, message: res.message } } }));
  } catch (err) {
    setSlice('setup', (s) => ({ ...s, tests: { ...s.tests, [provider]: { busy: false, ok: false, message: errorText(err) } } }));
  }
}
export async function saveSetupKeys(keys) {
  setSlice('setup', { saving: true, error: null });
  try {
    if (Object.keys(keys).length) await api.postSettings(keys);
    const data = await loadSetup();
    setSlice('setup', { saving: false });
    if (!data.llm_ready) { setSlice('setup', { error: 'No working AI key yet — paste at least one AI key.' }); return; }
    toast('Keys saved. Next: your resume.', 'success');
    setSlice('app', { phase: 'booting' });
    await startSession();
  } catch (err) {
    setSlice('setup', { saving: false, error: errorText(err) });
  }
}

export async function startFree(keys = {}) {
  setSlice('setup', { saving: true, error: null });
  try {
    if (Object.keys(keys).length) await api.postSettings(keys);
    await api.setupFree();
    await loadSetup();
    setSlice('setup', { saving: false });
    toast('Using free Kilo and LLM7 models. Next: your resume.', 'success');
    setSlice('app', { phase: 'booting' });
    await startSession();
  } catch (err) {
    setSlice('setup', { saving: false, error: errorText(err) });
  }
}

export async function startSession() {
  // prod mode: the admin first chooses between managing users and their own profile (once per browser tab)
  if (isAdminLogin() && readAdminGo() !== 'profile') { setSlice('app', { phase: 'admin', error: null }); return; }
  try {
    const setup = await loadSetup();
    if (!setup.llm_ready) { setSlice('app', { phase: 'setup', error: null }); return; }
  } catch (err) {
    setSlice('app', { phase: 'error', error: errorText(err) });
    return;
  }
  let people;
  try {
    ({ people } = await loadPeople());
  } catch (err) {
    setSlice('app', { phase: 'error', error: errorText(err) });
    return;
  }
  if (!people.length) {                     // first run ever: straight to setup
    setSlice('profile', { status: 'ready', envelope: { profile: null, snapshot: null, profile_hash: null } });
    decidePhase();
    return;
  }
  const active = getState().people.active;
  if (!readPicked() || readPicked() !== active) {   // returning user: ask which profile to open
    setSlice('app', { phase: 'pick', error: null });
    return;
  }
  await loadSessionData();
}

export async function choosePerson(id) {
  if (getState().people.switching) return;
  setSlice('people', { switching: id });
  try {
    if (getState().people.active !== id) await api.activatePerson(id);
    writePicked(id);
    setSlice('people', { active: id });
    resetPersonState();
    setSlice('app', { phase: 'booting' });   // set synchronously: a deferred transition could land after 'ready'
    await loadSessionData();
    loadPeople();
  } catch (err) {
    toast(errorText(err), 'danger');
  } finally {
    setSlice('people', { switching: null });
  }
}

/** Back to "Who's searching?" — e.g. from onboarding, to switch, add or delete a profile. */
export async function openPicker() {
  try { await loadPeople(); } catch { /* the picker shows what it has */ }
  withTransition(() => setSlice('app', { phase: 'pick', error: null }));
}

export async function createPerson(name = '') {
  try {
    const { active, people } = await api.createPerson(name || 'New profile');
    writePicked(active);
    writeOnb('upload');
    setSlice('people', { items: people, active });
    resetPersonState();
    setSlice('profile', { status: 'ready', envelope: { profile: null, snapshot: null, profile_hash: null } });
    withTransition(() => { setSlice('onboarding', { step: 'upload', dir: 1 }); setSlice('app', { phase: 'onboarding' }); });
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}

export async function renamePerson(id, name) {
  try {
    const { people } = await api.renamePerson(id, name);
    setSlice('people', { items: people });
  } catch (err) { toast(errorText(err), 'danger'); }
}

export async function deletePerson(id) {
  const person = getState().people.items.find((p) => p.id === id);
  if (!(await confirmAction({ title: `Delete “${person ? person.name : 'this profile'}”?`,
    body: 'Its resume, jobs, tracker and documents are deleted. Other profiles are not affected.', confirm: 'Delete profile', tone: 'danger', typeToConfirm: 'DELETE' }))) return;
  const wasActive = getState().people.active === id;
  try {
    const { people, active } = await api.deletePerson(id);
    setSlice('people', { items: people, active });
    toast('Profile deleted.', 'success');
    if (wasActive) {
      writePicked(null);
      resetPersonState();
      await startSession();
    }
  } catch (err) { toast(errorText(err), 'danger'); }
}

// ---------------------------------------------------------------------------
// Admin start screen (prod mode): manage users, or open my own profile
// ---------------------------------------------------------------------------
const ADMIN_GO = 'jhx-admin-go';
function readAdminGo() { try { return sessionStorage.getItem(ADMIN_GO); } catch { return null; } }
const isAdminLogin = () => { const a = getState().auth; return !!(a.enabled && a.user && a.user.is_admin); };
export async function adminChoose(choice) {
  if (choice === 'users') {
    setSlice('app', { phase: 'admin-users', error: null });
    loadUsers();
    return;
  }
  try { sessionStorage.setItem(ADMIN_GO, 'profile'); } catch { /* storage off: asked again after a reload */ }
  setSlice('app', { phase: 'booting', error: null });
  await startSession();
}
