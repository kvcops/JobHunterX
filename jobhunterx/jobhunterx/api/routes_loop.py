"""
The daily loop API: Today queue, follow-ups, paste-an-email outcomes, referral CRM.

Same rules as api/routes.py: every id in a URL is checked by the same owner guard (prod mode: one of the signed-in
user's own, else 404), and every record is read and written for the open profile only (storage._scope) — a job,
contact or ask of another profile answers 404 exactly like one that does not exist.
"""

from __future__ import annotations

import json
from typing import Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from jobhunterx import storage
from jobhunterx.api.routes import _owner_guard, _profile_or_400, _summary_and_publish
from jobhunterx.intelligence.policy import get_policy
from jobhunterx.services import followups, inbox, referrals, today
from jobhunterx.services import jobs as jobs_svc
from jobhunterx.services import profile as profile_svc

router = APIRouter(prefix="/api", dependencies=[Depends(_owner_guard)])

MAX_CSV_BYTES = 8 * 1024 * 1024


async def _job_row(job_id: str) -> dict:
    """The job, only if it belongs to the open profile."""
    if not await storage.list_rows("id = ?", (job_id,), limit=1):     # list_rows is scoped to the open profile
        raise HTTPException(404, "Job not found")
    row = await storage.get_row(job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    return row


# ---------------------------------------------------------------------------
# Today
# ---------------------------------------------------------------------------

@router.get("/today")
async def get_today(limit: int = Query(10, ge=1, le=20)):
    """The daily queue: fresh jobs to apply to, follow-ups due, interviews to prepare, people to ask, plus counters."""
    return await today.build(limit=limit)


@router.post("/today/work-types")
async def work_types_answered():
    """The internships / contract question was answered (the answer itself is saved with the profile): never ask again."""
    await storage.ensure_active_person()
    await today.remember("work_types", True)
    return {"ok": True}


@router.get("/job-age")
async def job_age():
    """How old a posting may be before Discover hides it, and how many fitting jobs are hidden for that reason now."""
    pol = get_policy()
    fits = "verdict IN ('strong','good','stretch') AND COALESCE(validation_status,'') NOT IN ('closed','invalid')"
    hidden = await storage.count(f"{fits} AND {jobs_svc._MAIN} AND {jobs_svc._NO_LINKEDIN} AND NOT ({jobs_svc._CURRENT})")
    return {"days": pol.stale_after_days, "early_days": pol.early_stale_after_days, "hidden": hidden}


# ---------------------------------------------------------------------------
# Follow-ups
# ---------------------------------------------------------------------------

class FollowUpIn(BaseModel):
    channel: str = Field("", max_length=32)
    force: bool = False          # "I already sent one" — record it even before it is due (never past the limit of 2)


@router.get("/applications/{job_id}/followup")
async def followup_state(job_id: str):
    from datetime import datetime, timezone
    from jobhunterx.intelligence.next_action import follow_up_state
    row = await _job_row(job_id)
    rec = _rec(row)
    return {"state": follow_up_state(rec, datetime.now(timezone.utc)), "follow_ups": (rec or {}).get("follow_ups", [])}


@router.post("/applications/{job_id}/followup/draft")
async def followup_draft(job_id: str, use_llm: bool = True):
    """A short follow-up (< 90 words) from facts in your profile and this job only."""
    profile = await _profile_or_400()
    row = await _job_row(job_id)
    p, m = storage.row_to_objects(row)
    return await followups.draft(p, m, profile, _rec(row), use_llm=use_llm)


@router.post("/applications/{job_id}/followup")
async def followup_record(job_id: str, body: Optional[FollowUpIn] = None):
    """Record one follow-up you sent (at most 2; the first 7+ days after applying, the next 5+ days later)."""
    body = body or FollowUpIn()
    row = await _job_row(job_id)
    try:
        rec = await followups.record(job_id, row, channel=body.channel, force=body.force)
    except followups.FollowUpError as exc:
        raise HTTPException(409, str(exc))
    from datetime import datetime, timezone
    from jobhunterx.intelligence.next_action import follow_up_state
    return {"outcome": rec, "state": follow_up_state(rec, datetime.now(timezone.utc)),
            "job": await _summary_and_publish(job_id)}


def _rec(row: dict) -> Optional[dict]:
    try:
        return json.loads(row.get("outcome_json") or "null")
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# Paste-an-email outcomes
# ---------------------------------------------------------------------------

class InboxIn(BaseModel):
    text: str = Field(min_length=10, max_length=20000)
    use_llm: bool = True


class InboxApplyIn(BaseModel):
    job_id: str = Field(min_length=1, max_length=64)
    kind: Literal["reply", "screen", "interview", "offer", "rejected"]
    interview_at: str = Field("", max_length=40)


@router.post("/inbox/classify")
async def inbox_classify(body: InboxIn):
    """What a pasted recruiter message says and which of your applications it is about. Nothing is recorded yet."""
    return await inbox.classify(body.text, use_llm=body.use_llm)


@router.post("/inbox/apply")
async def inbox_apply(body: InboxApplyIn):
    """Record the confirmed outcome on the chosen application."""
    if not await storage.owns("job", body.job_id):
        raise HTTPException(404, "Job not found")
    row = await _job_row(body.job_id)
    out = await inbox.apply(body.job_id, row, body.kind, body.interview_at)
    return {**out, "job": await _summary_and_publish(body.job_id)}


# ---------------------------------------------------------------------------
# Referral CRM
# ---------------------------------------------------------------------------

Relation = Literal["alumni", "colleague", "friend", "recruiter", "other"]
AskStatus = Literal["to_ask", "asked", "agreed", "referred", "declined", "no_reply"]


class ContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    company: str = Field("", max_length=120)
    relation: Relation = "other"
    linkedin_url: str = Field("", max_length=300)
    email: str = Field("", max_length=200)
    position: str = Field("", max_length=160)
    notes: str = Field("", max_length=2000)


class ContactPatch(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    company: Optional[str] = Field(None, max_length=120)
    relation: Optional[Relation] = None
    linkedin_url: Optional[str] = Field(None, max_length=300)
    email: Optional[str] = Field(None, max_length=200)
    position: Optional[str] = Field(None, max_length=160)
    notes: Optional[str] = Field(None, max_length=2000)


class KnowIn(BaseModel):
    job_id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    relation: Relation = "other"
    position: str = Field("", max_length=160)
    linkedin_url: str = Field("", max_length=300)


class NobodyIn(BaseModel):
    job_id: str = Field(min_length=1, max_length=64)


class AskIn(BaseModel):
    contact_id: str = Field(min_length=1, max_length=64)
    job_id: str = Field(min_length=1, max_length=64)
    status: AskStatus = "to_ask"
    notes: str = Field("", max_length=2000)


class AskPatch(BaseModel):
    status: Optional[AskStatus] = None
    notes: Optional[str] = Field(None, max_length=2000)
    follow_up: bool = False


@router.get("/referrals/contacts")
async def contacts_list(q: str = "", company: str = "", limit: int = Query(500, ge=1, le=2000), offset: int = Query(0, ge=0)):
    items, total = await referrals.list_contacts(q.strip()[:100], company.strip()[:120], limit, offset)
    return {"contacts": items, "total": total, "relations": referrals.RELATIONS}


@router.post("/referrals/contacts", status_code=201)
async def contacts_create(body: ContactIn):
    await storage.ensure_active_person()          # a contact without a profile would belong to nobody
    try:
        return {"contact": await referrals.create_contact(body.model_dump())}
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.patch("/referrals/contacts/{contact_id}")
async def contacts_update(contact_id: str, body: ContactPatch):
    try:
        c = await referrals.update_contact(contact_id, body.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    if not c:
        raise HTTPException(404, "Contact not found")
    return {"contact": c}


@router.delete("/referrals/contacts/{contact_id}")
async def contacts_delete(contact_id: str):
    if not await referrals.delete_contact(contact_id):
        raise HTTPException(404, "Contact not found")
    return {"deleted": True}


@router.post("/referrals/import")
async def contacts_import(file: UploadFile = File(...)):
    """Import LinkedIn's Connections.csv (the file you download yourself from LinkedIn's data export)."""
    raw = await file.read(MAX_CSV_BYTES + 1)
    if len(raw) > MAX_CSV_BYTES:
        raise HTTPException(413, "That file is too large for a connections export.")
    await storage.ensure_active_person()
    try:
        return await referrals.import_linkedin(raw)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


async def _own_job(job_id: str):
    if not await storage.owns("job", job_id):
        raise HTTPException(404, "Job not found")
    return storage.row_to_objects(await _job_row(job_id))[0]


@router.post("/referrals/know", status_code=201)
async def know_someone(body: KnowIn):
    """"I know someone at this company": saves the contact and the ask for this job in one step."""
    job = await _own_job(body.job_id)
    try:
        return await referrals.know_someone(job, body.model_dump(exclude={"job_id"}))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.post("/referrals/nobody")
async def know_nobody(body: NobodyIn):
    """"Nobody": Today does not ask about this company again."""
    await today.nobody_at(await _own_job(body.job_id))
    return {"ok": True}


@router.get("/referrals/asks")
async def asks_list(status: str = "", job_id: str = ""):
    if status and status not in referrals.ASK_STATUSES:
        raise HTTPException(422, f"status must be one of {referrals.ASK_STATUSES}")
    return {"asks": await referrals.list_asks(status, job_id), "statuses": referrals.ASK_STATUSES}


@router.post("/referrals/asks", status_code=201)
async def asks_create(body: AskIn):
    await _own_job(body.job_id)
    try:
        return {"ask": await referrals.create_ask(body.contact_id, body.job_id, body.status, body.notes)}
    except LookupError:
        raise HTTPException(404, "Contact not found")
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.patch("/referrals/asks/{ask_id}")
async def asks_update(ask_id: str, body: AskPatch):
    try:
        a = await referrals.update_ask(ask_id, body.status, body.notes, body.follow_up)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    if not a:
        raise HTTPException(404, "Ask not found")
    return {"ask": a}


@router.delete("/referrals/asks/{ask_id}")
async def asks_delete(ask_id: str):
    if not await referrals.delete_ask(ask_id):
        raise HTTPException(404, "Ask not found")
    return {"deleted": True}


@router.get("/referrals/paths/{job_id}")
async def referral_paths(job_id: str, draft: Literal["saved", "template", "llm"] = "saved"):
    """Your contacts at this job's company, with a referral ask draft (intelligence/connect.py's note, message and
    referral pack). draft=saved reuses the job's referral kit when there is one; llm writes a new one."""
    from jobhunterx.intelligence import connect
    row = await _job_row(job_id)
    p, m = storage.row_to_objects(row)
    kit = storage.connection_of(row) if draft == "saved" else None
    if kit is None:
        profile = await profile_svc.get_profile()
        if profile is not None and not profile.is_empty():
            snap = await profile_svc.get_snapshot(profile, use_llm=False)
            built = await connect.build(p, m, profile, snap, use_llm=(draft == "llm"))
            kit = built.model_dump(mode="json")
            if draft == "llm":
                await storage.set_connection(job_id, kit)
    return {"job": {"id": p.id, "title": p.title, "company": p.company},
            "company_keys": sorted(referrals.company_keys(p)), "contacts": await referrals.warm_paths(p),
            "draft": {"note": kit.get("note", ""), "subject": kit.get("subject", ""), "message": kit.get("message", ""),
                      "method": kit.get("method", ""), "referral": kit.get("referral")} if kit else None}
