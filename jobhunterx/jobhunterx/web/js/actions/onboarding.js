// One-time onboarding: the remembered step and which phase the app opens in.
import { getState, setSlice } from '../state/store.js';
import { withTransition } from './core.js';
import { startSearch } from './search.js';

// ---------------------------------------------------------------------------
// App lifecycle & one-time onboarding
// ---------------------------------------------------------------------------
// The step is remembered so a reload in the middle of setup resumes where the user was.
const ONB_KEY = 'jhx-onboarding';
const ONB_STEPS = ['upload', 'review', 'prefs', 'pay', 'launch'];
function readOnb() { try { return localStorage.getItem(ONB_KEY); } catch { return null; } }
export function writeOnb(v) { try { if (v) localStorage.setItem(ONB_KEY, v); else localStorage.removeItem(ONB_KEY); } catch { /* ignore */ } }

export function setOnboardingStep(step) {
  if (!ONB_STEPS.includes(step)) return;
  const cur = getState().onboarding.step;
  writeOnb(step);
  setSlice('onboarding', { step, dir: ONB_STEPS.indexOf(step) >= ONB_STEPS.indexOf(cur) ? 1 : -1 });
}
/** Leave setup. With a request, the first search starts immediately. */
export function finishOnboarding({ search = null, to = '#/discover' } = {}) {
  writeOnb(null);
  withTransition(() => {
    setSlice('app', { phase: 'ready' });
    if (window.location.hash !== to) window.location.hash = to;
  });
  if (search) startSearch(search);
}
export function decidePhase() {
  const p = getState().profile;
  if (p.status === 'error' && !p.envelope) { setSlice('app', { phase: 'error', error: p.error }); return; }
  const hasProfile = !!(p.envelope && p.envelope.profile);
  const pending = readOnb();
  if (!hasProfile) {
    setSlice('onboarding', { step: 'upload', dir: 1 });
    setSlice('app', { phase: 'onboarding', error: null });
  } else if (pending && pending !== 'upload' && ONB_STEPS.includes(pending)) {
    setSlice('onboarding', { step: pending, dir: 1 });
    setSlice('app', { phase: 'onboarding', error: null });
  } else {
    setSlice('app', { phase: 'ready', error: null });
  }
}
