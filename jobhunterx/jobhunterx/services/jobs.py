"""Job service — views, serialization (API contract) and per-job actions."""

from __future__ import annotations

from typing import Optional

from jobhunterx import storage
from jobhunterx.discovery import validate, watchlist
from jobhunterx.domain.candidate import CandidateSnapshot
from jobhunterx.domain.job import JobPosting
from jobhunterx.domain.match import MatchAssessment
from jobhunterx.intelligence import job as job_ai
from jobhunterx.intelligence import account_wall, domain_age, skill_links
from jobhunterx.intelligence.matching import assess, build_idf, candidate_evidence, candidate_work_text
from jobhunterx.intelligence.policy import get_policy

_MAIN = "COALESCE(json_extract(match_json, '$.track'), 'main') != 'floor'"   # safety-net jobs have their own view
# Jobs saved before LinkedIn postings were left out stay in Saved / Applied, but no longer appear in the discovery views.
_NO_LINKEDIN = ("COALESCE(json_extract(posting_json, '$.apply_url'), '') NOT LIKE '%linkedin.com/%' "
                "AND COALESCE(json_extract(posting_json, '$.apply_url'), '') NOT LIKE '%lnkd.in/%'")
# Too old to recommend, judged on the day you look (a job found fresh goes stale in the list). Undated: age since found.
# Only early-career matches carry a candidate_label, and their limit is shorter. Old jobs move to "rejected"; saved and
# applied ones also stay in "all".
_CURRENT = ("COALESCE(julianday('now') - julianday(COALESCE(json_extract(posting_json, '$.posted_at'), created_at)), 0) <= "
            "CASE WHEN COALESCE(json_extract(match_json, '$.experience.candidate_label'), '') != '' "
            f"THEN {get_policy().early_stale_after_days} ELSE {get_policy().stale_after_days} END")
_OPEN = "COALESCE(validation_status,'') NOT IN ('closed','invalid')"
_ACTIVE = "COALESCE(tracking_status,'new') NOT IN ('rejected','archived')"      # finished with: kept in Saved and the tracker
_FITS = f"verdict IN ('strong','good','stretch') AND {_OPEN} AND {_ACTIVE} AND {_NO_LINKEDIN} AND {_CURRENT}"
_WORTH = f"(COALESCE(verdict,'') != 'incompatible' AND {_OPEN} AND {_CURRENT})"  # not scored yet counts: nothing says no
_YOURS = "(saved_at IS NOT NULL OR COALESCE(tracking_status,'new') != 'new')"
VIEWS = {
    "recommended": f"{_FITS} AND {_MAIN}",
    "all": f"{_NO_LINKEDIN} AND {_ACTIVE} AND ({_WORTH} OR {_YOURS})",
    "rejected": f"{_NO_LINKEDIN} AND NOT {_WORTH}",          # not a fit, closed, or too old
    "saved": "saved_at IS NOT NULL",
    "applied": "tracking_status IN ('applied','interviewing','offer')",
    "tracked": _YOURS,                                       # the tracker page: an applied job stays after its star is removed
    # first seen in the last 48 hours and worth a look — new watchlist postings land here
    "fresh": f"created_at >= strftime('%Y-%m-%dT%H:%M:%S', 'now', '-2 days') AND {_FITS} AND {_MAIN}",
    # early career: large IT-services fresher programmes (national tests, off-campus drives), kept apart from the main list
    "safety_net": f"json_extract(match_json, '$.track') = 'floor' AND {_WORTH} AND {_ACTIVE} AND {_NO_LINKEDIN}",
}

_SINCE = "COALESCE(julianday(COALESCE(json_extract(posting_json, '$.posted_at'), created_at)), 0) DESC"      # newest posting
SORTS = {
    # fit decides if you should apply; reach decides if anyone will read it — "chance" weighs both
    "chance": "(COALESCE(fit_score, 0) * 0.6 + COALESCE(reach_score, 50) * 0.4) DESC, " + _SINCE,
    "score": "COALESCE(fit_score, -1) DESC, " + _SINCE,
    "reach": "COALESCE(reach_score, 50) DESC, COALESCE(fit_score, -1) DESC, " + _SINCE,
    "recent": _SINCE,
}

