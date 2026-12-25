// API helpers for the daily loop (api/routes_loop.py): Today queue, follow-ups, paste-an-email outcomes, referral CRM.
// Built on lib/api.js's request(): same error envelope (ApiError), timeouts and abort support.
import { request } from './api.js';

const enc = encodeURIComponent;

export const loopApi = {
  // Today: ranked queue + counters
  today: (limit, o) => request('/today', { query: { limit }, ...o }),

  workTypesAnswered: (o) => request('/today/work-types', { method: 'POST', ...o }),
  jobAge: (o) => request('/job-age', o),

  // follow-ups after applying (max 2; first 7+ days after applying, next 5+ days later)
  followupState: (jobId, o) => request(`/applications/${enc(jobId)}/followup`, o),
  followupDraft: (jobId, o) => request(`/applications/${enc(jobId)}/followup/draft`, { method: 'POST', timeout: 60_000, ...o }),
  recordFollowup: (jobId, body = {}, o) => request(`/applications/${enc(jobId)}/followup`, { method: 'POST', body, ...o }),

  // paste a recruiter email → classify → confirm → record
  classifyEmail: (text, o) => request('/inbox/classify', { method: 'POST', body: { text }, timeout: 45_000, ...o }),
  applyEmail: (jobId, kind, interviewAt = '', o) => request('/inbox/apply', {
    method: 'POST', body: { job_id: jobId, kind, interview_at: interviewAt || '' }, ...o,
  }),

  // referral CRM
  contacts: (query, o) => request('/referrals/contacts', { query, ...o }),
  createContact: (body, o) => request('/referrals/contacts', { method: 'POST', body, ...o }),
  updateContact: (id, body, o) => request(`/referrals/contacts/${enc(id)}`, { method: 'PATCH', body, ...o }),
  deleteContact: (id, o) => request(`/referrals/contacts/${enc(id)}`, { method: 'DELETE', ...o }),
  importConnections: (file, o) => {
    const form = new FormData();
    form.append('file', file);
    return request('/referrals/import', { method: 'POST', form, timeout: 120_000, ...o });
  },
  // "Who do you know here?": contact + ask in one step, or "nobody" (not asked again)
  knowSomeone: (body, o) => request('/referrals/know', { method: 'POST', body, ...o }),
  knowNobody: (jobId, o) => request('/referrals/nobody', { method: 'POST', body: { job_id: jobId }, ...o }),
  asks: (query, o) => request('/referrals/asks', { query, ...o }),
  createAsk: (body, o) => request('/referrals/asks', { method: 'POST', body, ...o }),
  updateAsk: (id, body, o) => request(`/referrals/asks/${enc(id)}`, { method: 'PATCH', body, ...o }),
  deleteAsk: (id, o) => request(`/referrals/asks/${enc(id)}`, { method: 'DELETE', ...o }),
  // draft: 'saved' (reuse the job's referral kit) | 'template' | 'llm' (write a new one)
  warmPaths: (jobId, draft = 'saved', o) => request(`/referrals/paths/${enc(jobId)}`, { query: { draft }, timeout: 90_000, ...o }),
};

export const ASK_STATUSES = ['to_ask', 'asked', 'agreed', 'referred', 'declined', 'no_reply'];
export const ASK_LABEL = {
  to_ask: 'To ask', asked: 'Asked', agreed: 'Agreed', referred: 'Referred', declined: 'Declined', no_reply: 'No reply',
};
export const RELATIONS = ['alumni', 'colleague', 'friend', 'recruiter', 'other'];
export const RELATION_LABEL = { alumni: 'Alumni', colleague: 'Colleague', friend: 'Friend', recruiter: 'Recruiter', other: 'Other' };
export const OUTCOME_KINDS = ['reply', 'screen', 'interview', 'offer', 'rejected', 'other'];
export const OUTCOME_LABEL = {
  reply: 'Reply', screen: 'Screening / assessment', interview: 'Interview', offer: 'Offer', rejected: 'Rejected',
  other: 'Not about an application',
};

/** Copy text to the clipboard; resolves true on success. */
export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text || '');
    return true;
  } catch {
    return false;
  }
}
