// API helpers for the growth features (proof-of-work coach, interview prep, market insights).
// Built on the shared request() from api.js, so errors arrive as ApiError and long AI work waits for its answer.
import { request } from './api.js';

const enc = encodeURIComponent;
const AI_TIMEOUT_MS = 120_000;            // free AI models can take a while to write a plan or a pack

export const growthApi = {
  // coach
  coach: (o) => request('/coach', o),
  createPlan: (focus = [], o) => request('/coach/plan', { method: 'POST', body: { focus }, timeout: AI_TIMEOUT_MS, ...o }),
  completePlan: (planId, { repo_url, demo_url = '', metrics_text = '', description = '' }, o) =>
    request(`/coach/plan/${enc(planId)}/complete`, { method: 'POST', body: { repo_url, demo_url, metrics_text, description }, ...o }),

  // interview prep
  interview: (jobId, o) => request(`/interview/${enc(jobId)}`, o),
  interviewPack: (jobId, refresh = false, o) =>
    request(`/interview/${enc(jobId)}/pack`, { method: 'POST', query: refresh ? { refresh: true } : undefined, timeout: AI_TIMEOUT_MS, ...o }),
  interviewAnswer: (jobId, question, answer, o) =>
    request(`/interview/${enc(jobId)}/answer`, { method: 'POST', body: { question, answer }, timeout: AI_TIMEOUT_MS, ...o }),

  // market
  market: (o) => request('/market', o),
};

/** "8.5" -> "8.5 LPA"; null -> "–". */
export function lpa(n) {
  return typeof n === 'number' && Number.isFinite(n) ? `${Math.round(n * 10) / 10} LPA` : '–';
}

/** 0.234 -> "23%". */
export function pct(x) {
  return typeof x === 'number' && Number.isFinite(x) ? `${Math.round(x * 100)}%` : '–';
}

/** Job id from a "#/interview/<id>" hash (the app's router may not pass it as a prop yet). */
export function jobIdFromHash(hash = window.location.hash) {
  const m = /^#\/?interview\/([^/?#]+)/.exec(hash || '');
  return m ? decodeURIComponent(m[1]) : '';
}

// Milestone progress is the person's own checklist: kept in this browser only.
const PROGRESS_KEY = 'jhx.coach.progress';
export function readProgress(planId) {
  try { const all = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}'); return (all && all[planId]) || {}; } catch { return {}; }
}
export function saveProgress(planId, value) {
  try {
    const all = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}') || {};
    all[planId] = value;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
  } catch { /* private mode: not remembered */ }
}
