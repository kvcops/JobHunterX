"""
Today — the daily queue: at most ~10 things worth doing now, best first.

A day's plan is a few good applications and one message to a person, not a volume goal: follow-ups that are due (never
more than two), interviews to get ready for, the best fresh postings, and the people to ask. Ranked by the next action's
urgency (intelligence/next_action.py), freshest postings first among equals, plus what came back so far next to the
honest base rate (services/outcomes.py).

"Who do you know here?" lists companies with a job that fits (or an entry-level one) where no contact is saved yet. A
contact who works at a company with a new fitting job appears in the queue by themselves (services/referrals.py).

Deterministic: no AI call. Everything is the open profile's own data.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Optional

from jobhunterx import storage
from jobhunterx.config import app_state
from jobhunterx.intelligence import connect, next_action
from jobhunterx.intelligence.matching import early_career
from jobhunterx.intelligence.policy import get_policy
from jobhunterx.services import outcomes, referrals
from jobhunterx.services import profile as profile_svc
from jobhunterx.services.jobs import _NO_LINKEDIN

MAX_ITEMS = 10
MAX_COMPANIES = 5
PLAN = {"applications": 3, "messages": 1}
_PER_KIND = {"apply_now": PLAN["applications"], "follow_up": 4, "prep_interview": 3, "referral_first": 1, "referral_ask": 3,
             "build_proof": 1}
_OPEN = ("new", "saved", "preparing")          # tracking statuses before an application
_ANSWERS = "today.answers"          # {person: {"nobody": [company key], "work_types": true}} — questions not to ask again
_ORDER = {"prep_interview": 0, "follow_up": 1, "apply_now": 2, "referral_ask": 3, "referral_first": 4, "build_proof": 5}


def _parse(iso) -> Optional[datetime]:
    if not iso:
        return None
    try:
        dt = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def answers() -> dict:
    return (app_state.get(_ANSWERS) or {}).get(storage.active_person() or "", {})


async def remember(question: str, value) -> None:
    every = app_state.get(_ANSWERS) or {}
    every.setdefault(storage.active_person() or "", {})[question] = value
    await app_state.set(_ANSWERS, every)


async def nobody_at(job) -> None:
    known = answers().get("nobody", [])
    await remember("nobody", sorted({*known, *referrals.company_keys(job)}))


def max_age_days(m) -> int:
    """Discover's age limit for this match (services/jobs.py): only early-career matches carry a candidate label."""
    pol = get_policy()
    return pol.early_stale_after_days if m and m.experience.candidate_label else pol.stale_after_days


async def _ask_work_types(profile) -> bool:
    """Once, for early-career people who never changed the full-time default: it decides which openings are found."""
    if profile is None or answers().get("work_types") or profile.preferences.employment_types != ["full_time"]:
        return False
    snap = await storage.get_snapshot(profile.content_hash())
    return bool(snap and early_career(snap))


def _unknown_companies(fits: list[tuple], contacts: dict[str, list[dict]], profile) -> list[dict]:
    """The best-fitting companies where no contact is saved and the person has not said "nobody" yet."""
    nobody = set(answers().get("nobody", []))
    out: list[dict] = []
    seen: dict[str, dict] = {}
    for p, m, row in fits:
        keys = referrals.company_keys(p)
        if not keys or keys & nobody or contacts.get(p.id):
            continue
        key = referrals.company_key(p.company)
        if key in seen:
            seen[key]["openings"] += 1
        else:
            seen[key] = {"company": p.company, "openings": 1, "job": _job_brief(p, m, row),
                         "alumni_url": connect.alumni_url(p.company, profile)}
            out.append(seen[key])
    return out[:MAX_COMPANIES]


def _job_brief(p, m, row: dict) -> dict:
    src = p.primary_source
    return {"id": p.id, "title": p.title, "company": p.company, "location": p.location_raw or ", ".join(p.locations),
            "apply_url": p.apply_url, "posted_at": p.posted_at.isoformat() if p.posted_at else None,
            "score": m.score if m else None, "verdict": m.verdict if m else None,
            "reach": m.reach.level if m and m.reach else None,
            "source": {"name": src.name, "first_party": src.first_party} if src else None,
            "tracking_status": row.get("tracking_status") or "new"}


def counters(records: list[dict], now: datetime) -> dict:
    week = now - timedelta(days=7)
    this_week = [r for r in records if (_parse(r.get("applied_at")) or datetime.min.replace(tzinfo=timezone.utc)) >= week]
    s = outcomes.summarize(records)
    replies_week = sum(1 for r in records for e in r.get("events", [])
                       if e.get("kind") in ("reply", "screen", "interview", "offer")
                       and (_parse(e.get("at")) or week) > week)
    return {"applied_this_week": len(this_week), "replies_this_week": replies_week,
            "applied_total": s["overall"]["applied"], "replies_total": s["overall"]["replies"],
            "interviews_total": s["overall"]["interviews"], "interviews_per_10": s["overall"]["interviews_per_10"],
            "response_rate": s["overall"]["response_rate"], "base_rate": s["base_rate"]}


