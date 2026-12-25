"""
Stages 9–12 — Candidate matching, hard constraints, soft relevance, and an
explainable score.

Inputs are already-understood objects (CandidateSnapshot, JobPosting with
verified Requirements, a role-fit judgement). This module contains no
domain vocabulary: it only compares what the candidate has with what the
job asks for, using the tunable `Policy`.

Key property: hard constraints are evaluated first and a failed one caps the
score (`Policy.hard_fail_score_cap`). A Senior role asking for 8+ years can
share every keyword with a 1.5-year candidate's resume and still be
reported as incompatible — for the right, stated reason.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from datetime import datetime, timezone
from typing import Optional

from jobhunterx.domain.candidate import CandidateSnapshot, SkillEvidence, norm_term
from jobhunterx.domain.common import Seniority, WorkMode
from jobhunterx.domain.job import JobPosting
from jobhunterx.domain.match import ConstraintResult, ExperienceFit, MatchAssessment, ScoreComponent
from jobhunterx.intelligence.places import country_key
from jobhunterx.intelligence.policy import Policy, get_policy
from jobhunterx.intelligence import scam as scam_rules
from jobhunterx.intelligence.reach import assess_reach
from jobhunterx.intelligence.text import term_in_text, tokens

ENGINE_VERSION = "match-v8"   # v8: country codes and country-only postings, internships, a floor on required skills. v7: early career: "good" needs evidence on level and skills; old posts warned

# Warnings whose dimension is already a scored component (a stretch on experience lowers "Experience fit"): they
# explain the score, they don't multiply it down a second time. Only warnings about things the components don't
# measure (a stale posting, a mandatory skill only related, notice period, pay, scam signals) do.
_SCORED_WARN_KEYS = {"role", "experience", "seniority", "location", "employment_type", "company"}

_EDU_ORDER = ["none", "diploma", "bachelor", "master", "phd"]


# ---------------------------------------------------------------------------
# Skill coverage
# ---------------------------------------------------------------------------

def _skill_credit(name: str, aliases: list[str], snapshot: CandidateSnapshot, pol: Policy,
                  index: dict[str, SkillEvidence], candidate_text: str = "",
                  link: Optional[dict] = None) -> tuple[float, Optional[SkillEvidence], bool]:
    """Return (credit 0–1, candidate skill matched, via_adjacent)."""
    forms = {norm_term(x) for x in [name, *aliases] if x}
    for f in forms:
        if f in index:
            return index[f].strength or pol.credit_listed_only, index[f], False
    # the AI-judged link (same skill under another name / related experience), see intelligence/skill_links.py
    via = (link or {}).get("via", "")
    ev = index.get(norm_term(via))
    if ev and link.get("relation") == "same":
        return ev.strength or pol.credit_listed_only, ev, False
    if ev and link.get("relation") == "related":
        return pol.credit_adjacent * max(ev.strength, pol.credit_listed_only), ev, True
    if via and not ev and link.get("relation") in ("same", "related"):
        # met by the candidate's degree, a job they held or a project (not a skills-list entry): "education: …",
        # "experience: …", "project: …"
        kind = via.split(":", 1)[0].strip().lower()
        base = pol.credit_professional if kind in ("education", "experience") else pol.credit_project
        if link.get("relation") == "same":
            return base, None, False
        return pol.credit_adjacent * base, SkillEvidence(name=via, key=norm_term(via)), True
    for s in snapshot.skills:
        if forms & {norm_term(a) for a in s.adjacent}:
            return pol.credit_adjacent * max(s.strength, pol.credit_listed_only), s, True
    # named in the candidate's own experience / project text, just not in the skills list
    if candidate_text and any(len(f) > 1 and term_in_text(f, candidate_text) for f in forms):
        return pol.credit_listed_only, None, False
    return 0.0, None, False


def _is_basic(name: str, links: Optional[dict[str, dict]]) -> bool:
    return ((links or {}).get(name) or {}).get("relation") == "basic"


def _coverage(skills: list[str], aliases: dict[str, list[str]], snapshot: CandidateSnapshot, pol: Policy,
              candidate_text: str = "", links: Optional[dict[str, dict]] = None):
    index = snapshot.skill_index()
    matched, partial, missing, credits = [], [], [], []
    for name in skills:
        if _is_basic(name, links):          # Git, debugging, teamwork: has it, but it says nothing about THIS job
            matched.append(name)
            continue
        c, ev, adj = _skill_credit(name, aliases.get(name, []), snapshot, pol, index, candidate_text, (links or {}).get(name))
        credits.append(c)
        if c and not adj:
            matched.append(name)
        elif c:
            partial.append((name, ev.name if ev else ""))
        else:
            missing.append(name)
    score = sum(credits) / len(credits) if credits else None
    return score, matched, partial, missing


# ---------------------------------------------------------------------------
# Responsibility overlap (TF-IDF cosine; IDF from the job corpus, not a stopword list)
# ---------------------------------------------------------------------------

def build_idf(documents: list[str]) -> dict[str, float]:
    n = max(1, len(documents))
    df: Counter = Counter()
    for d in documents:
        df.update(set(tokens(d)))
    return {t: math.log((n + 1) / (c + 1)) + 1.0 for t, c in df.items()}


def cosine(a: str, b: str, idf: dict[str, float]) -> float:
    default = max(idf.values()) if idf else 1.0
    va = Counter(tokens(a))
    vb = Counter(tokens(b))
    if not va or not vb:
        return 0.0
    wa = {t: (1 + math.log(c)) * idf.get(t, default) for t, c in va.items()}
    wb = {t: (1 + math.log(c)) * idf.get(t, default) for t, c in vb.items()}
    dot = sum(wa[t] * wb[t] for t in wa.keys() & wb.keys())
    na = math.sqrt(sum(v * v for v in wa.values()))
    nb = math.sqrt(sum(v * v for v in wb.values()))
    return dot / (na * nb) if na and nb else 0.0


def candidate_work_text(profile_dict: dict) -> str:
    parts = []
    for e in profile_dict.get("experience", []) or []:
        parts += [e.get("role", ""), *e.get("bullets", [])]
    for p in profile_dict.get("projects", []) or []:
        parts += [p.get("title", ""), p.get("description", ""), " ".join(p.get("technologies", []))]
    parts.append(profile_dict.get("summary", ""))
    return "\n".join(x for x in parts if x)


def candidate_evidence(profile_dict: dict) -> list[str]:
    """The candidate's degrees, jobs, projects and certifications as short lines, for judging requirements that a
    skills list can't answer ("Bachelor's in CS", "Built and deployed a RAG pipeline")."""
    out = []
    for e in profile_dict.get("education", []) or []:
        bits = [e.get("degree", ""), e.get("institution", ""), e.get("university", "")]
        line = ", ".join(b for b in bits if b)
        if line:
            out.append(f"education: {line}")
    for e in profile_dict.get("experience", []) or []:
        if e.get("role") or e.get("company"):
            out.append(f"experience: {e.get('role', '')} @ {e.get('company', '')}".strip())
    for p in profile_dict.get("projects", []) or []:
        if p.get("title"):
            tech = ", ".join(p.get("technologies", [])[:8])
            out.append(f"project: {p['title']}" + (f" ({tech})" if tech else ""))
    for c in (profile_dict.get("certifications", []) or [])[:8]:
        out.append(f"certification: {c}")
    return out[:40]


