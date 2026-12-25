// Derived data: view predicates, sorting, shape conversions. Pure functions only.

export const RECOMMENDED_VERDICTS = new Set(['strong', 'good', 'stretch']);
export const APPLIED_STATUSES = new Set(['applied', 'interviewing', 'offer']);
const DEAD_VALIDATION = new Set(['closed', 'invalid']);

// How old a posting may be before the server hides it (intelligence/policy.py, sent by GET /api/job-age). Unknown until
// it is loaded: nothing is hidden then, and the next list from the server is right anyway.
let ageLimits = null;
export function setAgeLimits(limits) { ageLimits = limits; }
function tooOld(job) {
  if (!ageLimits) return false;
  const since = Date.parse(job.posted_at || job.first_seen_at || '');      // no date on the posting: since we found it
  const early = !!(job.match && job.match.experience && job.match.experience.candidate_label);
  return Date.now() - since > (early ? ageLimits.early_days : ageLimits.days) * 86400e3;
}

/** Why a job sits under "Not a fit": 'closed', 'old', 'unfit', or '' when it is worth a look. */
export function setAside(job) {
  if (job.validation && DEAD_VALIDATION.has(job.validation.status)) return 'closed';
  if (job.match && job.match.verdict === 'incompatible') return 'unfit';
  return tooOld(job) ? 'old' : '';
}

