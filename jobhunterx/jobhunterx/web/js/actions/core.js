// Shared action helpers: motion / view transitions, toasts, confirm, activity log, routing, theme, the jobs cache.
import { api, ApiError } from '../lib/api.js';
import { getState, setState, setSlice, parseHash } from '../state/store.js';
import { matchesList, sortIds, SUMMARY_SAFE_FIELDS } from '../state/domain.js';

const prefersReducedMotion = () => {
  const m = document.documentElement.dataset.motion;
  if (m === 'reduced') return true;
  if (m === 'full') return false;
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};
export function setMotion(motion) {
  setState((s) => ({ ...s, motion }));
  try { localStorage.setItem('jhx-motion', motion); } catch { /* ignore */ }
}
/** Run a state change inside a View Transition when the browser supports it (pure enhancement). */
export function withTransition(apply) {
  if (!document.startViewTransition || prefersReducedMotion() || document.hidden) { apply(); return; }
  // A change made while a transition runs (e.g. the hash update right after leaving onboarding) joins it
  // instead of starting a second one, which would cancel the first.
  if (activeTransition) { apply(); return; }
  // Preact renders on a microtask after the store changes; resolve after it so the new DOM is captured.
  const t = document.startViewTransition(() => { apply(); return new Promise((r) => setTimeout(r, 0)); });
  activeTransition = t;
  t.ready.catch(() => { /* skipped transitions are fine: the state change was still applied */ });
  t.finished.catch(() => {}).finally(() => { if (activeTransition === t) activeTransition = null; });
}
let activeTransition = null;

// ---------------------------------------------------------------------------
// Toasts, confirm, activity
// ---------------------------------------------------------------------------
let toastSeq = 0;
export async function copyText(text, what = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} — paste it anywhere.`, 'success', 2500);
  } catch {
    toast('Could not copy — select the text and copy it yourself.', 'warning');
  }
}
export function toast(message, tone = 'info', ms = 4500) {
  const id = ++toastSeq;
  setState((s) => ({ ...s, toasts: [...s.toasts, { id, message, tone, ms }].slice(-4) }));
  setTimeout(() => dismissToast(id), ms);
}
export function dismissToast(id) {
  setState((s) => ({ ...s, toasts: s.toasts.filter((t) => t.id !== id) }));
}
export function errorText(err) {
  if (err instanceof ApiError) return err.message;
  return (err && err.message) || 'Something went wrong.';
}
/** Take it before a request; the returned check is true when the profile was switched meanwhile (the answer is then not for this screen). */
export function profileGuard() {
  const who = getState().people.active;
  return () => getState().people.active !== who;
}
export function confirmAction(opts) {
  closeConfirm(false);          // a second question replaces an open one: answer the first, so its caller does not wait forever
  return new Promise((resolve) => setState((s) => ({ ...s, confirm: { ...opts, resolve } })));
}
export function closeConfirm(result) {
  const c = getState().confirm;
  setState((s) => ({ ...s, confirm: null }));
  if (c) c.resolve(result);
}
export function activity(message, level = 'info', source = 'app') {
  setState((s) => ({ ...s, activity: [{ id: Date.now() + Math.random(), ts: new Date().toISOString(), message, level, source }, ...s.activity].slice(0, 200) }));
}

// ---------------------------------------------------------------------------
// Routing & theme
// ---------------------------------------------------------------------------
export function navigate(hash) {
  if (window.location.hash !== hash) window.location.hash = hash;
  else setSlice('route', parseHash());
}
export function setTheme(theme) {
  setState((s) => ({ ...s, theme }));
  try { localStorage.setItem('jhx-theme', theme); } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Jobs cache helpers
// ---------------------------------------------------------------------------
export function upsertJobs(summaries) {
  setState((s) => {
    const byId = { ...s.jobs.byId };
    const details = { ...s.details };
    for (const j of summaries) {
      byId[j.id] = { ...(byId[j.id] || {}), ...j };
      const d = details[j.id];
      if (d && d.job) {
        const merged = { ...d.job };
        for (const f of SUMMARY_SAFE_FIELDS) if (f in j) merged[f] = j[f];
        details[j.id] = { ...d, job: merged };
      }
    }
    return { ...s, jobs: { byId }, details };
  });
}
export function reconcileListMembership(job) {
  setState((s) => {
    const list = s.list;
    if (list.status !== 'ready' && list.status !== 'loading') return s;
    // A job already shown in a run's list stays there when a newer search finds it again (its run_id moves on, but
    // it still belongs to that run: the server keeps every run a job was found in).
    const inRunScope = list.scope !== 'run' || job.run_id === list.runId || list.ids.includes(job.id);
    const should = inRunScope && matchesList(job, list);
    const has = list.ids.includes(job.id);
    if (should === has) {
      return has ? { ...s, list: { ...list, ids: sortIds(list.ids, s.jobs.byId, list.sort, list.view) } } : s;
    }
    const ids = should ? sortIds([...list.ids, job.id], s.jobs.byId, list.sort, list.view) : list.ids.filter((x) => x !== job.id);
    // it belongs below the pages loaded so far: it comes with its page (added here, the next page would skip one job)
    if (should && list.hasMore && ids[ids.length - 1] === job.id) return s;
    return { ...s, list: { ...list, ids } };
  });
}
export function removeJobs(ids) {
  setState((s) => {
    const byId = { ...s.jobs.byId };
    const details = { ...s.details };
    ids.forEach((id) => { delete byId[id]; delete details[id]; });
    return { ...s, jobs: { byId }, details, list: { ...s.list, ids: s.list.ids.filter((x) => !ids.includes(x)) },
      tracker: { ...s.tracker, ids: s.tracker.ids.filter((x) => !ids.includes(x)) } };
  });
  const route = getState().route;
  if (route.jobId && ids.includes(route.jobId)) navigate(`#/${route.page}`);      // the open job is gone (also when another tab removed it)
}

// ---------------------------------------------------------------------------
// Roles (prod mode) and server meta
// ---------------------------------------------------------------------------
export const isRestricted = () => { const a = getState().auth; return !!(a.enabled && a.user && !a.user.is_admin); };
export const isAdmin = () => { const a = getState().auth; return !a.enabled || !!(a.user && a.user.is_admin); };

export function refreshMeta() {
  return api.meta().then((m) => setSlice('meta', { status: 'ready', data: m })).catch(() => {});
}
