// Jobs: the list, a job's detail, saving / tracking / outcomes, the tracker.
import { api, isAbortError } from '../lib/api.js';
import { getState, setState, setSlice, setEntry, setPending } from '../state/store.js';
import { summaryFromDetail, NO_FILTERS } from '../state/domain.js';
import { toast, errorText, confirmAction, upsertJobs, reconcileListMembership, removeJobs } from './core.js';

// ---------------------------------------------------------------------------
// Job list (sequenced; a slower old response can never overwrite a newer one)
// ---------------------------------------------------------------------------
let listSeq = 0;
let listCtrl = null;
export function setList(partial) {
  setSlice('list', { ...partial, stale: true });
  saveFilters();
  loadList();
}
/** Remove every filter; the tab, the order and "latest search only" stay. */
export const clearFilters = () => setList({ ...NO_FILTERS });

// The filters and the order survive a page refresh and a profile switch (each profile has its own). The search box does not.
const KEPT = ['city', 'posted_days', 'experience', 'job_type', 'work_mode', 'min_score', 'unstated', 'sort'];
const filtersKey = () => `jhx-filters:${getState().people.active || ''}`;
function saveFilters() {
  const l = getState().list;
  try { localStorage.setItem(filtersKey(), JSON.stringify(Object.fromEntries(KEPT.map((k) => [k, l[k]])))); } catch { /* storage unavailable */ }
}
export function restoreFilters() {
  try {
    const saved = JSON.parse(localStorage.getItem(filtersKey()) || '{}');
    const l = getState().list;
    setSlice('list', Object.fromEntries(KEPT.filter((k) => typeof saved[k] === typeof l[k]).map((k) => [k, saved[k]])));
  } catch { /* nothing usable stored: no filters */ }
}
function listQuery(l, extra = {}) {
  return { view: l.view, q: l.q, city: l.city, posted_days: l.posted_days || '', experience: l.experience, job_type: l.job_type,
    work_mode: l.work_mode, min_score: l.min_score || '', unstated: l.unstated ? 'true' : '', sort: l.sort,
    run_id: l.scope === 'run' ? l.runId : '', ...extra };
}
const about = (res) => ({ counts: res.counts, totals: res.totals || res.counts, unstated_more: res.unstated || 0,
  cities: res.cities || [], cityForms: res.city_forms || [] });
// Tab counts while jobs stream in: one small request at most every ~1.5 s, same filters as the list.
let countsTimer = null;
export function refreshCountsSoon() {
  if (countsTimer) return;
  countsTimer = setTimeout(async () => {
    countsTimer = null;
    const seq = listSeq;
    try {
      const res = await api.listJobs(listQuery(getState().list, { limit: 1 }));
      if (seq !== listSeq) return;                                // other filters or another profile by now
      setSlice('list', about(res));
    } catch { /* the next full load corrects it */ }
  }, 1500);
}
/** One job changed (saved, moved, re-scored, streamed in): fix its place in the list and the tab counts. */
export function jobChanged(jobId) {
  reconcileListMembership(getState().jobs.byId[jobId]);
  refreshCountsSoon();
}
// The list arrives in pages: the first one at once, the next when you scroll near the end (see loadMoreList).
const PAGE = 100;
export async function loadList() {
  const seq = ++listSeq;
  listCtrl?.abort();
  listCtrl = new AbortController();
  const l = getState().list;
  setSlice('list', { status: 'loading', error: null });
  try {
    // a reload of the same list brings back every page already scrolled through, so your place is kept
    const limit = l.stale ? PAGE : Math.min(500, Math.max(PAGE, l.ids.length));
    const res = await api.listJobs(listQuery(l, { limit }), { signal: listCtrl.signal });
    if (seq !== listSeq) return;
    upsertJobs(res.jobs);
    setSlice('list', { ...about(res), status: 'ready', ids: res.jobs.map((j) => j.id), hasMore: !!res.has_more, more: false, stale: false });
  } catch (err) {
    if (isAbortError(err) || seq !== listSeq) return;
    // jobs of the previous tab or filters must not stand under this one
    setSlice('list', (cur) => ({ ...cur, status: 'error', error: errorText(err), ids: cur.stale ? [] : cur.ids, hasMore: !cur.stale && cur.hasMore }));
  }
}
export async function loadMoreList() {
  const l = getState().list;
  if (!l.hasMore || l.more || l.status !== 'ready') return;
  const seq = listSeq;
  setSlice('list', { more: true });
  try {
    const res = await api.listJobs(listQuery(l, { limit: PAGE, offset: l.ids.length }), { signal: listCtrl?.signal });
    if (seq !== listSeq) return;                                  // filters changed meanwhile: that load wins
    upsertJobs(res.jobs);
    const have = new Set(getState().list.ids);
    setSlice('list', { ids: [...getState().list.ids, ...res.jobs.map((j) => j.id).filter((id) => !have.has(id))],
      ...about(res), hasMore: !!res.has_more, more: false });
  } catch (err) {
    if (seq === listSeq) setSlice('list', { more: false, hasMore: !isAbortError(err) && l.hasMore });
  }
}