# ---------------------------------------------------------------------------
# Location
# ---------------------------------------------------------------------------

def _place_forms(snapshot: CandidateSnapshot) -> tuple[set[str], set[str]]:
    cities, countries = set(), set()
    for p in snapshot.locations:
        for f in [p.city, *p.aliases]:
            if f:
                cities.add(norm_term(f))
        if p.country:
            countries.add(norm_term(p.country))
    if snapshot.home_country:
        countries.add(norm_term(snapshot.home_country))
    return cities, countries


_WORLDWIDE = re.compile(r"(?i)\b(anywhere|worldwide|global(ly)?|international|any location|all locations)\b")


def _only_country(loc_text: str, countries: set[str]) -> bool:
    """'India' or 'IN; India' — no city, state or office named."""
    keys = {country_key(c) for c in countries}
    parts = [p.strip() for p in re.split(r"[;,/|()]| - ", loc_text) if p.strip()]
    return all(country_key(p) in keys for p in parts)


def _location_check(snapshot: CandidateSnapshot, job: JobPosting) -> tuple[ConstraintResult, float]:
    cities, countries = _place_forms(snapshot)
    home = country_key(snapshot.home_country)
    loc_text = "; ".join([job.location_raw, *job.locations])
    job_cities = {norm_term(c) for c in job.locations if c}
    job_countries = {country_key(c) for c in job.countries if c}
    # Candidate place names (incl. AI-provided aliases) found in the job's location text.
    city_hits = {c for c in cities if term_in_text(c, loc_text)}
    country_hits = {c for c in countries if term_in_text(c, loc_text)} | (job_countries & {country_key(c) for c in countries})
    modes = set(snapshot.work_modes)

    def res(status, detail, pref):
        return ConstraintResult(key="location", label="Location & work mode", status=status, detail=detail), pref

    if job.work_mode == WorkMode.REMOTE:
        restricted = {country_key(c) for c in job.remote_countries if c}
        named = list(job.remote_countries)
        # "Remote · Belgium" with no "worldwide/anywhere" means remote within Belgium, not open to the world.
        if not restricted and job_countries and not _WORLDWIDE.search(loc_text):
            restricted, named = job_countries, list(job.countries)
        if restricted and home and home not in restricted:
            if snapshot.open_to_international:
                return res("warn", f"Remote, but limited to {', '.join(named)}.", 0.4)
            return res("fail", f"Remote only for {', '.join(named)} — not open to candidates in {snapshot.home_country}.", 0.0)
        if WorkMode.REMOTE not in modes:
            return res("warn", "Remote role, but you prefer on-site/hybrid work.", 0.6)
        return res("pass", "Remote" + (" (eligible from your country)" if restricted else "") + ".", 1.0)

    if not job_cities and not job_countries and not loc_text.strip(" ;"):
        return res("unknown", "The posting does not state a location.", get_policy().unknown_component)

    if job.work_mode in (WorkMode.ONSITE, WorkMode.HYBRID) and job.work_mode not in modes:
        if modes == {WorkMode.REMOTE}:
            return res("fail", f"{job.work_mode.value.title()} role; you only accept remote work.", 0.0)
    if city_hits or job_cities & cities:
        where = ", ".join(sorted(c.title() for c in (city_hits or job_cities & cities)))
        return res("pass", f"{job.work_mode.value.title() if job.work_mode != WorkMode.UNKNOWN else 'Located'} in {where} — one of your locations.", 1.0)
    if not cities and (country_hits or not job_countries):
        return res("pass", "In your country (no preferred cities set).", 0.8)

    if country_hits and not job_cities and _only_country(loc_text, countries):
        return res("unknown", f"The posting names only the country ({snapshot.home_country}) — check which city.", 0.6)

    label = ", ".join(job.locations or job.countries) or job.location_raw
    if job_countries:
        domestic = bool(country_hits)
    else:
        domestic = True if country_hits else None          # None = country unclear
    if domestic is not False and snapshot.willing_to_relocate:
        return res("warn", f"In {label} — outside your preferred cities, but you are open to relocating.", 0.5)
    if domestic is False and snapshot.open_to_international:
        return res("warn", f"In {label} (abroad) — you are open to international roles.", 0.4)
    if domestic is False:
        return res("fail", f"In {label} (outside {snapshot.home_country or 'your country'}) — you are not open to international roles.", 0.0)
    if domestic is None:
        return res("fail", f"In {label} — not one of your locations.", 0.0)
    return res("fail", f"In {label} — not one of your locations and you are not open to relocating.", 0.0)


