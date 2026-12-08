"""
Market insights from data the app already has — no outside service, no AI, nothing estimated.

Everything is computed from the open profile's stored postings (salary, skills and experience read from each job
description) plus the researched watchlist. Every number carries its sample size; groups with fewer than MIN_N
postings are hidden and reported as "not enough data" instead of shown as if they meant something. Salaries are only
taken from postings that state one in rupees; the rest are counted but never guessed.
"""

from __future__ import annotations

import re
import statistics
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from jobhunterx import storage
from jobhunterx.discovery import watchlist
from jobhunterx.domain.candidate import CandidateProfile, norm_term
from jobhunterx.domain.job import JobPosting

MIN_N = 3
MAX_ROWS = 5000

# Level words in job titles (the seniority ladder, not a list of roles): removed to group "Senior Data Engineer" with
# "Data Engineer". Roman numerals and level numbers ("SDE II", "Engineer 2") go too.
_LEVEL = {"senior", "sr", "junior", "jr", "lead", "principal", "staff", "intern", "internship", "trainee", "graduate",
          "fresher", "freshers", "entry", "level", "associate", "i", "ii", "iii", "iv", "mid", "head"}


def title_family(title: str) -> str:
    """'Senior Software Engineer II - Payments (Bengaluru)' -> 'software engineer'. Vocabulary-free apart from level words."""
    t = (title or "").lower()
    t = re.split(r"\s[-–|/:]\s|\(|\[|,", t, maxsplit=1)[0]
    words = [w for w in re.findall(r"[a-z0-9+#.]+", t) if w not in _LEVEL and not re.fullmatch(r"\d+", w)]
    return " ".join(words).strip(" .") or ""


def experience_band(min_years: Optional[float]) -> str:
    if min_years is None:
        return "not stated"
    if min_years < 1:
        return "0-1 yrs"
    if min_years < 3:
        return "1-3 yrs"
    if min_years < 5:
        return "3-5 yrs"
    return "5+ yrs"


def salary_lpa(job: JobPosting) -> Optional[float]:
    """Annual pay in lakhs (midpoint of the stated range), only for postings that state rupees."""
    s = job.salary
    if s is None:
        return None
    cur = (s.currency or "").upper()
    if cur and cur != "INR":
        return None
    if not cur and not re.search(r"₹|\binr\b|\brs\.?\b|lpa|lakh|lac", (s.raw or "").lower()):
        return None
    lo, hi = s.annual_min(), s.annual_max()
    vals = [v for v in (lo, hi) if v]
    if not vals:
        return None
    mid = sum(vals) / len(vals)
    lpa = mid / 100000 if mid >= 1000 else mid          # amounts under 1000 are already in lakhs
    return round(lpa, 2) if 0.5 <= lpa <= 300 else None


def _pct(values: list[float], q: float) -> float:
    v = sorted(values)
    if len(v) == 1:
        return v[0]
    k = (len(v) - 1) * q
    f = int(k)
    c = min(f + 1, len(v) - 1)
    return round(v[f] + (v[c] - v[f]) * (k - f), 2)


def band(values: list[float]) -> dict:
    return {"n": len(values), "p25": _pct(values, .25), "p50": _pct(values, .5), "p75": _pct(values, .75),
            "min": round(min(values), 2), "max": round(max(values), 2)}


def _when(job: JobPosting, row: dict) -> Optional[datetime]:
    dt = job.posted_at or job.discovered_at
    if dt is None and row.get("created_at"):
        try:
            dt = datetime.fromisoformat(str(row["created_at"]).replace("Z", "+00:00"))
        except ValueError:
            return None
    if dt is not None and dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


_IMMEDIATE = re.compile(r"immediate(ly)?\s+joiner|join\s+immediately|immediate\s+join|notice\s+period\s*[:\-]?\s*(0|nil|immediate)", re.I)


def notice_bucket(job: JobPosting) -> str:
    d = job.requirements.notice_period_max_days
    if d is not None:
        return "immediate (≤15 days)" if d <= 15 else "≤30 days" if d <= 30 else "≤60 days" if d <= 60 else "over 60 days"
    return "immediate (≤15 days)" if _IMMEDIATE.search(job.description or "") else "not stated"


def _user_titles(profile: Optional[CandidateProfile], snap_titles: list[str]) -> list[str]:
    titles = list(profile.preferences.target_roles) if profile else []
    titles += snap_titles
    if profile and profile.suggested_role:
        titles.append(profile.suggested_role)
    if profile:
        titles += [e.role for e in profile.experience[:2] if e.role]
    return list(dict.fromkeys(f for f in (title_family(t) for t in titles) if f))