# Postings use several spellings of these words ("full_time", "FULL-TIME", "INTERN"). A posting read as intern level is an
# internship even when the job board calls its hours "full time". Mirrored in web/js/state/domain.js (jobType).
_ETYPE = "LOWER(COALESCE(json_extract(posting_json, '$.employment_type'), ''))"
_INTERN = f"({_ETYPE} LIKE '%intern%' OR COALESCE(json_extract(posting_json, '$.seniority'), '') = 'intern')"
_CONTRACT = f"({_ETYPE} LIKE '%contract%' OR {_ETYPE} LIKE '%temporary%')"
JOB_TYPES = {
    "internship": _INTERN,
    "contract": f"({_CONTRACT} AND NOT {_INTERN})",
    "full_time": f"({_ETYPE} LIKE '%full%' AND NOT {_INTERN})",
}
_PLACE = "(COALESCE(location,'') || ' ' || COALESCE(json_extract(posting_json, '$.locations'), ''))"
# The matcher's own verdict on the years asked, so it follows its bands; a posting that states no years is not out of reach.
_IN_REACH = ("NOT EXISTS (SELECT 1 FROM json_each(COALESCE(match_json, '{}'), '$.hard_constraints') c "
             "WHERE json_extract(c.value, '$.key') = 'experience' AND json_extract(c.value, '$.status') = 'fail')")


def _iso(dt) -> Optional[str]:
    return dt.isoformat() if dt else None


def summary(row: dict, current_hash: Optional[str], docs: Optional[dict] = None) -> dict:
    posting, match = storage.row_to_objects(row)
    return _summary(posting, match, row, current_hash, docs or {})


def _summary(p: JobPosting, m: Optional[MatchAssessment], row: dict, current_hash: Optional[str], docs: dict) -> dict:
    src = p.primary_source
    req_total = len(p.requirements.required_skills)
    return {
        "id": p.id,
        "run_id": row.get("run_id"),
        "first_seen_at": row.get("created_at"),       # when this job first entered your list (marks "new in this search")
        "title": p.title,
        "company": p.company,
        "location": p.location_raw or ", ".join(p.locations),
        "locations": p.locations,
        "countries": p.countries,
        "work_mode": p.work_mode.value,
        "employment_type": p.employment_type,
        "seniority": p.seniority.value,
        "role_family": p.role_family,
        "posted_at": _iso(p.posted_at),
        "valid_through": _iso(p.valid_through),
        "discovered_at": _iso(p.discovered_at) or row.get("created_at"),
        "apply_url": p.apply_url,
        "needs_account": account_wall.needs_account(p),
        "source": {"name": src.name, "kind": src.kind, "url": src.url, "first_party": src.first_party} if src else None,
        "sources_count": len(p.sources),
        "salary": p.salary.model_dump(mode="json") if p.salary else None,
        "validation": {"status": p.validation.status, "confidence": p.validation.confidence,
                       "checked_at": _iso(p.validation.checked_at)},
        "match": {
            "score": m.score, "verdict": m.verdict, "headline": m.headline,
            "required_matched": len(m.matched_required), "required_total": req_total,
            "missing_required": m.missing_required[:4],
            "experience": m.experience.model_dump(mode="json"),
            "rejected_reasons": m.rejected_reasons,
            "years_out_of_reach": _years_out_of_reach(m),
            "track": m.track,
            "scam": m.scam.model_dump(mode="json") if m.scam else None,
        } if m else None,
        "reach": {
            "score": m.reach.score, "level": m.reach.level, "headline": m.reach.headline,
            "application_email": m.reach.application_email, "company_verdict": m.reach.company_verdict,
        } if m and m.reach else None,
        "match_stale": bool(m and current_hash and m.profile_hash != current_hash),
        "saved": bool(row.get("saved_at")),
        "tracking_status": row.get("tracking_status") or "new",
        "pipeline_status": row.get("status") or "discovered",
        "documents": {"resume": docs.get("resume"), "cover_letter": docs.get("cover_letter")},
        "outcome": _outcome(row),
        "next_action": _next_action(p, m, row),
    }


def _years_out_of_reach(m: MatchAssessment) -> bool:
    return any(c.key == "experience" and c.status == "fail" for c in m.hard_constraints)