# ---------------------------------------------------------------------------
# Main assessment
# ---------------------------------------------------------------------------

def floor_track_on() -> bool:
    from jobhunterx.config.settings import get_settings
    return bool(getattr(get_settings(), "fresher_floor_track", True))


def early_career(snapshot: CandidateSnapshot) -> bool:
    """Under ~3 years: recruiters' databases filter these candidates out by years, so postings need a different reading."""
    return snapshot.professional_years < 3 or Seniority.INTERN.rank <= snapshot.seniority.rank <= Seniority.JUNIOR.rank


def recruiter_years(snapshot: CandidateSnapshot) -> float:
    """Experience as recruiters' systems count it: dated internships included (LinkedIn and Naukri add them up)."""
    return max(snapshot.professional_years, snapshot.total_years,
               snapshot.professional_years + snapshot.internship_years)


def years_label(years: float, with_internships: bool) -> str:
    months = int(round(years * 12))
    y, m = divmod(months, 12)
    text = (f"{y} yr" + ("s" if y != 1 else "") if y else "") + (f" {m} mo" if m else "")
    return (text.strip() or "0 mo") + (" (incl. internships)" if with_internships else "")


def experience_band(req_min: float, req_max: Optional[float], years: float) -> tuple[str, str]:
    """How reachable a posting is for someone with `years` (early career only). Returns (band, advice).

    Posted years are often a wish, not a rule: Naukri itself counts 0-3 years as "fresher", and studies of entry-level
    postings find most ask for more experience than the people they hire have. But recruiters' database searches use
    years as a hard filter, so a below-range candidate is found only by applying directly or through a person. The bands
    are a calibration (docs/research/freshers-getting-shortlisted.md), not a measured rate."""
    gap = req_min - years
    if gap <= 0.5:
        return "reachable", "Your experience fits this posting."
    if req_min <= 1.0 or gap <= 1.0:
        return "direct", ("Apply on the company's own site or with a referral — recruiters searching resume databases "
                          "filter by years, so don't wait to be found.")
    if gap <= 2.0:                        # a fresher on "2+", or 1.5 years on "3+"
        return "stretch", ("A stretch: worth it with a referral and one project that proves the core skill. "
                           "A cold application alone is a long shot.")
    return "out_of_range", ""


