"""
Follow-ups after applying — at most two, spaced out, short and true.

The research (docs/research/freshers-getting-shortlisted.md) found replies peak with one or two follow-ups and a third
mostly annoys. So: the first is due 7 days after applying, the second at least 5 days after the first, never a third,
and none once the company has answered. Follow-ups live in the application's outcome record (jobs.outcome_json,
services/outcomes.py) as `follow_ups: [{"at": iso, "channel": ...}]`, so they are scoped to the profile like the job.

The draft is written by the AI from facts in the profile and this job only, under 90 words. A draft that mentions a
number or a skill that is not in those facts (the same check intelligence/connect.py uses for referral notes) is
replaced by a plain template.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Optional

from pydantic import BaseModel, Field

from jobhunterx import storage
from jobhunterx.config.logging import get_logger
from jobhunterx.domain.candidate import CandidateProfile
from jobhunterx.domain.job import JobPosting
from jobhunterx.domain.match import MatchAssessment
from jobhunterx.intelligence import connect
from jobhunterx.intelligence.next_action import MAX_FOLLOW_UPS, follow_up_state

log = get_logger("followups")

MAX_WORDS = 90


class FollowUpError(Exception):
    """Why a follow-up cannot be recorded (shown to the person)."""


class FollowUpDraft(BaseModel):
    subject: str = Field("", description="email subject, under 70 characters")
    message: str = Field("", description="the follow-up, 40-85 words, plain text, signed with the first name")


_SYS = """You write a short, polite follow-up from a job seeker who applied for a job and has not heard back.
FACTS: use ONLY the facts in the JSON given. Never invent achievements, numbers, dates, companies, tools or titles.
Mention no skill outside matched_skills. Copy names and dates exactly as given.
SHAPE:
- message: 40-85 words, plain text. Start with "Hi," or "Hi there,". Say which role and when they applied (applied_on,
  if given), restate interest in one line, mention at most 2 matched skills and the one real role or project given,
  then ask one simple question (is the role still open / is there an update). End with a thank-you and the first name.
- If follow_up_number is 2 or more: under 50 words and say it is the last check-in.
- subject: under 70 characters, names the role.
STYLE: no flattery, no emojis, no [Name] placeholders, no guilt or pressure, no clichés (passionate, hard-working)."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(iso: str) -> Optional[datetime]:
    try:
        dt = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


def facts(job: JobPosting, match: Optional[MatchAssessment], profile: CandidateProfile, rec: Optional[dict]) -> dict:
    f = connect._facts(job, match, profile, None)
    applied = _parse((rec or {}).get("applied_at") or "")
    n = len((rec or {}).get("follow_ups", [])) + 1
    return {
        "candidate_first_name": f["candidate_first_name"],
        "candidate_role": f["candidate_role"],
        "matched_skills": f["matched_skills"][:3],
        "real_role_or_project": f["real_role_or_project"],
        "job_title": job.title,
        "company": job.company,
        "applied_on": applied.strftime("%d %B %Y") if applied else "",
        "follow_up_number": n,
    }


def template(f: dict) -> FollowUpDraft:
    me = f["candidate_first_name"] or "me"
    when = f" on {f['applied_on']}" if f["applied_on"] else ""
    skills = " and ".join(f["matched_skills"][:2])
    if f["follow_up_number"] >= 2:
        body = (f"Hi,\n\nA last check-in on my application for the {f['job_title']} role at {f['company']}{when}. "
                f"I'm still keen on it. If it has been filled, a short note would help me plan.\n\nThank you,\n{me}")
    else:
        proof = f" (most recently {f['real_role_or_project']})" if f["real_role_or_project"] else ""
        what = f" My work with {skills}{proof} fits what the role asks for." if skills else ""
        body = (f"Hi,\n\nI applied for the {f['job_title']} role at {f['company']}{when} and wanted to check where it "
                f"stands.{what} Is the role still open, and is there anything else I can share?\n\nThank you,\n{me}")
    return FollowUpDraft(subject=f"Following up: {f['job_title']} application", message=body)