def _next_action(p: JobPosting, m: Optional[MatchAssessment], row: dict) -> Optional[dict]:
    """What to do about this job now (intelligence/next_action.py) — deterministic, no AI call."""
    from jobhunterx.intelligence import next_action
    try:
        return next_action.as_dict(next_action.decide(p, m, None, _outcome(row),
                                                      tracking_status=row.get("tracking_status") or ""))
    except Exception:          # a malformed old row must never break the list
        return None


def _outcome(row: dict) -> Optional[dict]:
    import json
    try:
        return json.loads(row["outcome_json"]) if row.get("outcome_json") else None
    except (TypeError, ValueError):
        return None


def city_forms(city: str, places: list) -> list[str]:
    """Every spelling of a city worth looking for: for one of the person's own places, the names the profile gives it."""
    want = city.strip().lower()
    for p in places:
        forms = [f.strip().lower() for f in [p.city, *p.aliases] if f and f.strip()]
        if want in forms:
            return forms
    return [want] if want else []


def _like(text: str) -> str:
    return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


async def list_jobs(view: str, current_hash: Optional[str], *, run_id: str = "", q: str = "", work_mode: str = "",
                    min_score: int = 0, city: str = "", posted_days: int = 0, experience: str = "", job_type: str = "",
                    unstated: bool = False, places: Optional[list] = None, sort: str = "score", limit: int = 200,
                    offset: int = 0) -> tuple[list[dict], dict]:
    """One page of a view. The second value: `counts` per view with the filters, `totals` per view without them,
    `unstated` = how many more this view would show if postings that do not state a filtered detail were let through,
    `cities` found in this view and `city_forms`, the spellings the city filter used."""
    scope, scope_params = "", ()
    if run_id:
        # membership, not the latest run_id: a job an older search found stays in that search's list
        scope, scope_params = "id IN (SELECT job_id FROM job_runs WHERE run_id = ?)", (run_id,)

    strict, params = [], []                 # what the person typed or chose, always applied
    for word in q.split():
        strict.append("(COALESCE(role,'') || ' ' || COALESCE(company,'') || ' ' || " + _PLACE + ") LIKE ? ESCAPE '\\'")
        params.append(_like(word))
    if experience == "within":
        strict.append(_IN_REACH)
    details: list[tuple[str, str, tuple]] = []        # (condition, "the posting does not say", params of the condition)
    if min_score:
        details.append(("COALESCE(fit_score, 0) >= ?", "fit_score IS NULL", (int(min_score),)))
    if work_mode:
        mode = "COALESCE(json_extract(posting_json, '$.work_mode'), 'unknown')"
        details.append((f"{mode} = ?", f"{mode} = 'unknown'", (work_mode,)))
    if job_type:
        details.append((JOB_TYPES[job_type], f"({_ETYPE} IN ('', 'unknown') AND NOT {_INTERN})", ()))
    if posted_days:
        posted = "julianday(json_extract(posting_json, '$.posted_at'))"
        details.append((f"COALESCE(julianday('now') - {posted} <= ?, 0)", f"{posted} IS NULL", (posted_days,)))
    forms = city_forms(city, places or [])
    if forms:
        details.append(("(" + " OR ".join(f"{_PLACE} LIKE ? ESCAPE '\\'" for _ in forms) + ")",
                        f"REPLACE({_PLACE}, '[]', '') = ' '", tuple(_like(f) for f in forms)))

    def where(loose: bool) -> tuple[str, tuple]:
        parts = [scope] if scope else []
        parts += strict + [f"({c} OR {u})" if loose else c for c, u, _ in details]
        return " AND ".join(parts), (*scope_params, *params, *(x for _, _, ps in details for x in ps))

    filters, filter_params = where(unstated)
    base = VIEWS.get(view, VIEWS["recommended"])
    order = SORTS.get(sort, SORTS["score"])
    if view == "all":                       # a saved job that is not a fit never sits above ones that are, whatever the sort
        order = f"COALESCE(verdict = 'incompatible', 0), {order}"
    rows = await storage.list_rows(f"({base})" + (f" AND {filters}" if filters else ""), filter_params, order=order,
                                   limit=limit, offset=offset)
    docs = await storage.latest_document_ids([r["id"] for r in rows])
    items = [summary(r, current_hash, docs.get(r["id"])) for r in rows]
    counts = await storage.count_many(VIEWS, filters, filter_params)
    filtered = bool(strict or details)
    totals = await storage.count_many(VIEWS, scope, scope_params) if filtered else counts
    more = 0
    if details and not unstated:
        loose = await storage.count_many({view: base}, *where(True))
        more = loose[view] - counts[view]
    return items, {"counts": counts, "totals": totals, "unstated": more, "city_forms": forms,
                   "cities": await _cities(f"({base})" + (f" AND {scope}" if scope else ""), scope_params, places or [])}


