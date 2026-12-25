// App start and routing: what each page loads when it opens.
import { api } from '../lib/api.js';
import { loopApi } from '../lib/api_loop.js';
import { setAgeLimits } from '../state/domain.js';
import { getState, setState, setSlice, parseHash } from '../state/store.js';
import { withTransition, isRestricted, isAdmin } from './core.js';
import { loadPeople } from './profile.js';
import { loadDetail, loadTracker } from './jobs.js';
import { loadDocuments, loadDocument } from './documents.js';
import { loadInterventions, loadApplySession } from './apply.js';
import { loadSettings, loadModels, loadUsage, loadPipelineMode, loadUsers } from './settings.js';
import { connectSocket } from './socket.js';
import { startSession } from './session.js';
import { goToLogin, listenForLogout } from './auth.js';

export function initRouting() {
  window.addEventListener('hashchange', () => {
    const route = parseHash();
    const prev = getState().route;
    const apply = () => setState((s) => ({ ...s, route }));
    if (prev.page !== route.page && getState().app.phase === 'ready') withTransition(apply); else apply();
    if (prev.page !== route.page) resetScroll();
    onRoute(route);
  });
  onRoute(getState().route);
}
// A new page opens at its top: without this a phone keeps the last page's scroll and the new page starts mid-way,
// under the sticky top bar.
function resetScroll() {
  requestAnimationFrame(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll('.page-scroll, .main, main')) el.scrollTop = 0;
  });
}
function onRoute(route) {
  if (route.jobId) loadDetail(route.jobId);
  if (route.page === 'documents') { loadDocuments(); if (route.docId) loadDocument(route.docId); }
  if (route.page === 'tracker') loadTracker();
  if (route.page === 'interventions' || route.page === 'browser') loadInterventions();
  if (route.page === 'browser') loadApplySession();
  if (route.page === 'settings') {
    loadSettings(); loadModels(); loadPeople().catch(() => {});
    if (!isRestricted()) { loadUsage(); loadPipelineMode(); }
  }
  if (route.page === 'users' && getState().auth.enabled && isAdmin()) loadUsers();
}

export async function boot() {
  window.addEventListener('jhx:unauthorized', goToLogin);
  // a page restored from the back/forward cache after logout must not show old data
  window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); });
  try {
    const me = await api.me();
    setSlice('auth', { enabled: !!me.enabled, user: me.user || null });
    if (me.enabled && !me.user) { goToLogin(); return; }
    if (me.enabled) listenForLogout();
  } catch { /* the server is down: startSession shows the error screen */ }
  connectSocket();
  initRouting();
  api.meta().then((m) => setSlice('meta', { status: 'ready', data: m })).catch(() => {});
  loopApi.jobAge().then(setAgeLimits).catch(() => {});
  await startSession();
}
