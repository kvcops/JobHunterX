// Settings, models, usage, database, and user management (admin).
import { api } from '../lib/api.js';
import { setSlice } from '../state/store.js';
import { toast, errorText, confirmAction, refreshMeta } from './core.js';
import { writeOnb } from './onboarding.js';

// ---------------------------------------------------------------------------
// Settings, models, usage, pipeline mode, reset
// ---------------------------------------------------------------------------
async function loadInto(slice, call) {
  setSlice(slice, (v) => ({ ...v, status: v.data ? 'refreshing' : 'loading', error: null }));
  try {
    setSlice(slice, { status: 'ready', data: await call() });
  } catch (err) {
    setSlice(slice, { status: 'error', error: errorText(err) });
  }
}
export const loadSettings = () => loadInto('settings', () => api.getSettings());
export const loadModels = () => loadInto('models', () => api.getModels());
export const refreshModels = () => loadInto('models', () => api.getModels(true));
export const loadDbHealth = () => loadInto('db', () => api.dbHealth());
export async function repairDb() {
  setSlice('db', { status: 'refreshing' });
  try {
    const data = await api.dbRepair();
    setSlice('db', { status: 'ready', data });
    toast(data.status === 'ok' ? 'Database is healthy.' : 'Checks finished — see the details.', data.status === 'ok' ? 'success' : 'warning');
  } catch (err) { setSlice('db', { status: 'error', error: errorText(err) }); }
}
export async function backupDb() {
  try {
    const { path } = await api.dbBackup();
    toast(`Backup saved: ${path.split(/[\\/]/).pop()}`, 'success', 7000);
  } catch (err) { toast(errorText(err), 'danger'); }
}
export async function setProviders(body) {
  try {
    const data = await api.setProviders(body);
    setSlice('settings', { status: 'ready', data });
    if (body.llm) loadModels();
  } catch (err) { toast(errorText(err), 'danger'); }
}
export const loadUsage = () => loadInto('usage', () => api.usage());
export async function saveSettings(body) {
  try {
    const data = await api.postSettings(body);
    setSlice('settings', { status: 'ready', data });
    toast('Settings saved.', 'success');
    if ('browser_use_api_key' in body) refreshMeta();      // auto-apply's browser choice depends on it
    // a new key triggers a server-side model check; pick up the result shortly after
    if (Object.keys(body).some((k) => k.endsWith('_api_key'))) setTimeout(loadModels, 3000);
    return true;
  } catch (err) {
    toast(errorText(err), 'danger');
    return false;
  }
}
export async function setModel(chain, modelId) {
  try {
    const { config } = await api.setModel(chain, modelId);
    setSlice('models', { status: 'ready', data: config });
    toast('Model preference updated.', 'success');
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}
export async function loadPipelineMode() {
  try {
    const { mode } = await api.getPipelineMode();
    setSlice('pipelineMode', { status: 'ready', mode });
  } catch (err) {
    setSlice('pipelineMode', { status: 'error', error: errorText(err) });
  }
}
export async function setPipelineMode(mode) {
  try {
    const res = await api.setPipelineMode(mode);
    setSlice('pipelineMode', { status: 'ready', mode: res.mode });
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}
export async function resetEverything() {
  if (!(await confirmAction({ title: 'Reset everything?', body: 'This deletes your profile, all jobs, documents and caches. This cannot be undone.', confirm: 'Reset everything', tone: 'danger', typeToConfirm: 'RESET' }))) return;
  try {
    await api.reset();
    writeOnb(null);
    window.location.hash = '#/discover';
    window.location.reload();
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}
export const loadUsers = () => loadInto('users', () => api.users());
async function usersCall(call, done) {
  try {
    setSlice('users', { status: 'ready', data: await call() });
    if (done) toast(done, 'success');
    return true;
  } catch (err) {
    toast(errorText(err), 'danger');
    return false;
  }
}
export const createUser = (username, password) => usersCall(() => api.createUser(username, password), `User ${username} created.`);
export const resetUserPassword = (u, password) => usersCall(() => api.updateUser(u.id, { password }), `New password set for ${u.username}. They were signed out.`);
export const setUserDisabled = (u, disabled) => usersCall(() => api.updateUser(u.id, { disabled }), disabled ? `${u.username} can no longer sign in.` : `${u.username} can sign in again.`);
export async function deleteUser(u) {
  if (!(await confirmAction({ title: `Delete ${u.username}?`, body: 'Their account and everything they made — profiles, jobs, documents, searches and saved keys — are deleted. This cannot be undone.', confirm: 'Delete user', tone: 'danger', typeToConfirm: u.username }))) return;
  await usersCall(() => api.deleteUser(u.id), `${u.username} was deleted.`);
}
export async function setOfficeAI(on) {
  if (await saveSettings({ office_ai_enabled: on })) {
    setSlice('meta', (m) => ({ ...m, data: m.data ? { ...m.data, office_ai: on } : m.data }));
  }
}