/** Mirror of the server's `view` semantics (services/jobs.py VIEWS, API.md) for streamed jobs. */
export function inView(job, view) {
  if (view === 'saved') return !!job.saved;
  if (view === 'applied') return APPLIED_STATUSES.has(job.tracking_status);
  if (/linkedin\.com\/|lnkd\.in\//i.test(job.apply_url || '')) return false;
  const worth = !setAside(job);
  if (view === 'rejected') return !worth;
  if (['rejected', 'archived'].includes(job.tracking_status)) return false;          // finished with: Saved and the tracker keep it
  if (view === 'all') return worth || !!job.saved || (job.tracking_status || 'new') !== 'new';
  const floor = !!job.match && job.match.track === 'floor';      // bulk-hiring programmes have their own tab
  if (view === 'safety_net') return floor && worth;
  const fits = worth && !floor && !!job.match && RECOMMENDED_VERDICTS.has(job.match.verdict);
  // first seen, not last seen: an old job found again is not new
  return view === 'fresh' ? fits && Date.now() - Date.parse(job.first_seen_at || '') < 48 * 3600e3 : fits;
}

// ---------------------------------------------------------------------------- filters
export const JOB_TYPES = [['full_time', 'Full-time'], ['internship', 'Internship'], ['contract', 'Contract']];
export const POSTED_WITHIN = [[1, 'Last 24 hours'], [3, 'Last 3 days'], [7, 'Last 7 days'], [30, 'Last 30 days']];
export const NO_FILTERS = { q: '', city: '', posted_days: 0, experience: '', job_type: '', work_mode: '', min_score: 0, unstated: false };
/** Is anything narrowing the list? (`unstated` alone narrows nothing.) */
export const hasFilters = (list) => Object.keys(NO_FILTERS).some((k) => k !== 'unstated' && (k === 'q' ? list.q.trim() : list[k]));

/** 'internship' | 'contract' | 'full_time' | 'other' | '' (not stated); same reading as the server's JOB_TYPES. */
export function jobType(job) {
  const t = (job.employment_type || '').toLowerCase();
  if (t.includes('intern') || job.seniority === 'intern') return 'internship';
  if (/contract|temporary/.test(t)) return 'contract';
  if (t.includes('full')) return 'full_time';
  return !t || t === 'unknown' ? '' : 'other';
}

/** Mirror of the server's filters (services/jobs.py list_jobs) for streamed jobs. */
export function matchesList(job, list) {
  if (!job || !inView(job, list.view)) return false;
  const place = `${job.location || ''} ${(job.locations || []).join(' ')}`.toLowerCase();
  const hay = `${job.title} ${job.company} ${place}`.toLowerCase();
  if (!(list.q || '').toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  if (list.experience === 'within' && job.match && job.match.years_out_of_reach) return false;
  const passes = (stated, ok) => (stated ? ok : list.unstated);        // a detail the posting does not state
  if (list.min_score && !passes(!!job.match, job.match && job.match.score >= list.min_score)) return false;
  if (list.work_mode && !passes(job.work_mode && job.work_mode !== 'unknown', job.work_mode === list.work_mode)) return false;
  if (list.job_type && !passes(jobType(job), jobType(job) === list.job_type)) return false;
  if (list.posted_days && !passes(job.posted_at, Date.now() - Date.parse(job.posted_at) <= list.posted_days * 86400e3)) return false;
  if (list.city && !passes(place.trim(), (list.cityForms.length ? list.cityForms : [list.city.toLowerCase()]).some((f) => place.includes(f)))) return false;
  return true;
}

function ts(job) {
  const d = Date.parse(job.posted_at || job.first_seen_at || job.discovered_at || '');
  return Number.isNaN(d) ? 0 : d;
}

const fit = (j) => (j.match ? j.match.score : -1);
const reach = (j) => (j.reach ? j.reach.score : 50);

const ruledOut = (j) => (j.match && j.match.verdict === 'incompatible' ? 1 : 0);

function byOrder(sort) {
  if (sort === 'recent') return (a, b) => ts(b) - ts(a);
  if (sort === 'reach') return (a, b) => reach(b) - reach(a) || fit(b) - fit(a) || ts(b) - ts(a);
  // "chance": fit says you should apply, reach says someone will read it — mirrors the server's blend
  if (sort === 'chance') return (a, b) => (Math.max(fit(b), 0) * 0.6 + reach(b) * 0.4) - (Math.max(fit(a), 0) * 0.6 + reach(a) * 0.4) || ts(b) - ts(a);
  return (a, b) => {
    const sa = a.match ? a.match.score : -1;
    const sb = b.match ? b.match.score : -1;
    return sb - sa || ts(b) - ts(a);
  };
}

export function sortIds(ids, byId, sort, view) {
  const order = byOrder(sort);
  // "All" keeps saved jobs that are not a fit: never above one you can apply to, whatever the order (as on the server)
  const cmp = view === 'all' ? (a, b) => ruledOut(a) - ruledOut(b) || order(a, b) : order;
  return ids.filter((id) => byId[id]).sort((a, b) => cmp(byId[a], byId[b]));
}

/** Build a JobSummary-shaped match/validation from a JobDetail (detail shapes differ). */
export function summaryFromDetail(d) {
  if (!d) return null;
  const m = d.match;
  const match = m ? {
    score: m.score, verdict: m.verdict, headline: m.headline,
    required_matched: (m.matched_required || []).length,
    required_total: (m.matched_required || []).length + (m.missing_required || []).length,
    missing_required: (m.missing_required || []).slice(0, 5),
    experience: m.experience, rejected_reasons: m.rejected_reasons || [],
    years_out_of_reach: (m.hard_constraints || []).some((c) => c.key === 'experience' && c.status === 'fail'),
    track: m.track || 'main', scam: m.scam || null,
  } : null;
  const r = m && m.reach;
  const reachSummary = r ? {
    score: r.score, level: r.level, headline: r.headline, application_email: r.application_email, company_verdict: r.company_verdict,
  } : null;
  const v = d.validation || {};
  const { description, requirements, sources, document_list: _dl, ...rest } = d;
  return {
    ...rest,
    match,
    reach: reachSummary,
    validation: { status: v.status, confidence: v.confidence, checked_at: v.checked_at },
  };
}

// Fields of a JobSummary that are safe to copy into a cached JobDetail
// (match / validation have different shapes and must not be merged).
export const SUMMARY_SAFE_FIELDS = ['saved', 'tracking_status', 'pipeline_status', 'match_stale', 'documents', 'run_id', 'title', 'company', 'location',
  'next_action', 'outcome'];

export function genKey(jobId, kind) { return `${jobId || 'cv'}:${kind}`; }

export function emptyProfile() {
  return {
    name: '', first_name: '', middle_name: '', last_name: '', email: '', phone: '', location: '', present_address: '', permanent_address: '',
    linkedin: '', github: '', portfolio: '', summary: '', suggested_role: '', relevant_experience: '',
    languages: [], skills: [], certifications: [], competitions: [], achievements: [],
    experience: [], education: [], projects: [],
    qa_memory: {
      current_fixed_lpa: null, current_variable_lpa: null, expected_ctc_lpa: null, expected_salary: '', current_ctc: '', expected_ctc: '', notice_period: '', work_authorization: '',
      requires_sponsorship: '', preferred_work_mode: '', willing_to_relocate: '', years_of_experience: '',
      custom_answers: {},
    },
    preferences: emptyPreferences(),
  };
}

export function emptyPreferences() {
  return {
    target_roles: [], locations: [], work_modes: [], willing_to_relocate: false, open_to_international: false,
    home_country: 'India', min_annual_salary: null, salary_currency: 'INR', notice_period_days: null,
    employment_types: [], excluded_companies: [], career_direction: '',
    years_experience_override: null, seniority_override: null,
  };
}

/** Fill any missing keys so editors never deal with undefined. */
export function normalizeProfile(p) {
  const base = emptyProfile();
  if (!p) return base;
  const out = { ...base, ...p };
  for (const k of ['languages', 'skills', 'certifications', 'competitions', 'achievements', 'experience', 'education', 'projects']) {
    if (!Array.isArray(out[k])) out[k] = [];
  }
  out.qa_memory = { ...base.qa_memory, ...(p.qa_memory || {}) };
  if (!out.qa_memory.custom_answers || typeof out.qa_memory.custom_answers !== 'object') out.qa_memory.custom_answers = {};
  out.preferences = { ...base.preferences, ...(p.preferences || {}) };
  for (const k of ['target_roles', 'locations', 'work_modes', 'employment_types', 'excluded_companies']) {
    if (!Array.isArray(out.preferences[k])) out.preferences[k] = [];
  }
  out.experience = out.experience.map((e) => ({ role: '', company: '', location: '', start: '', end: '', employment_type: '', bullets: [], ...e, bullets: Array.isArray(e.bullets) ? e.bullets : [] }));
  out.education = out.education.map((e) => ({ degree: '', institution: '', university: '', start: '', end: '', grade: '', details: '', ...e }));
  const links = (v) => (Array.isArray(v) ? v.filter((l) => l && typeof l === 'object').map((l) => ({ label: l.label || '', url: l.url || '' })) : []);
  out.links = links(p.links);
  out.item_links = Array.isArray(p.item_links) ? p.item_links.filter((l) => l && typeof l === 'object').map((l) => ({ section: '', item: '', label: '', url: '', ...l })) : [];
  out.projects = out.projects.map((e) => {
    const pl = links(e.links);
    // older profiles have a single `url`; show it as the first link
    if (e.url && !pl.some((l) => l.url.replace(/\/$/, '') === e.url.replace(/\/$/, ''))) pl.unshift({ label: '', url: e.url });
    return { title: '', description: '', url: '', ...e, links: pl, technologies: Array.isArray(e.technologies) ? e.technologies : [] };
  });
  return out;
}

export function setIn(obj, path, value) {
  if (!path.length) return value;
  const [k, ...rest] = path;
  const copy = Array.isArray(obj) ? obj.slice() : { ...(obj || {}) };
  copy[k] = setIn(copy[k], rest, value);
  return copy;
}

export function getIn(obj, path) {
  return path.reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
}

/** Default search request derived from the candidate snapshot (what the profile already says). */
export function defaultSearchRequest(snap) {
  return {
    locations: snap ? snap.locations.map((p) => p.city || p.country).filter(Boolean) : [],
    work_modes: snap ? [...snap.work_modes] : [],
    role_focus: [],
    include_international: snap ? !!snap.open_to_international : false,
  };
}