def _family_matches(fam: str, mine: list[str]) -> bool:
    if not fam:
        return False
    fw = set(fam.split())
    for m in mine:
        mw = set(m.split())
        if fam == m or (mw and mw <= fw) or (fw and fw <= mw):
            return True
        if len(fw & mw) / max(1, len(fw | mw)) >= 0.5:
            return True
    return False


def _user_years(profile: Optional[CandidateProfile], snap_years: Optional[float]) -> Optional[float]:
    if profile and profile.preferences.years_experience_override is not None:
        return float(profile.preferences.years_experience_override)
    return snap_years


def compute(rows: list[dict], profile: Optional[CandidateProfile], *, snap_titles: list[str] = (),
            snap_years: Optional[float] = None, now: Optional[datetime] = None) -> dict:
    """The whole market view. Pure: rows are stored job rows."""
    now = now or datetime.now(timezone.utc)
    jobs: list[tuple[JobPosting, dict]] = []
    for row in rows:
        posting, _m = storage.row_to_objects(row)
        jobs.append((posting, row))
    mine = _user_titles(profile, list(snap_titles))
    years = _user_years(profile, snap_years)

    salaried = [(j, r, salary_lpa(j)) for j, r in jobs]
    salaried = [(j, r, s) for j, r, s in salaried if s is not None]

    def groups(key_fn) -> tuple[list[dict], int]:
        g: dict[str, list[float]] = defaultdict(list)
        for j, _r, s in salaried:
            g[key_fn(j)].append(s)
        shown = [{"group": k, **band(v)} for k, v in g.items() if k and len(v) >= MIN_N]
        hidden = sum(1 for k, v in g.items() if k and len(v) < MIN_N)
        shown.sort(key=lambda x: (-x["n"], x["group"]))
        return shown, hidden

    by_title, hidden_t = groups(lambda j: title_family(j.title))
    by_exp, hidden_e = groups(lambda j: experience_band(j.requirements.experience_min))

    # skills in jobs like the ones the person targets (all such jobs, salary or not)
    relevant = [(j, r) for j, r in jobs if _family_matches(title_family(j.title), mine)] if mine else []
    skill_count: Counter = Counter()
    spelling: dict[str, Counter] = defaultdict(Counter)
    for j, _r in relevant:
        seen = set()
        for s in [*j.requirements.required_skills, *j.requirements.preferred_skills]:
            k = norm_term(s)
            if k and k not in seen:
                seen.add(k)
                skill_count[k] += 1
                spelling[k][s.strip()] += 1
    top_skills = [{"skill": spelling[k].most_common(1)[0][0], "jobs": n, "share": round(n / len(relevant), 3)}
                  for k, n in skill_count.most_common(20)]

    # skills and pay: median LPA of salaried postings with vs without the skill (n >= MIN_N on both sides)
    pay_pool = [(j, s) for j, _r, s in salaried if not mine or _family_matches(title_family(j.title), mine)]
    if len(pay_pool) < 2 * MIN_N:
        pay_pool = [(j, s) for j, _r, s in salaried]
        pay_scope = "all salaried postings"
    else:
        pay_scope = "salaried postings like your target titles"
    skill_sets = [({norm_term(x) for x in [*j.requirements.required_skills, *j.requirements.preferred_skills] if x}, s)
                  for j, s in pay_pool]
    pay_spell: dict[str, Counter] = defaultdict(Counter)
    for j, _s in pay_pool:
        for x in [*j.requirements.required_skills, *j.requirements.preferred_skills]:
            if norm_term(x):
                pay_spell[norm_term(x)][x.strip()] += 1
    pay_skills = []
    for k in pay_spell:
        with_ = [s for ks, s in skill_sets if k in ks]
        without = [s for ks, s in skill_sets if k not in ks]
        if len(with_) >= MIN_N and len(without) >= MIN_N:
            mw, mo = statistics.median(with_), statistics.median(without)
            pay_skills.append({"skill": pay_spell[k].most_common(1)[0][0], "median_with": round(mw, 2), "n_with": len(with_),
                               "median_without": round(mo, 2), "n_without": len(without), "difference": round(mw - mo, 2)})
    pay_skills.sort(key=lambda x: (-x["difference"], -x["n_with"]))

    # companies hiring at the person's level
    def at_level(j: JobPosting, r: dict) -> bool:
        mn = j.requirements.experience_min
        if mn is None:
            return j.seniority.value in ("intern", "entry", "junior", "unknown")
        return mn <= (years if years is not None else 1.0) + 1.0

    hiring = {30: Counter(), 90: Counter()}
    for j, r in jobs:
        dt = _when(j, r)
        if dt is None or not at_level(j, r) or not j.company or j.company.lower() == "unknown company":
            continue
        age = now - dt
        for d in (30, 90):
            if age <= timedelta(days=d):
                hiring[d][j.company] += 1
    companies = {f"last_{d}_days": [{"company": c, "postings": n} for c, n in hiring[d].most_common(15)] for d in (30, 90)}

    # watchlist: researched employers that hire early-career people, with their stated pay signal (not computed)
    wl = []
    for c in watchlist.load():
        if c.hires_early_career not in ("yes", "some") or c.verdict == "avoid":
            continue
        titles = [t for t in c.role_titles_seen if not mine or _family_matches(title_family(t), mine)]
        if mine and not titles:
            continue
        wl.append({"company": c.name, "cities": c.cities, "hires_early_career": c.hires_early_career,
                   "pay_signal": c.pay_signal or "unknown", "role_titles_seen": titles[:4],
                   "dsa_heavy_interviews": c.dsa_heavy_interviews, "researched_on": c.researched_on})
    wl.sort(key=lambda x: (x["hires_early_career"] != "yes", x["company"].lower()))

    # your CTC vs market
    ctc = None
    if profile is not None:
        qa = profile.qa_memory
        cur, exp = qa.current_total_lpa, qa.expected_ctc_lpa
        exp_band = experience_band(years) if years is not None else None
        comp_pool = [s for j, _r, s in salaried if _family_matches(title_family(j.title), mine)
                     and (exp_band is None or experience_band(j.requirements.experience_min) in (exp_band, "not stated"))]
        scope = "postings like your titles at your experience band"
        if len(comp_pool) < MIN_N:
            comp_pool = [s for j, _r, s in salaried if _family_matches(title_family(j.title), mine)]
            scope = "postings like your titles (any experience)"
        if len(comp_pool) < MIN_N:
            comp_pool, scope = [], ""
        mk = band(comp_pool) if comp_pool else None

        def position(v: Optional[float]) -> Optional[dict]:
            if v is None or not comp_pool:
                return None
            below = sum(1 for x in comp_pool if x < v)
            return {"value": v, "percentile": round(100 * below / len(comp_pool)),
                    "vs_median": round(v - mk["p50"], 2)}
        ctc = {"current_lpa": cur, "expected_lpa": exp, "market": mk, "scope": scope,
               "current": position(cur), "expected": position(exp),
               "status": "ok" if mk else "not_enough_data",
               "message": "" if mk else f"Fewer than {MIN_N} stored postings like your titles state a salary in rupees."}

    # notice-period demand
    nb = Counter(notice_bucket(j) for j, _r in jobs)
    stated = sum(n for k, n in nb.items() if k != "not stated")
    notice = {"n": len(jobs), "stated": stated, "buckets": [{"bucket": k, "jobs": n} for k, n in nb.most_common()],
              "immediate_share": round(nb.get("immediate (≤15 days)", 0) / len(jobs), 3) if jobs else None,
              "immediate_share_of_stated": round(nb.get("immediate (≤15 days)", 0) / stated, 3) if stated else None}

    return {
        "min_n": MIN_N, "jobs_total": len(jobs), "jobs_with_salary": len(salaried),
        "your_title_families": mine, "your_years": years,
        "salary_by_title": {"groups": by_title, "hidden_groups": hidden_t},
        "salary_by_experience": {"groups": by_exp, "hidden_groups": hidden_e},
        "top_skills": {"n": len(relevant), "skills": top_skills,
                       "status": "ok" if len(relevant) >= MIN_N else "not_enough_data"},
        "pay_skills": {"n": len(pay_pool), "scope": pay_scope, "skills": pay_skills[:15],
                       "status": "ok" if pay_skills else "not_enough_data"},
        "hiring_companies": companies,
        "watchlist_early_career": wl[:20],
        "ctc": ctc,
        "notice_period": notice,
        "status": "ok" if jobs else "no_jobs",
    }


async def market(profile: Optional[CandidateProfile]) -> dict:
    rows = await storage.list_rows("posting_json IS NOT NULL", order="created_at DESC", limit=MAX_ROWS)
    snap = await storage.get_snapshot(profile.content_hash()) if profile else None
    years = None
    if snap is not None:
        years = snap.professional_years or snap.total_years
    return compute(rows, profile, snap_titles=snap.target_titles if snap else [], snap_years=years)
