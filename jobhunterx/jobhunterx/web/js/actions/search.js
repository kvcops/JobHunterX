// Search runs: start, cancel, the live feed.
import { api } from '../lib/api.js';
import { getState, setSlice } from '../state/store.js';
import { errorText, activity } from './core.js';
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
  setSlice('search', { starting: true, startError: null, lastRequest: req });
  try {
    const { run } = await api.startSearch(req);
    setSlice('search', { starting: false, activeRunId: run.id, run, streamedIds: [], feed: { runId: run.id, items: run.activity || [] } });
    // Keep showing every job you already have: a new search ADDS to the list (new ones are marked as they stream in).
    // Switching to "latest search only" here made all earlier results look deleted until the run found something.
    if (getState().list.scope === 'run') setList({ scope: 'all' });
    activity(`Search started (${run.id.slice(0, 8)})`, 'info', 'search');
  } catch (err) {
    setSlice('search', { starting: false, startError: errorText(err) });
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
export async function loadCurrentRun() {
  try {
    const { run } = await api.currentSearch();
    if (!run) return;
    if (run.mode === 'watch') {                 // a background watchlist check is not the user's search
      if (['queued', 'running'].includes(run.status)) onWatchRun(run);
      return;
    }
    const active = getState().search.activeRunId;
    if (!active || active === run.id) { setSlice('search', { activeRunId: run.id, run }); mergeFeed(run.id, run.activity); }
  } catch { /* non-fatal */ }
}