async def build(now: Optional[datetime] = None, limit: int = MAX_ITEMS) -> dict:
    now = now or datetime.now(timezone.utc)
    applied = "tracking_status IN ('applied','interviewing','offer') OR outcome_json IS NOT NULL"
    entry = "(verdict = 'weak' AND json_extract(match_json, '$.experience.band') = 'reachable')"     # only for the people question
    open_ = (f"(verdict IN ('strong','good','stretch') OR {entry}) AND COALESCE(validation_status,'') NOT IN ('closed','invalid') "
             f"AND COALESCE(tracking_status,'new') NOT IN ('archived','rejected') AND {_NO_LINKEDIN}")
    # entry-level extras last, so they never push an application or a fitting job out of the limit
    rows = await storage.list_rows(f"({applied}) OR ({open_})", limit=600,
                                   order=f"COALESCE({entry} AND NOT ({applied}), 0), updated_at DESC")
    cands: list[dict] = []
    fits: list[tuple] = []
    for row in rows:
        p, m = storage.row_to_objects(row)
        if p is None:
            continue
        try:
            rec = json.loads(row.get("outcome_json") or "null")
        except ValueError:
            rec = None
        posted = _parse(p.posted_at.isoformat() if p.posted_at else None)
        a = next_action.decide(p, m, None, rec, now, tracking_status=row.get("tracking_status") or "")
        if m is not None and (row.get("tracking_status") or "new") in _OPEN and not (rec or {}).get("applied_at"):
            found = posted or _parse(row.get("created_at"))
            if found and (now - found).days > max_age_days(m):
                continue
            entry_level = m.verdict == "weak" and not (m.scam and m.scam.level in ("critical", "high"))
            if m.track != "floor" and (entry_level or a.kind != "skip"):
                fits.append((p, m, row))
            if m.verdict == "weak":
                continue
        if a.kind == "skip":
            continue
        if a.kind == "follow_up" and a.urgency < 50:          # not due yet
            continue
        age_h = (now - posted).total_seconds() / 3600 if posted else None
        cands.append({"type": a.kind, "job": _job_brief(p, m, row), "action": next_action.as_dict(a),
                      "_age": age_h if age_h is not None else 1e9, "_urg": a.urgency})

    fits.sort(key=lambda f: (f[1].verdict == "weak", -f[1].score, f[0].id))
    contacts = await referrals.contacts_at([p for p, _, _ in fits])
    asks = await referrals.list_asks()
    # a saved contact at a company with a new fitting job: one ask per person and company, never someone already asked
    taken_people = {a["contact_id"] for a in asks if a["status"] != "referred"}
    open_asks = [a for a in asks if a["status"] in referrals.OPEN_ASKS]
    warm_jobs = {a["job_id"] for a in open_asks}
    warm_companies = {referrals.company_key(a["job_company"]) for a in open_asks}
    for p, m, row in fits:
        key = referrals.company_key(p.company)
        who = next((c for c in contacts.get(p.id, []) if c["id"] not in taken_people), None)
        if who is None or m.verdict == "weak" or p.id in warm_jobs or key in warm_companies:
            continue
        taken_people.add(who["id"])
        warm_jobs.add(p.id)
        warm_companies.add(key)
        cands.append({"type": "referral_ask", "job": _job_brief(p, m, row),
                      "contact": {"id": who["id"], "name": who["name"], "relation": who["relation"],
                                  "linkedin_url": who["linkedin_url"]},
                      "ask": None,
                      "action": {"kind": "referral_first", "label": f"Ask {who['name']} about this job",
                                 "reason": f"{who['name']} is in your contacts at {who['company']}, and this job there fits you "
                                           f"({m.score}/100). Ask if they can refer you or say who to talk to.",
                                 "urgency": 62, "due_at": None},
                      "_age": 1e9, "_urg": 62})
    cands = [c for c in cands if not (c["type"] == "referral_first" and c["job"]["id"] in warm_jobs)]

    for ask in filter(referrals.needs_you, asks):
        nudge = ask["status"] == "asked"
        cands.append({"type": "referral_ask",
                      "job": {"id": ask["job_id"], "title": ask["job_title"], "company": ask["job_company"]},
                      "contact": {"id": ask["contact_id"], "name": ask["contact_name"], "relation": ask["contact_relation"],
                                  "linkedin_url": ask["contact_linkedin"]},
                      "ask": {"id": ask["id"], "status": ask["status"], "follow_ups": ask["follow_ups"]},
                      "action": {"kind": "referral_first",
                                 "label": f"Nudge {ask['contact_name']}" if nudge else f"Ask {ask['contact_name']} for a referral",
                                 "reason": (f"You asked {ask['contact_name']} {ask['follow_ups'] and 'and followed up ' or ''}"
                                            f"with no answer yet — one short, polite nudge ({ask['follow_ups']} of "
                                            f"{referrals.MAX_FOLLOW_UPS} used).") if nudge else
                                           (f"{ask['contact_name']} works at {ask['contact_company'] or ask['job_company']}. "
                                            f"Ask if they can refer you for {ask['job_title']}, or who to talk to."),
                                 "urgency": 58 if nudge else 64, "due_at": None},
                      "_age": 1e9, "_urg": 58 if nudge else 64})

    # ranking: by urgency, then the kind order, then the freshest posting, then a stable id
    cands.sort(key=lambda c: (-c["_urg"], _ORDER.get(c["type"], 9), c["_age"], c["job"]["id"], (c.get("ask") or {}).get("id", "")))
    taken: dict[str, int] = {}
    items = []
    for c in cands:
        if taken.get(c["type"], 0) >= _PER_KIND.get(c["type"], 2):
            continue
        taken[c["type"]] = taken.get(c["type"], 0) + 1
        c.pop("_age"), c.pop("_urg")
        items.append(c)
        if len(items) >= limit:
            break

    records = await storage.list_outcomes()
    totals = {k: sum(1 for c in cands if c["type"] == k) for k in _ORDER}
    profile = await profile_svc.get_profile()
    fresh_ids = [c["job"]["id"] for c in items if c["type"] == "apply_now"]
    return {"generated_at": now.isoformat(), "items": items, "available": totals, "fresh_apply_ids": fresh_ids,
            "counters": counters(records, now), "plan": PLAN, "people": _unknown_companies(fits, contacts, profile),
            "ask_work_types": await _ask_work_types(profile),
            "watch": (app_state.get("watch.last") or {}).get(storage.active_person() or "")}
