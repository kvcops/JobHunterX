// All side effects live here. Components call actions; actions update the store.
// Rules: every async flow has explicit status; late responses never overwrite newer
// ones (sequence numbers + AbortController); WS events are filtered by run id.
// The actions are split by area under js/actions/; this file re-exports them so `import … from './actions.js'` keeps working.
export {
  setMotion,
  withTransition,
  copyText,
  toast,
  dismissToast,
  errorText,
  confirmAction,
  closeConfirm,
  navigate,
  setTheme,
  isRestricted,
  isAdmin,
  refreshMeta,
} from './actions/core.js';
export { setOnboardingStep, finishOnboarding } from './actions/onboarding.js';
export { loadProfile, uploadResume, saveProfile, loadPeople } from './actions/profile.js';
export { startSearch, cancelSearch } from './actions/search.js';
export {
  setList,
  clearFilters,
  loadList,
  loadMoreList,
  loadDetail,
  toggleSaved,
  setTracking,
  recordOutcome,
  verifyJob,
  connectJob,
  rescoreJob,
  deleteJob,
  clearJobs,
  loadTracker,
} from './actions/jobs.js';
export {
  generateDocument,
  generateCv,
  generateCustomResume,
  loadDocuments,
  loadDocument,
  updateDocument,
  saveDocumentStyle,
  deleteDocument,
} from './actions/documents.js';
export {
  autoApply,
  applyLink,
  loadInterventions,
  continueIntervention,
  markInterventionApplied,
  skipIntervention,
  focusIntervention,
  loadApplySession,
  applyControl,
} from './actions/apply.js';
export {
  loadWatchlist,
  ensureWatchlist,
  ensureMonitors,
  refreshCompanies,
  checkWatchlistNow,
  loadMonitors,
  addMonitor,
  checkMonitor,
  rescoutMonitor,
  removeMonitor,
} from './actions/companies.js';
export {
  loadSettings,
  loadModels,
  refreshModels,
  loadDbHealth,
  repairDb,
  backupDb,
  setProviders,
  loadUsage,
  saveSettings,
  setModel,
  loadPipelineMode,
  setPipelineMode,
  resetEverything,
  loadUsers,
  createUser,
  resetUserPassword,
  setUserDisabled,
  deleteUser,
  setOfficeAI,
} from './actions/settings.js';
export { connectSocket } from './actions/socket.js';
export {
  retryBoot,
  testSetupKey,
  saveSetupKeys,
  startFree,
  choosePerson,
  openPicker,
  createPerson,
  renamePerson,
  deletePerson,
  adminChoose,
} from './actions/session.js';
export { goToLogin, logout, changePassword } from './actions/auth.js';
export { initRouting, boot } from './actions/boot.js';
