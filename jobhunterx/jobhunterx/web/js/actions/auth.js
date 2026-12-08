// Login (prod mode): sign out (also from another tab) and change password.
import { api } from '../lib/api.js';
import { getState } from '../state/store.js';
import { toast, errorText } from './core.js';
import { socket } from './socket.js';

/** Forget everything this browser kept for the app (theme, picked profile, office memories…). */
function clearBrowserData() {
  try { localStorage.clear(); } catch { /* storage unavailable */ }
  try { sessionStorage.clear(); } catch { /* storage unavailable */ }
}
let leaving = false;
export function goToLogin() {
  if (!getState().auth.enabled || leaving) return;
  leaving = true;
  clearBrowserData();
  try { if (socket) socket.close(); } catch { /* already closed */ }
  window.location.replace('/login');
}
let authChannel = null;
export function listenForLogout() {
  try {
    authChannel = new BroadcastChannel('jhx-auth');
    authChannel.onmessage = (e) => { if (e.data === 'logout') goToLogin(); };   // signed out in another tab
  } catch { /* old browser: the next request answers 401 instead */ }
}
export async function logout() {
  try { await api.logout(); } catch { /* the cookie is cleared by the server anyway when it answers */ }
  try { if (authChannel) authChannel.postMessage('logout'); } catch { /* ignore */ }
  goToLogin();
}
export async function changePassword(current, next) {
  try {
    await api.changePassword(current, next);
    toast('Password changed. Other devices were signed out.', 'success');
    return true;
  } catch (err) {
    toast(errorText(err), 'danger');
    return false;
  }
}