async def _cities(where: str, params: tuple, places: list) -> list[str]:
    """Cities to filter by: the person's own places first, then the ones found in this view, most jobs first."""
    out = [p.city for p in places if p.city]
    known = {f for c in out for f in city_forms(c, places)}
    for name in await storage.job_cities(where, params):
        if name.lower() not in known:
            known.add(name.lower())
            out.append(name)
    return out[:40]


async def detail(job_id: str, current_hash: Optional[str]) -> Optional[dict]:
    row = await storage.get_row(job_id)
    if not row:
        return None
    p, m = storage.row_to_objects(row)
    docs = await storage.list_documents(job_id=job_id)
    latest = {}
    for d in reversed(docs):
        latest[d.kind] = d.id
    out = _summary(p, m, row, current_hash, latest)
    out.update({
        "description": p.description,
        "requirements": p.requirements.model_dump(mode="json"),
        "validation": p.validation.model_dump(mode="json"),
        "match": m.model_dump(mode="json") if m else None,
        "sources": [s.model_dump(mode="json") for s in p.sources],
        "company_profile": _company_profile(p),
        "document_list": [document_summary(d, current_hash, p) for d in docs],
        "connection": storage.connection_of(row),
    })
    return out


def _company_profile(p: JobPosting) -> Optional[dict]:
    c = watchlist.find(p)
    return watchlist.public_view(c) if c else None


def _norm_style(style_id: str) -> str:
    from jobhunterx.generation import styles
    return styles.normalize(style_id)


def document_summary(d, current_hash: Optional[str], job: Optional[JobPosting] = None) -> dict:
    return {
        "id": d.id, "kind": d.kind, "job_id": d.job_id, "title": d.title, "focus": d.focus,
        "created_at": _iso(d.created_at), "updated_at": _iso(d.updated_at), "profile_hash": d.profile_hash,
        "manually_edited": d.manually_edited, "style": _norm_style(getattr(d, "style", "classic")),
        "stale": bool(current_hash and d.profile_hash != current_hash),
        "page_count": d.page_count, "has_pdf": d.has_pdf, "warnings_count": len(d.provenance.warnings),
        "job": {"title": job.title, "company": job.company} if job else None,
        "target": getattr(d, "target", None) or None,
        "fit": getattr(d, "fit", None) or {},
    }


async def rescore(job_id: str, snapshot: CandidateSnapshot, profile_dict: dict, *, use_llm: bool = True) -> bool:
    row = await storage.get_row(job_id)
    if not row:
        return False
    p, _ = storage.row_to_objects(row)
    if p.requirements.method in ("pending", "fallback") and use_llm:
        await job_ai.understand_job(p, snapshot)
        await storage.update_posting(p)
    fits = await job_ai.assess_role_fit(snapshot, [p], use_llm=use_llm)
    text = candidate_work_text(profile_dict)
    if use_llm:
        await skill_links.resolve(snapshot, [p], text, candidate_evidence(profile_dict))
        await storage.update_posting(p)
    m = assess(snapshot, p, role_fit=fits[p.id], candidate_text=text, idf=build_idf([p.description, text]))
    await storage.update_match(job_id, m)
    return True