def assess(
    snapshot: CandidateSnapshot,
    job: JobPosting,
    *,
    role_fit: tuple[float, str, str, str] = (0.0, "", "", "fallback"),
    candidate_text: str = "",
    idf: Optional[dict[str, float]] = None,
    now: Optional[datetime] = None,
) -> MatchAssessment:
    pol = get_policy()
    now = now or datetime.now(timezone.utc)
    req = job.requirements
    constraints: list[ConstraintResult] = []
    comps: list[ScoreComponent] = []
    strengths: list[str] = []
    gaps: list[str] = []
    unknowns: list[str] = []
    years = snapshot.professional_years
    early = early_career(snapshot)
    job_track = "main"
    closeness, track, fit_reason, fit_method = role_fit
    unknown: set[str] = set()     # components with no information: left out of the average, not scored as 0.5

    # --- 1. Role track -----------------------------------------------------
    if closeness < pol.role_fail_below:
        constraints.append(ConstraintResult(key="role", label="Career track", status="fail",
                                            detail=f"Different career track: {fit_reason or job.title}"))
    elif closeness < pol.role_warn_below:
        constraints.append(ConstraintResult(key="role", label="Career track", status="warn",
                                            detail=f"Adjacent to your track ({track}): {fit_reason}".strip()))
    else:
        constraints.append(ConstraintResult(key="role", label="Career track", status="pass",
                                            detail=f"Matches your track: {track}. {fit_reason}".strip()))
        strengths.append(f"Role aligns with your {track} track")
    comps.append(ScoreComponent(key="role_alignment", label="Role alignment", weight=pol.weights.role_alignment,
                                score=closeness, detail=fit_reason or track or "—"))

    # --- 2. Experience -----------------------------------------------------
    exp = ExperienceFit(required_min=req.experience_min, required_max=req.experience_max, candidate_years=years)
    if early:
        ry = recruiter_years(snapshot)
        exp.candidate_label = years_label(ry, ry > years + 0.05)
    if req.experience_min is not None and early:
        ry = recruiter_years(snapshot)
        band_txt = f"{req.experience_min:g}" + (f"–{req.experience_max:g}" if req.experience_max is not None else "+")
        exp.band, exp.advice = experience_band(req.experience_min, req.experience_max, ry)
        exp.gap_years = max(0.0, round(req.experience_min - ry, 1))
        you = exp.candidate_label
        if exp.band == "reachable":
            exp.fit = "within"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="pass",
                                                detail=f"Asks for {band_txt} years; you have {you}."))
            strengths.append(f"Experience fits ({band_txt} yrs asked, you have {you})")
            es = 1.0
        elif exp.band == "direct":
            exp.fit = "under"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="warn", hard=False,
                                                detail=f"Asks for {band_txt} years; you have {you} — reachable by applying "
                                                       f"directly or with a referral."))
            es = 0.75
        elif exp.band == "stretch":
            exp.fit = "under"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="warn", hard=False,
                                                detail=f"Asks for {band_txt} years; you have {you} — stretch, referral preferred."))
            gaps.append(f"About {exp.gap_years:g} years under the {band_txt}-year ask — needs a referral and a proof project")
            es = 0.5
        else:
            exp.fit = "under"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="fail",
                                                detail=f"Requires {band_txt} years; you have {you}."))
            es = max(0.0, 1 - exp.gap_years / max(1.0, req.experience_min))
        comps.append(ScoreComponent(key="experience_fit", label="Experience fit", weight=pol.weights.experience_fit,
                                    score=es, detail=f"{band_txt} yrs asked · you {you}"))
    elif req.experience_min is not None:
        gap = round(req.experience_min - years, 1)
        exp.gap_years = max(0.0, gap)
        band = f"{req.experience_min:g}" + (f"–{req.experience_max:g}" if req.experience_max is not None else "+")
        fail_gap = max(pol.experience_fail_gap_years, pol.experience_fail_gap_ratio * req.experience_min)
        if gap >= fail_gap:
            exp.fit = "under"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="fail",
                                                detail=f"Requires {band} years; you have ~{years:g}."))
        elif gap > pol.experience_warn_gap_years:
            exp.fit = "under"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="warn",
                                                detail=f"Requires {band} years; you have ~{years:g} (stretch)."))
            gaps.append(f"About {gap:g} years short of the {band}-year requirement")
        elif req.experience_max is not None and years > req.experience_max + pol.experience_fail_gap_years:
            exp.fit = "over"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="warn", hard=False,
                                                detail=f"Asks for {band} years; you have ~{years:g} (may be under-levelled)."))
        else:
            exp.fit = "within"
            constraints.append(ConstraintResult(key="experience", label="Experience", status="pass",
                                                detail=f"Requires {band} years; you have ~{years:g}."))
            strengths.append(f"Experience fits ({band} yrs required, you have ~{years:g})")
        if gap <= 0:
            over = years - req.experience_max if req.experience_max is not None else 0
            es = 1.0 if over <= 0 else max(0.6, 1 - 0.08 * over)
        else:
            es = max(0.0, 1 - gap / max(1.0, req.experience_min))
        comps.append(ScoreComponent(key="experience_fit", label="Experience fit", weight=pol.weights.experience_fit,
                                    score=es, detail=f"{band} yrs required · you ~{years:g}"))
    else:
        constraints.append(ConstraintResult(key="experience", label="Experience", status="unknown",
                                            detail="The posting does not state an experience requirement."))
        unknowns.append("Experience requirement not stated")
        unknown.add("experience_fit")
        comps.append(ScoreComponent(key="experience_fit", label="Experience fit", weight=pol.weights.experience_fit,
                                    score=pol.unknown_component, detail="Not stated — judged by seniority instead"))

    # --- 3. Seniority ------------------------------------------------------
    js, cs = job.seniority, snapshot.seniority
    if js == Seniority.UNKNOWN or cs == Seniority.UNKNOWN:
        constraints.append(ConstraintResult(key="seniority", label="Seniority", status="unknown",
                                            detail="Seniority level could not be determined."))
        sen_score = pol.unknown_component
        unknown.add("seniority_alignment")
    else:
        diff = js.rank - cs.rank
        if early and diff >= pol.seniority_warn_steps and js.rank <= Seniority.MID.rank \
                and exp.band in ("reachable", "direct", "stretch"):
            # the years decide; a "mid" label on the same posting does not make it twice as far. A senior label does.
            constraints.append(ConstraintResult(key="seniority", label="Seniority", status="warn", hard=False,
                                                detail=f"{js.value.title()}-level title, but the years asked are not out of reach."))
            sen_score = 0.6
        elif diff >= pol.seniority_fail_steps:
            constraints.append(ConstraintResult(key="seniority", label="Seniority", status="fail",
                                                detail=f"{js.value.title()}-level role; you are at {cs.value} level."))
            sen_score = 0.1
        elif diff >= pol.seniority_warn_steps:
            constraints.append(ConstraintResult(key="seniority", label="Seniority", status="warn",
                                                detail=f"{js.value.title()}-level role — one step above your {cs.value} level."))
            sen_score = 0.6
        elif -diff >= pol.seniority_overlevel_warn_steps:
            constraints.append(ConstraintResult(key="seniority", label="Seniority", status="warn", hard=False,
                                                detail=f"{js.value.title()}-level role — well below your {cs.value} level."))
            sen_score = 0.5
        else:
            constraints.append(ConstraintResult(key="seniority", label="Seniority", status="pass",
                                                detail=f"{js.value.title()}-level role fits your {cs.value} level."))
            sen_score = 1.0 if diff == 0 else 0.85
    comps.append(ScoreComponent(key="seniority_alignment", label="Seniority alignment",
                                weight=pol.weights.seniority_alignment, score=sen_score,
                                detail=f"Job: {js.value} · You: {cs.value}"))

    # --- 4. Location -------------------------------------------------------
    loc_c, loc_pref = _location_check(snapshot, job)
    constraints.append(loc_c)
    if loc_c.status == "unknown":
        unknowns.append("Location not stated")
        unknown.add("location_preference")
    comps.append(ScoreComponent(key="location_preference", label="Location preference",
                                weight=pol.weights.location_preference, score=loc_pref, detail=loc_c.detail))

    # --- 5. Skills ---------------------------------------------------------
    partial_method = req.method != "llm"
    req_score, matched_r, partial_r, missing_r = _coverage(req.required_skills, req.skill_aliases, snapshot, pol,
                                                           candidate_text or "", req.skill_links)
    pref_score, matched_p, partial_p, missing_p = _coverage(req.preferred_skills, req.skill_aliases, snapshot, pol,
                                                            candidate_text or "", req.skill_links)
    if partial_method:
        unknowns.append("Job requirements could not be fully analysed (AI unavailable) — skill coverage is partial")
        unknown.update({"skills_required", "skills_preferred"})
        comps.append(ScoreComponent(key="skills_required", label="Required skills", weight=pol.weights.skills_required,
                                    score=pol.unknown_component,
                                    detail=f"{len(matched_r)} of your skills appear in the posting; full requirements unknown"))
    elif req_score is None:
        unknowns.append("No explicit skill requirements found")
        unknown.add("skills_required")
        comps.append(ScoreComponent(key="skills_required", label="Required skills", weight=pol.weights.skills_required,
                                    score=pol.unknown_component, detail="No explicit skill requirements"))
    else:
        total = len(req.required_skills)
        comps.append(ScoreComponent(key="skills_required", label="Required skills", weight=pol.weights.skills_required,
                                    score=req_score,
                                    detail=f"{len(matched_r)}/{total} matched" + (f", {len(partial_r)} partially" if partial_r else "")))
        if matched_r:
            strengths.append(f"{len(matched_r)}/{total} required skills demonstrated ({', '.join(matched_r[:5])})")
        for name, via in partial_r[:3]:
            gaps.append(f"{name}: not shown directly (related: {via})")
        for name in missing_r[:5]:
            gaps.append(f"{name} not demonstrated in your profile")
    if pref_score is None:
        unknown.add("skills_preferred")
    comps.append(ScoreComponent(key="skills_preferred", label="Preferred skills", weight=pol.weights.skills_preferred,
                                score=pref_score if pref_score is not None and not partial_method else pol.unknown_component,
                                detail=f"{len(matched_p)}/{len(req.preferred_skills)} nice-to-haves" if req.preferred_skills else "None listed"))

    must = [m for m in req.must_have_skills if not _is_basic(m, req.skill_links)]
    if must and not partial_method:
        must_partial = [m for m in must if any(m == n for n, _ in partial_r)]
        # An AI-judged "related" link (Docker for Kubernetes) softens the score, but it does not meet a skill the
        # employer insists on; related experience the candidate declared themselves still counts as a warning.
        guessed = [m for m in must_partial if ((req.skill_links or {}).get(m) or {}).get("relation") == "related"]
        must_missing = [m for m in must if m in missing_r] + guessed
        must_partial = [m for m in must_partial if m not in guessed]
        # A short must-have list is what the employer really insists on: any gap rules the job out. A long one is usually
        # the whole tool list marked "mandatory" by the job reader — a missing item there is a gap to show (it already
        # lowers the score), and only most of the list missing rules the job out.
        # In a long list only skills with no link at all count against; related experience is a gap to show.
        gap_size = len(must_missing) - len(guessed)
        hard = bool(must_missing) and (len(must) <= 3 or (len(must_missing) >= 2 and gap_size / len(must) >= 0.5))
        if must_missing and not hard:
            constraints.append(ConstraintResult(key="must_have", label="Mandatory skills", status="warn",
                                                detail=f"Mandatory: {', '.join(must_missing)} — not found in your profile; "
                                                       f"you have {len(must) - len(must_missing)} of {len(must)}."))
        elif must_missing:
            constraints.append(ConstraintResult(key="must_have", label="Mandatory skills", status="fail",
                                                detail=f"Mandatory: {', '.join(must_missing)} — not found in your profile."))
        elif must_partial:
            constraints.append(ConstraintResult(key="must_have", label="Mandatory skills", status="warn",
                                                detail=f"Mandatory: {', '.join(must_partial)} — only related experience."))
        else:
            constraints.append(ConstraintResult(key="must_have", label="Mandatory skills", status="pass",
                                                detail=f"All {len(must)} mandatory skills demonstrated."))

    # --- 6. Responsibilities -----------------------------------------------
    job_work = "\n".join(req.responsibilities + req.requirement_lines) or job.description[:3000]
    if candidate_text and job_work:
        cos = cosine(job_work, candidate_text, idf or build_idf([job.description, candidate_text]))
        # TF-IDF cosine between a posting and a resume rarely gets near its "full" mark even for the same work; a
        # square-root curve keeps real overlap from reading as a weak one (0.1 -> 0.63 instead of 0.4).
        rs = min(1.0, math.sqrt(max(0.0, cos) / pol.responsibility_full_at))
        comps.append(ScoreComponent(key="responsibility_overlap", label="Responsibility overlap",
                                    weight=pol.weights.responsibility_overlap, score=rs,
                                    detail="Similarity between the job's work and your experience/projects"))
        if rs >= 0.7:
            strengths.append("Day-to-day work closely resembles your past work")
    else:
        unknown.add("responsibility_overlap")
        comps.append(ScoreComponent(key="responsibility_overlap", label="Responsibility overlap",
                                    weight=pol.weights.responsibility_overlap, score=pol.unknown_component,
                                    detail="Not enough information"))

    # --- 7. Other constraints ---------------------------------------------
    if req.education_level not in ("unknown", "none") and req.education_level in _EDU_ORDER:
        if snapshot.education_level in _EDU_ORDER:
            short = _EDU_ORDER.index(req.education_level) > _EDU_ORDER.index(snapshot.education_level)
            if short and req.education_mandatory:
                constraints.append(ConstraintResult(key="education", label="Education", status="fail",
                                                    detail=f"Requires a {req.education_level} degree."))
            elif short:
                constraints.append(ConstraintResult(key="education", label="Education", status="warn", hard=False,
                                                    detail=f"Prefers a {req.education_level} degree."))
            else:
                constraints.append(ConstraintResult(key="education", label="Education", status="pass",
                                                    detail=f"{req.education_level.title()} requirement met."))
        else:
            constraints.append(ConstraintResult(key="education", label="Education", status="unknown",
                                                detail="Your education level is unclear."))

    status = job.validation.status
    if status in ("closed", "invalid"):
        constraints.append(ConstraintResult(key="active", label="Job is open", status="fail",
                                            detail="; ".join(job.validation.notes[-2:]) or f"Posting is {status}."))
    elif status == "stale":
        constraints.append(ConstraintResult(key="active", label="Job is open", status="warn",
                                            detail="Posting looks old — it may be filled."))
    elif early and job.posted_at and (now - job.posted_at).days > pol.early_stale_after_days:
        constraints.append(ConstraintResult(key="active", label="Job is open", status="warn",
                                            detail=f"Posted {(now - job.posted_at).days} days ago — entry-level openings "
                                                   "are usually filled by then."))
    elif status == "active":
        constraints.append(ConstraintResult(key="active", label="Job is open", status="pass",
                                            detail="Confirmed live at the source."))
    else:
        constraints.append(ConstraintResult(key="active", label="Job is open", status="unknown",
                                            detail="Could not confirm the posting is still open."))
        unknowns.append("Not yet confirmed that the posting is open")

    if req.notice_period_max_days is not None and snapshot.notice_period_days is not None:
        extra = snapshot.notice_period_days - req.notice_period_max_days
        if extra > pol.notice_fail_extra_days:
            constraints.append(ConstraintResult(key="notice", label="Notice period", status="fail",
                                                detail=f"Needs joining within {req.notice_period_max_days} days; your notice is {snapshot.notice_period_days}."))
        elif extra > 0:
            constraints.append(ConstraintResult(key="notice", label="Notice period", status="warn",
                                                detail=f"Prefers ≤{req.notice_period_max_days} days; your notice is {snapshot.notice_period_days}."))

    if job.salary and snapshot.min_annual_salary and job.salary.currency and snapshot.salary_currency \
            and norm_term(job.salary.currency) == norm_term(snapshot.salary_currency):
        top = job.salary.annual_max()
        if top is not None and top < snapshot.min_annual_salary * pol.salary_fail_ratio:
            constraints.append(ConstraintResult(key="salary", label="Compensation", status="fail",
                                                detail=f"Pays up to {top:,.0f} {job.salary.currency}; your minimum is {snapshot.min_annual_salary:,.0f}."))
        elif top is not None and top < snapshot.min_annual_salary:
            constraints.append(ConstraintResult(key="salary", label="Compensation", status="warn",
                                                detail=f"Pays up to {top:,.0f} {job.salary.currency}, a bit below your minimum."))
        elif top is not None:
            constraints.append(ConstraintResult(key="salary", label="Compensation", status="pass",
                                                detail="Stated pay meets your minimum."))
    elif snapshot.min_annual_salary and not job.salary:
        unknowns.append("Compensation not stated")

    if job.company and any(norm_term(job.company) == norm_term(x) for x in snapshot.excluded_companies):
        constraints.append(ConstraintResult(key="company", label="Company", status="fail",
                                            detail=f"{job.company} is on your excluded list."))
    elif job.employer_kind == "it_services_bulk" and early and floor_track_on():
        # Large services / outsourcing employers run the biggest entry-level programmes (aptitude tests, recruitment
        # drives). They are a safety net, kept apart so their generic postings never crowd out targeted roles.
        job_track = "floor"
        constraints.append(ConstraintResult(key="company", label="Company", status="warn", hard=False,
                                            detail=f"Safety-net track: {job.company} hires early-career people in bulk "
                                                   "through tests and recruitment drives — apply on its official hiring portal."))
    elif job.employer_kind == "it_services_bulk":
        constraints.append(ConstraintResult(key="company", label="Company", status="fail",
                                            detail=f"{job.company} is a mass-recruitment services firm — "
                                                   "bulk hiring for client work, usually far from the role's real work."))

    scam = scam_rules.check(job)
    if scam.level == "critical":
        constraints.append(ConstraintResult(key="scam", label="Possible scam", status="fail",
                                            detail="Possible scam: " + scam.flags[0].detail))
    elif scam.level == "high":
        constraints.append(ConstraintResult(key="scam", label="Scam warning", status="warn", hard=False,
                                            detail="Be careful: " + "; ".join(f.detail for f in scam.flags if f.severity == "high")[:240]))

    if job.employment_type and snapshot.employment_types and job.employment_type not in snapshot.employment_types:
        # Someone already working full-time who does not accept internships gets none; a fresher is only told.
        ruled_out = job.employment_type == "internship" and years >= pol.no_internship_from_years
        constraints.append(ConstraintResult(key="employment_type", label="Employment type", hard=ruled_out,
                                            status="fail" if ruled_out else "warn",
                                            detail=f"{job.employment_type.replace('_', ' ')} — you prefer {', '.join(t.replace('_', ' ') for t in snapshot.employment_types)}."))

    # --- Score -------------------------------------------------------------
    # Average over what is KNOWN. Missing information is not half-bad evidence: a posting that doesn't state years
    # used to score 0.5 there and every such job sank to ~55. Instead the known average is pulled a little toward the
    # middle in proportion to how much is unknown (less certainty, never a free pass).
    total_w = sum(c.weight for c in comps) or 1.0
    known = [c for c in comps if c.key not in unknown]
    known_w = sum(c.weight for c in known)
    if known_w > 0:
        avg = sum(c.weight * max(0.0, min(1.0, c.score)) for c in known) / known_w
        unknown_share = 1 - known_w / total_w
        avg -= pol.unknown_shrink * unknown_share * (avg - pol.unknown_component)
    else:
        avg = pol.unknown_component
    raw = 100 * avg
    fails = [c for c in constraints if c.status == "fail" and c.hard]
    warns = [c for c in constraints if c.status == "warn"]
    penalising = [c for c in warns if c.key not in _SCORED_WARN_KEYS]
    mult = max(pol.min_warn_multiplier, pol.warn_multiplier ** len(penalising))
    score = raw * mult
    # "Strong" needs the job's skills actually read; a posting the AI couldn't analyse tops out at "good".
    if "skills_required" in unknown and req.method != "llm" and score >= pol.strong_at:
        score = pol.strong_at - 1
    # Early career: "good" is a claim that this person can get the job, so it needs evidence that the level is theirs and
    # that they have at least half of what is asked. Without it the job stays a stretch that says what is not known.
    doubt = ""
    if early and not fails and score >= pol.good_at:
        if req.experience_min is None:
            if not 0 <= js.rank <= Seniority.JUNIOR.rank:
                doubt = "Years of experience not stated and the level is unclear — check before you apply"
        elif exp.band not in ("reachable", "direct"):
            doubt = f"Asks for more years than you have ({exp.candidate_label}) — a stretch even though the work matches"
        if not doubt and not partial_method and req_score is not None and req_score < 0.5:
            doubt = f"Only {len(matched_r)} of {len(req.required_skills)} required skills shown in your profile"
        if doubt:
            score = pol.good_at - 1
            gaps.insert(0, doubt)
    if early and not fails and exp.band == "stretch" and pol.stretch_at <= score < pol.good_at and not doubt:
        # short on years AND only a partial match: nothing left that would make someone overlook the years
        doubt = "Asks for more years than you have, and the rest is only a partial match"
        gaps.insert(0, doubt)
        score = pol.stretch_at - 1
    if not fails and not partial_method and req_score is not None and req_score < pol.stretch_min_skills and score >= pol.stretch_at:
        gaps.insert(0, f"Most of what it asks for is not in your profile (shown: {len(matched_r)} of {len(req.required_skills)} required skills)")
        score = pol.stretch_at - 1
    if fails:
        # Scale into [0, cap] so incompatible jobs stay ordered by how close they were.
        score = score * pol.hard_fail_score_cap / 100
        verdict = "incompatible"
    elif score >= pol.strong_at:
        verdict = "strong"
    elif score >= pol.good_at:
        verdict = "good"
    elif score >= pol.stretch_at:
        verdict = "stretch"
    else:
        verdict = "weak"

    for w in warns:
        if w.key not in ("experience",) and w.detail not in gaps:
            gaps.append(w.detail)

    if fails:
        headline = "Not a fit: " + "; ".join(f.detail for f in fails[:2])
    elif verdict in ("strong", "good"):
        headline = (strengths[0] if strengths else "Good overall alignment") + (f" · {len(warns)} caution(s)" if warns else "")
    else:
        headline = (gaps[0] if gaps else "Partial alignment")

    return MatchAssessment(
        score=int(round(score)),
        verdict=verdict,
        headline=headline[:200],
        hard_constraints=constraints,
        components=[c.model_copy(update={"score": round(max(0.0, min(1.0, c.score)), 3)}) for c in comps],
        strengths=strengths[:8],
        gaps=gaps[:8],
        unknowns=list(dict.fromkeys(unknowns))[:6],
        matched_required=matched_r,
        missing_required=missing_r,
        matched_preferred=matched_p,
        missing_preferred=missing_p,
        related_required=[{"skill": n, "via": v} for n, v in partial_r],
        related_preferred=[{"skill": n, "via": v} for n, v in partial_p],
        experience=exp,
        rejected_reasons=[f.detail for f in fails],
        role_fit=round(closeness, 3),
        role_track=track,
        reach=assess_reach(job, snapshot, now, scam=scam, floor=job_track == "floor"),
        track=job_track,
        scam=scam if scam.flags else None,
        method="llm" if (req.method == "llm" and fit_method == "llm") else "fallback",
        profile_hash=snapshot.profile_hash,
        engine_version=ENGINE_VERSION,
        scored_at=now,
    )
