// Companies: the watchlist and the per-company monitors.
import { api } from '../lib/api.js';
import { getState, setSlice } from '../state/store.js';
import { toast, errorText, activity } from './core.js';
import { loadList } from './jobs.js';

// ---------------------------------------------------------------------------
// Watchlist (researched companies; their own job boards are checked every few hours)
// ---------------------------------------------------------------------------
let watchSeq = 0;
export async function loadWatchlist(scope = 'mine') {
  const seq = ++watchSeq;
  setSlice('watch', (w) => ({ ...w, status: w.data ? 'refreshing' : 'loading', error: null }));
  try {
    const data = await api.watchlist(scope);
    if (seq !== watchSeq) return;
    setSlice('watch', { status: 'ready', data, scope, stale: false, checking: !!(data.status && data.status.checking) });
  } catch (err) {
    if (seq !== watchSeq) return;
    setSlice('watch', { status: 'error', error: errorText(err) });
  }
}
/** Companies page: load once; after that only the Refresh button reloads (no automatic reloads). */
export function ensureWatchlist(scope = 'mine') {
  const w = getState().watch;
  if (!w.data || w.scope !== scope || w.status === 'error') loadWatchlist(scope);
}
export function ensureMonitors() {
  if (getState().monitors.status === 'idle') loadMonitors();
}
export async function refreshCompanies(scope = 'mine') {
  await Promise.all([loadWatchlist(scope), loadMonitors()]);
}
export async function checkWatchlistNow() {
  setSlice('watch', { checking: true });
  try {
    await api.checkWatchlist();
    toast('Checking your watchlist companies for new roles…', 'info');
  } catch (err) {
    setSlice('watch', { checking: false });
    toast(errorText(err), 'danger');
  }
}
// A background watchlist check streams the same events as a search; it gets its own live panel
// (Companies page + sidebar dot) instead of taking over the Discover screen.
export const WATCH_FEED_KEEP = 6;
export function onWatchRun(run) {
  setSlice('watch', (w) => ({ ...w, checking: ['queued', 'running'].includes(run.status), run,
    feed: w.run && w.run.id === run.id ? w.feed : (run.activity || []).slice(-WATCH_FEED_KEEP) }));
}
export function isWatchEvent(msg) {
  const w = getState().watch;
  return !!(msg.run_id && w.run && w.run.id === msg.run_id);
}
export function onWatchDone(d) {
  setSlice('watch', (w) => ({ ...w, checking: false, run: w.run ? { ...w.run, status: d.status || 'completed' } : null,
    data: w.data ? { ...w.data, status: d.status_info || w.data.status } : w.data }));
  if (d.status === 'completed') setSlice('watch', { stale: true });   // the Companies list updates when you press Refresh
  if (d.status === 'busy') { toast('A search is running for this profile — check again when it finishes.', 'info'); return; }
  if (d.status === 'already_checking') return;
  if (d.status === 'no_profile') { toast('Add your profile first — the watchlist is matched to it.', 'warning'); return; }
  if (d.status === 'no_watchlist') { toast('No watched companies in your cities yet. Add a company above, or add a covered city to your preferences.', 'info', 7000); return; }
  if (d.new_fits > 0) {
    toast(`${d.new_fits} new role${d.new_fits === 1 ? '' : 's'} at watchlist companies fit you — see the "New" tab. Apply early.`, 'success', 12000);
  } else if (d.status === 'completed') {
    activity(`Watchlist checked (${d.companies || 0} companies): no new roles that fit right now`, 'info', 'watch');
  }
  loadList();
}

// ---------------------------------------------------------------------------
// Companies you watch yourself — the Company Scout agent finds each careers site and its filters once
// ---------------------------------------------------------------------------
function upsertMonitor(m) {
  if (!m) return;
  setSlice('monitors', (s) => {
    const items = s.items.some((x) => x.id === m.id) ? s.items.map((x) => (x.id === m.id ? m : x)) : [m, ...s.items];
    return { ...s, items };
  });
}
function monitorBusy(id, on) {
  setSlice('monitors', (s) => ({ ...s, busy: { ...s.busy, [id]: on } }));
}
let monitorSeq = 0;
/** A profile switch: answers still on the way for the previous profile's companies are dropped. */
export function forgetCompanyRequests() { watchSeq++; monitorSeq++; }
export async function loadMonitors() {
  const seq = ++monitorSeq;
  setSlice('monitors', (s) => ({ ...s, status: s.items.length ? 'refreshing' : 'loading', error: null }));
  try {
    const res = await api.monitors();
    if (seq !== monitorSeq) return;
    setSlice('monitors', { status: 'ready', items: res.monitors || [] });
  } catch (err) {
    if (seq !== monitorSeq) return;
    setSlice('monitors', { status: 'error', error: errorText(err) });
  }
}
export async function addMonitor(company, location, keyword) {
  try {
    const res = await api.addMonitor({ company, location, keyword });
    upsertMonitor(res.monitor);
    toast(res.monitor.status === 'ready' ? `${company} is ready — it was scouted before`
      : `The Company Scout is finding ${company}'s careers site. This takes about a minute.`, 'info', 6000);
    return true;
  } catch (err) {
    toast(errorText(err), 'danger');
    return false;
  }
}
export async function checkMonitor(id) {
  monitorBusy(id, true);
  try {
    upsertMonitor((await api.checkMonitor(id)).monitor);
  } catch (err) {
    toast(errorText(err), 'danger');
  } finally {
    monitorBusy(id, false);
  }
}
export async function rescoutMonitor(id) {
  try {
    upsertMonitor((await api.rescoutMonitor(id)).monitor);
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}
export async function removeMonitor(id) {
  try {
    await api.deleteMonitor(id);
    setSlice('monitors', (s) => ({ ...s, items: s.items.filter((x) => x.id !== id) }));
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}
export function onMonitorUpdated(m) {
  const before = getState().monitors.items.find((x) => x.id === m.id);
  upsertMonitor(m);
  if (before && before.status !== m.status && m.status === 'ready' && before.status === 'scouting') {
    toast(`${m.company}: ${m.message}`, 'success', 8000);
  } else if (before && before.status !== m.status && m.status === 'failed') {
    toast(`${m.company}: ${m.error || 'scouting failed'}`, 'danger', 9000);
  }
}
