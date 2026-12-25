// The live WebSocket: server events update the store; a reconnect catches up.
import { ReconnectingSocket } from '../lib/ws.js';
import { getState, setState, setSlice } from '../state/store.js';
import { toast, activity, upsertJobs, removeJobs, refreshMeta } from './core.js';
import { loadProfile, onUploadEvent, loadPeople } from './profile.js';
import { mergeFeed, loadCurrentRun, showRun } from './search.js';
import { setList, jobChanged, refreshCountsSoon, loadList, loadTracker, loadDetail } from './jobs.js';
import { loadDocuments } from './documents.js';
import { loadInterventions, loadApplySession, onApplySession, handleBrowserEvent } from './apply.js';
import { WATCH_FEED_KEEP, onWatchRun, isWatchEvent, onWatchDone, onMonitorUpdated } from './companies.js';
import { choosePerson } from './session.js';

// ---------------------------------------------------------------------------
// WebSocket
// ---------------------------------------------------------------------------
export let socket = null;
function onMessage(msg) {
  const s = getState();
  // events carry the profile they belong to: never mix another profile's jobs or runs into the open one
  if (msg.person_id && s.people.active && msg.person_id !== s.people.active && msg.type !== 'people.changed') return;
  switch (msg.type) {
    case 'search.run': {
      const run = msg.data && msg.data.run;
      if (!run) return;
      if (run.mode === 'watch') { onWatchRun(run); return; }
      const wasActive = s.search.run && ['queued', 'running'].includes(s.search.run.status);
      if (run.id !== s.search.activeRunId) {
        if (s.search.starting) return;                                        // response will carry it
        // an older run, or not newer than the one shown; a newer one was started in another tab: follow it
        if (s.search.run && (wasActive || !(run.started_at > s.search.run.started_at))) return;
      }
      showRun(run);
      if (wasActive && ['completed', 'failed', 'cancelled'].includes(run.status)) {
        activity(`Search ${run.status}: ${run.counts.recommended} recommended, ${run.counts.rejected} not a fit`, run.status === 'failed' ? 'error' : 'info', 'search');
        // A search that only met jobs already in your list adds none of its own: "latest search only" would then
        // show an empty list (every tab 0) although all your jobs are still there. Show them all instead.
        const added = (run.counts && (run.counts.scored || 0)) > 0;
        if (!added && getState().list.scope === 'run') {
          setList({ scope: 'all' });
          if (run.status === 'completed') toast('No new jobs since your last search — showing all your jobs.', 'info');
        } else {
          loadList();
        }
      }
      return;
    }
    case 'search.job': {
      const job = msg.data && msg.data.job;
      if (job && isWatchEvent(msg)) {                                        // new watchlist role: show it live
        upsertJobs([job]);
        jobChanged(job.id);
        return;
      }
      if (!job || msg.run_id !== s.search.activeRunId) return;               // stale run
      upsertJobs([job]);
      setSlice('search', (sr) => ({ ...sr, streamedIds: sr.streamedIds.includes(job.id) ? sr.streamedIds : [...sr.streamedIds, job.id] }));
      jobChanged(job.id);
      return;
    }
    case 'search.progress': {
      const d = msg.data || {};
      if (isWatchEvent(msg)) {
        setSlice('watch', (w) => ({ ...w, run: { ...w.run, progress: d.progress, counts: d.counts || w.run.counts } }));
        return;
      }
      if (!msg.run_id || msg.run_id !== s.search.activeRunId || !s.search.run) return;   // stale run
      setSlice('search', (sr) => ({ ...sr, run: { ...sr.run, progress: d.progress, counts: d.counts || sr.run.counts } }));
      return;
    }
    case 'search.activity': {
      const item = msg.data && msg.data.item;
      if (item && isWatchEvent(msg)) {
        setSlice('watch', (w) => ({ ...w, feed: [...(w.feed || []), item].slice(-WATCH_FEED_KEEP) }));
        return;
      }
      if (!item || !msg.run_id || msg.run_id !== s.search.activeRunId) return;   // stale run
      mergeFeed(msg.run_id, [item]);
      return;
    }
    case 'job.updated': {
      const job = msg.data && msg.data.job;
      if (!job) return;
      upsertJobs([job]);
      jobChanged(job.id);
      return;
    }
    case 'job.deleted': {
      const ids = (msg.data && msg.data.ids) || [];
      if (ids.length) { removeJobs(ids); refreshCountsSoon(); } else loadList();
      return;
    }
    case 'jobs.refreshed':                 // existing jobs re-scored in the background (better matcher / new resume)
      if (s.app.phase === 'ready') loadList();
      return;
    case 'document.status': {
      const d = msg.data || {};
      if (d.status === 'ready' || d.status === 'failed') loadDocuments();
      return;
    }
    case 'profile.updated':
      if (msg.data && getState().app.phase !== 'pick') setSlice('profile', { status: 'ready', envelope: msg.data });
      return;
    case 'profile.upload':
      onUploadEvent(msg.data && msg.data.upload, null);
      return;
    case 'people.changed': {
      const active = msg.data && msg.data.active;
      loadPeople().catch(() => {});
      // another tab switched profile: follow it so this tab never shows a mix of two people
      if (active && active !== s.people.active && s.app.phase === 'ready') choosePerson(active);
      return;
    }
    case 'log':
      activity(msg.message || '', (msg.data && msg.data.level) || 'info', (msg.data && msg.data.source) || 'server');
      return;
    case 'browser':
      handleBrowserEvent(msg.data);
      return;
    case 'apply.session':
      onApplySession(msg.data && msg.data.session);
      return;
    case 'watch.status':
      setSlice('watch', { checking: !!(msg.data && msg.data.checking) });
      return;
    case 'watch.done':
      onWatchDone(msg.data || {});
      return;
    case 'monitor.updated':
      if (msg.data && msg.data.monitor) onMonitorUpdated(msg.data.monitor);
      return;
    default:
  }
}
export function connectSocket() {
  socket = new ReconnectingSocket('/ws', {
    onMessage,
    onStatus: (conn) => setState((s) => ({ ...s, conn })),
    onOpen: (isReconnect) => {
      if (isReconnect) resyncAfterReconnect();
    },
  });
  socket.connect();
}

/** The live connection came back (server restart, sleep, network): events sent meanwhile were missed, so catch up —
 *  including a profile switch made in another tab, which would otherwise leave this tab on the old profile. */
async function resyncAfterReconnect() {
  const s = getState();
  refreshMeta();
  if (s.app.phase !== 'ready') return;
  try {
    const { active } = await loadPeople();
    if (active && active !== s.people.active) { choosePerson(active); return; }
  } catch { return; }            // 401 is handled globally (goes to the login page)
  loadProfile();
  loadCurrentRun();
  loadList();
  loadInterventions();
  loadApplySession();
  const { page, jobId } = getState().route;
  if (jobId) loadDetail(jobId, { silent: true });
  if (page === 'documents') loadDocuments();
  if (page === 'tracker') loadTracker();
}
