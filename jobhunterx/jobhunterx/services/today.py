"""
Today — the daily queue: at most ~10 things worth doing now, best first.

The research's daily routine (docs/research/freshers-getting-shortlisted.md) is 20 minutes: apply to the best 3-4
postings under 72 hours old on the employer's own site, send the follow-ups that are due (never more than two), get
ready for interviews, and ask for referrals on the top jobs. The queue mixes exactly those, ranked by the next action's
urgency (intelligence/next_action.py), freshest postings first among equals, plus the numbers that show whether it is
working (applications this week, replies, interviews per 10 applications — services/outcomes.py).

Deterministic: no AI call. Everything is the open profile's own data.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Optional

from jobhunterx import storage
from jobhunterx.intelligence import next_action
from jobhunterx.services import outcomes, referrals
from jobhunterx.services.jobs import _NO_LINKEDIN

MAX_ITEMS = 10
_PER_KIND = {"apply_now": 5, "follow_up": 4, "prep_interview": 3, "referral_first": 3, "referral_ask": 3, "build_proof": 1}
_ORDER = {"prep_interview": 0, "follow_up": 1, "apply_now": 2, "referral_ask": 3, "referral_first": 4, "build_proof": 5}


def _parse(iso) -> Optional[datetime]:
    if not iso:
        return None
    try:
        dt = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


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
            "response_rate": s["overall"]["response_rate"], "targets": s["targets"],
            "weekly_target": {"min": 15, "max": 25, "note": "Tailored applications a week (research report)."}}


async def build(now: Optional[datetime] = None, limit: int = MAX_ITEMS) -> dict:
    now = now or datetime.now(timezone.utc)
    applied = "tracking_status IN ('applied','interviewing','offer') OR outcome_json IS NOT NULL"
    open_ = (f"verdict IN ('strong','good','stretch') AND COALESCE(validation_status,'') NOT IN ('closed','invalid') "
             f"AND COALESCE(tracking_status,'new') NOT IN ('archived','rejected') AND {_NO_LINKEDIN}")
    rows = await storage.list_rows(f"({applied}) OR ({open_})", order="updated_at DESC", limit=600)
    cands: list[dict] = []
    for row in rows:
        p, m = storage.row_to_objects(row)
        if p is None:
            continue
        try:
            rec = json.loads(row.get("outcome_json") or "null")
        except ValueError:
            rec = None
        a = next_action.decide(p, m, None, rec, now, tracking_status=row.get("tracking_status") or "")
        if a.kind == "skip":
            continue
        if a.kind == "follow_up" and a.urgency < 50:          # not due yet
            continue
        posted = _parse(p.posted_at.isoformat() if p.posted_at else None)
        age_h = (now - posted).total_seconds() / 3600 if posted else None
        cands.append({"type": a.kind, "job": _job_brief(p, m, row), "action": next_action.as_dict(a),
                      "_age": age_h if age_h is not None else 1e9, "_urg": a.urgency})

    for ask in await referrals.pending_asks():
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
                                            f"A referral gets your {ask['job_title']} application read."),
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
    fresh_ids = [c["job"]["id"] for c in items if c["type"] == "apply_now"]
    return {"generated_at": now.isoformat(), "items": items, "available": totals, "fresh_apply_ids": fresh_ids,
            "counters": counters(records, now)}
