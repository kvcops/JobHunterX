// Memories and friendships kept in this browser between visits.
const SAVE_KEY = 'jhx.office.v2';

// ---------------------------------------------------------------------------------------------- memory (this browser)
export function loadSaved() {
  try { const raw = localStorage.getItem(SAVE_KEY); const d = raw ? JSON.parse(raw) : null; return d && d.v === 2 ? d : { v: 2, mem: {}, rel: {} }; } catch { return { v: 2, mem: {}, rel: {} }; }
}
export function writeSaved(d) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)); } catch { /* private mode: memories last this visit */ } }