// ---------------------------------------------------------------------------
// Job detail & actions
// ---------------------------------------------------------------------------
const detailCtrl = {};
export async function loadDetail(jobId, { silent = false } = {}) {
  detailCtrl[jobId]?.abort();
  const ctrl = new AbortController();
  detailCtrl[jobId] = ctrl;
  if (!silent) setEntry('details', jobId, (d) => ({ ...(d || {}), status: d && d.job ? 'refreshing' : 'loading', error: null }));
  try {
    const { job } = await api.getJob(jobId, { signal: ctrl.signal });
    if (detailCtrl[jobId] !== ctrl) return;
    setEntry('details', jobId, { status: 'ready', job, error: null });
    upsertJobs([summaryFromDetail(job)]);
  } catch (err) {
    if (isAbortError(err)) return;
    setEntry('details', jobId, (d) => ({ ...(d || {}), status: 'error', error: errorText(err) }));
  } finally {
    if (detailCtrl[jobId] === ctrl) delete detailCtrl[jobId];
  }
}
export async function toggleSaved(jobId) {
  const s = getState();
  if (s.pending.save[jobId]) return;
  const job = s.jobs.byId[jobId] || (s.details[jobId] && s.details[jobId].job);
  if (!job) return;
  const want = !job.saved;
  setPending('save', jobId, true);
  upsertJobs([{ id: jobId, saved: want }]);
  try {
    const res = want ? await api.saveJob(jobId) : await api.unsaveJob(jobId);
    upsertJobs([res.job]);
    jobChanged(jobId);
  } catch (err) {
    upsertJobs([{ id: jobId, saved: !want }]);
    toast(`Could not ${want ? 'save' : 'unsave'} the job: ${errorText(err)}`, 'danger');
  } finally {
    setPending('save', jobId, false);
  }
}
export async function setTracking(jobId, status) {
  if (getState().pending.track[jobId]) return;
  const prev = getState().jobs.byId[jobId]?.tracking_status;
  setPending('track', jobId, true);
  upsertJobs([{ id: jobId, tracking_status: status }]);
  try {
    const res = await api.patchJob(jobId, { tracking_status: status });
    upsertJobs([res.job]);
    jobChanged(jobId);
  } catch (err) {
    upsertJobs([{ id: jobId, tracking_status: prev }]);
    toast(`Could not update status: ${errorText(err)}`, 'danger');
  } finally {
    setPending('track', jobId, false);
  }
}
/** Log how you applied and what happened (channel, a person involved, reply / screening / interview / offer). */
export async function recordOutcome(jobId, extra) {
  const job = getState().jobs.byId[jobId] || (getState().details[jobId] || {}).job;
  const current = job ? job.tracking_status : 'applied';
  const status = extra.tracking_status || (['new', 'saved', 'preparing'].includes(current) ? 'applied' : current);
  try {
    const res = await api.patchJob(jobId, { ...extra, tracking_status: status });
    upsertJobs([res.job]);
    jobChanged(jobId);
    const entry = getState().details[jobId];
    if (entry && entry.job) setEntry('details', jobId, { ...entry, job: { ...entry.job, ...res.job, match: entry.job.match } });
    return res.job;
  } catch (err) {
    toast(`Could not save the result: ${errorText(err)}`, 'danger');
    return null;
  }
}
async function detailAction(kind, jobId, call, okMsg) {
  if (getState().pending[kind][jobId]) return;
  setPending(kind, jobId, true);
  try {
    const { job } = await call(jobId);
    setEntry('details', jobId, { status: 'ready', job, error: null });
    upsertJobs([summaryFromDetail(job)]);
    jobChanged(jobId);
    if (okMsg) toast(okMsg, 'success');
  } catch (err) {
    toast(errorText(err), 'danger');
  } finally {
    setPending(kind, jobId, false);
  }
}
export const verifyJob = (id) => detailAction('verify', id, api.verifyJob, 'Posting re-checked.');
export const connectJob = (id) => detailAction('connect', id, api.connectJob, 'Referral kit ready.');
export const rescoreJob = (id) => detailAction('rescore', id, api.rescoreJob, 'Match updated for your current profile.');
export async function deleteJob(jobId) {
  if (getState().pending.remove[jobId]) return;
  if (!(await confirmAction({ title: 'Remove this job?', body: 'It will be removed from all lists. Generated documents for it are kept.', confirm: 'Remove', tone: 'danger' }))) return;
  setPending('remove', jobId, true);
  try {
    await api.deleteJob(jobId);
    removeJobs([jobId]);
    refreshCountsSoon();
  } catch (err) {
    toast(errorText(err), 'danger');
  } finally {
    setPending('remove', jobId, false);
  }
}
export async function clearJobs(scope) {
  const label = scope === 'all' ? 'all jobs' : 'unsaved jobs';
  if (!(await confirmAction({ title: `Clear ${label}?`, body: scope === 'all' ? 'Every discovered job (including saved and tracked ones) will be deleted.' : 'This clears every tab, also jobs your filters hide. Saved and tracked jobs are kept.', confirm: 'Clear', tone: 'danger' }))) return;
  try {
    const { deleted } = await api.clearJobs(scope);
    toast(`Removed ${deleted} jobs.`, 'success');
    setState((s) => ({ ...s, jobs: { byId: {} }, details: {} }));
    loadList();
    const { page, jobId } = getState().route;
    if (page === 'tracker') loadTracker();
    if (jobId) loadDetail(jobId);             // the open job may have been kept
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}

// ---------------------------------------------------------------------------
// Tracker (saved + tracked jobs)
// ---------------------------------------------------------------------------
let trackerSeq = 0;
export async function loadTracker() {
  const seq = ++trackerSeq;
  setSlice('tracker', (t) => ({ ...t, status: t.ids.length ? 'refreshing' : 'loading', error: null }));
  try {
    const res = await api.listJobs({ view: 'tracked', sort: 'recent', limit: 500 });
    if (seq !== trackerSeq) return;
    upsertJobs(res.jobs);
    setSlice('tracker', { status: 'ready', ids: res.jobs.map((j) => j.id) });
  } catch (err) {
    if (seq !== trackerSeq) return;
    setSlice('tracker', { status: 'error', error: errorText(err) });
  }
}
/** A profile switch: answers still on the way for the previous profile's list or tracker are dropped. */
export function forgetJobRequests() {
  listSeq++; trackerSeq++;
  listCtrl?.abort();
  Object.values(detailCtrl).forEach((c) => c.abort());
}
