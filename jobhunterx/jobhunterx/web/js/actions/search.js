// Search runs: start, cancel, the live feed.
import { api } from '../lib/api.js';
import { getState, setSlice } from '../state/store.js';
import { errorText, activity, profileGuard } from './core.js';
import { setList } from './jobs.js';
import { onWatchRun } from './companies.js';

// ---------------------------------------------------------------------------
// Search runs
// ---------------------------------------------------------------------------
const FEED_KEEP = 150;
/** Merge activity lines (by increasing id) into the feed of `runId`; a new run starts a fresh feed. */
export function mergeFeed(runId, items) {
  if (!items || !items.length) return;
  setSlice('search', (sr) => {
    const base = sr.feed.runId === runId ? sr.feed.items : [];
    const last = base.length ? base[base.length - 1].id : 0;
    const add = items.filter((x) => x.id > last);
    if (!add.length && sr.feed.runId === runId) return sr;
    return { ...sr, feed: { runId, items: [...base, ...add].slice(-FEED_KEEP) } };
  });
}
export async function startSearch(req) {
  const s = getState().search;
  if (s.starting) return;
  const switched = profileGuard();
  setSlice('search', { starting: true, startError: null, lastRequest: req });
  try {
    const { run } = await api.startSearch(req);
    if (switched()) return;
    setSlice('search', { starting: false, activeRunId: run.id, run, streamedIds: [], feed: { runId: run.id, items: run.activity || [] } });
    // Keep showing every job you already have: a new search ADDS to the list (new ones are marked as they stream in).
    // Switching to "latest search only" here made all earlier results look deleted until the run found something.
    if (getState().list.scope === 'run') setList({ scope: 'all' });
    activity(`Search started (${run.id.slice(0, 8)})`, 'info', 'search');
    loadCurrentRun();       // events sent before this answer arrived were dropped (a search can fail at once)
  } catch (err) {
    if (!switched()) setSlice('search', { starting: false, startError: errorText(err) });
  }
}
export async function cancelSearch() {
  const { activeRunId, cancelling } = getState().search;
  if (!activeRunId || cancelling) return;
  setSlice('search', { cancelling: true, cancelError: null });
  try {
    const { run } = await api.cancelSearch(activeRunId);
    if (getState().search.activeRunId === run.id) setSlice('search', { run });
  } catch (err) {
    setSlice('search', { cancelError: errorText(err) });
  } finally {
    setSlice('search', { cancelling: false });
  }
}
const isRunning = (run) => !!run && ['queued', 'running'].includes(run.status);
/** Show `run` as the current search; another run than the one on screen starts with an empty "new this search" list. */
export function showRun(run) {
  setSlice('search', (sr) => ({ ...sr, activeRunId: run.id, run, streamedIds: sr.activeRunId === run.id ? sr.streamedIds : [] }));
  mergeFeed(run.id, run.activity);
  // "latest search only" was on for the previous search: that is not the latest one any more
  const { scope, runId } = getState().list;
  if (scope === 'run' && runId !== run.id) setList({ scope: 'all' });
}
export async function loadCurrentRun() {
  const switched = profileGuard();
  try {
    const { run } = await api.currentSearch();
    if (switched()) return;
    if (run && run.mode === 'watch') {          // a background watchlist check is not the user's search
      if (isRunning(run)) onWatchRun(run);
    } else if (run) showRun(run);
    // Runs still shown as running that the server no longer calls current (it restarted, or a newer run began):
    // without this the page would say "searching" forever.
    for (const [shown, show] of [[getState().search.run, showRun], [getState().watch.run, onWatchRun]]) {
      if (!isRunning(shown) || (run && run.id === shown.id && isRunning(run))) continue;
      const now = await api.getSearch(shown.id).then((r) => r.run, (err) => (err.status === 404
        ? { ...shown, status: 'failed', error: 'The server restarted before this search finished.' } : null));
      if (switched()) return;
      if (now) show(now);
    }
  } catch { /* non-fatal */ }
}