def honest(d: FollowUpDraft, f: dict, job: JobPosting, match: Optional[MatchAssessment],
           profile: Optional[CandidateProfile]) -> bool:
    """Only facts we gave: no new numbers, no skill outside the facts, under the word limit."""
    text = f"{d.subject} {d.message}"
    if not d.message.strip() or len(d.message.split()) > MAX_WORDS:
        return False
    allowed = " ".join(str(v) if not isinstance(v, list) else " ".join(v) for v in f.values())
    for num in re.findall(r"\d+(?:\.\d+)?", text):
        if num not in allowed:
            return False
    vocab = [*(job.requirements.required_skills or []), *(job.requirements.preferred_skills or []),
             *((match.missing_required + match.missing_preferred + match.matched_required + match.matched_preferred)
               if match else []), *((profile.skills if profile else []) or [])]
    low, allowed_low = text.lower(), allowed.lower()
    for s in vocab:
        s = (s or "").strip().lower()
        if len(s) > 1 and s not in allowed_low and re.search(rf"(?<![\w+#]){re.escape(s)}(?![\w+#])", low):
            return False
    return True


async def draft(job: JobPosting, match: Optional[MatchAssessment], profile: CandidateProfile, rec: Optional[dict],
                use_llm: bool = True) -> dict:
    f = facts(job, match, profile, rec)
    out, method = None, "template"
    if use_llm:
        try:
            from jobhunterx.intelligence.llm_structured import call_structured
            res, _ = await call_structured(task="followup_draft", version="v2", model=FollowUpDraft, system=_SYS,
                                           user="Facts:\n" + json.dumps(f, ensure_ascii=False, indent=1),
                                           chain="tailoring", max_tokens=500,
                                           cache_parts=(json.dumps(f, sort_keys=True),))
            if res is not None:
                res.subject = connect._trim(res.subject, 90)
                if honest(res, f, job, match, profile):
                    out, method = res, "llm"
                else:
                    log.info("followup_draft_rejected", company=job.company)
        except Exception as exc:
            log.debug("followup_draft_failed", error=str(exc)[:100])
    out = out or template(f)
    return {"subject": out.subject, "message": out.message, "method": method, "facts": f,
            "state": follow_up_state(rec, _now())}


def add(rec: Optional[dict], *, channel: str = "", force: bool = False, now: Optional[datetime] = None) -> dict:
    """Record one follow-up on the outcome record. Raises FollowUpError when it would break the rules."""
    if not rec or not rec.get("applied_at"):
        raise FollowUpError("Mark the job as applied first.")
    now = now or _now()
    st = follow_up_state(rec, now)
    if st["count"] >= MAX_FOLLOW_UPS:
        raise FollowUpError(f"You already sent {MAX_FOLLOW_UPS} follow-ups — a third one hurts more than it helps.")
    if not force and not st["can_send"]:
        due = _parse(st["next_due_at"] or "")
        if any(e.get("kind") in ("reply", "screen", "interview", "offer", "rejected") for e in rec.get("events", [])):
            raise FollowUpError("They already answered — reply to them instead of following up.")
        raise FollowUpError(f"Too soon — the next follow-up is due on {due.strftime('%d %b') if due else 'a later day'}.")
    rec = dict(rec)
    rec["follow_ups"] = [*rec.get("follow_ups", []), {"at": now.isoformat(), "channel": (channel or "")[:32]}]
    return rec


async def record(job_id: str, row: dict, *, channel: str = "", force: bool = False) -> dict:
    try:
        current = json.loads(row.get("outcome_json") or "null")
    except ValueError:
        current = None
    if current is None and (row.get("tracking_status") or "") in ("applied", "interviewing", "offer"):
        from jobhunterx.services import outcomes
        posting, match = storage.row_to_objects(row)
        current = outcomes.new_record(posting, match, None, False, False)   # applied before outcomes were kept
    rec = add(current, channel=channel, force=force)
    await storage.set_outcome(job_id, rec)
    return rec