async def reassess_outdated(snapshot: CandidateSnapshot, profile_dict: dict, limit: int = 500) -> int:
    """Re-score jobs that an older matcher version scored for this same profile — no AI calls: the stored requirements
    and role fit are reused, only the rules change (e.g. the early-career experience bands). Returns how many changed."""
    from jobhunterx.intelligence.matching import ENGINE_VERSION
    import asyncio
    rows = await storage.list_rows("match_json IS NOT NULL", order="updated_at DESC", limit=limit)
    text = candidate_work_text(profile_dict)
    done = 0
    for row in rows:
        p, m = storage.row_to_objects(row)
        if m is None or m.engine_version == ENGINE_VERSION or m.profile_hash != snapshot.profile_hash:
            continue
        fit = (m.role_fit, m.role_track, "", m.method or "fallback")
        # the scoring runs in a worker thread and the loop breathes between jobs: other requests are never held up
        new = await asyncio.to_thread(assess, snapshot, p, role_fit=fit, candidate_text=text,
                                      idf=build_idf([p.description, text]))
        await storage.update_match(p.id, new)
        done += 1
        await asyncio.sleep(0.02)
    return done


async def refresh_links(snapshot: CandidateSnapshot, profile_dict: dict, emit=None, limit: int = 120) -> int:
    """Jobs whose skills were linked by an older linker, or that were scored for an older version of the profile (a
    new resume upload), are re-linked and re-scored — so a better matcher reaches the jobs already found. Runs in the
    background at low priority; returns how many jobs changed."""
    import asyncio

    from jobhunterx.config import models as _models
    from jobhunterx.intelligence.matching import ENGINE_VERSION
    _models.BACKGROUND.set(True)
    rows = await storage.list_rows("match_json IS NOT NULL", order="updated_at DESC", limit=limit)
    text, evidence = candidate_work_text(profile_dict), candidate_evidence(profile_dict)
    todo = []
    for row in rows:
        p, m = storage.row_to_objects(row)
        if p is None:
            continue
        if (p.requirements.links_version == skill_links.VERSION and m is not None
                and m.profile_hash == snapshot.profile_hash and m.engine_version == ENGINE_VERSION):
            continue
        todo.append((p, m))
    done = changed = 0
    for i in range(0, len(todo), 20):
        chunk = todo[i:i + 20]
        posts = [p for p, _ in chunk]
        await skill_links.resolve(snapshot, posts, text, evidence)
        stale_fit = [p for p, m in chunk if m is None or m.profile_hash != snapshot.profile_hash]
        fits = await job_ai.assess_role_fit(snapshot, stale_fit) if stale_fit else {}
        for p, m in chunk:
            fit = fits.get(p.id) or (m.role_fit, m.role_track, "", m.method or "fallback")
            new = await asyncio.to_thread(assess, snapshot, p, role_fit=fit, candidate_text=text,
                                          idf=build_idf([p.description, text]))
            await asyncio.sleep(0.02)                  # let other requests in between jobs
            if m is not None and m.reach is not None and new.reach is None:
                new.reach = m.reach                    # the reach estimate does not depend on the skill links
            await storage.update_posting(p)
            await storage.update_match(p.id, new)
            done += 1
            if m is None or (m.score, m.verdict, m.track) != (new.score, new.verdict, new.track):
                changed += 1
    if changed and emit:
        # one event at the end, and only if something a person can see changed: the list reloads once (cards and tab
        # counts together), not once per job
        await emit({"type": "jobs.refreshed", "data": {"count": changed}})
    return done


async def verify(job_id: str, snapshot: Optional[CandidateSnapshot], profile_dict: Optional[dict]) -> bool:
    row = await storage.get_row(job_id)
    if not row:
        return False
    p, m = storage.row_to_objects(row)
    if p.validation.status in ("closed", "invalid", "stale"):
        p.validation.status = "unverified"     # re-evaluate from fresh evidence
    live = await validate.check_liveness(p)
    validate.finalize(p, live)
    try:
        await domain_age.annotate(p)
    except Exception:
        pass
    await storage.update_posting(p)
    if snapshot and profile_dict:
        text = candidate_work_text(profile_dict)
        role_fit = (m.role_fit, m.role_track, "", m.method) if m else (await job_ai.assess_role_fit(snapshot, [p]))[p.id]
        await skill_links.resolve(snapshot, [p], text, candidate_evidence(profile_dict))
        await storage.update_posting(p)
        await storage.update_match(job_id, assess(snapshot, p, role_fit=role_fit, candidate_text=text,
                                                  idf=build_idf([p.description, text])))
    return True
