"""
Next action — the one thing to do about a job now.

A score says whether a job fits. It does not say what to do. The research behind this product
(docs/research/freshers-getting-shortlisted.md) says early-career people get shortlisted through *speed* (apply within
24-72 hours, on the employer's own site), *people* (a referral behind every high-value application) and *proof* (one
public project that shows the missing skill), with at most two polite follow-ups. `decide` turns a job's match, its
reach and what already happened after applying into one of six actions:

    apply_now       good fit, posted under 72 hours ago, on a route where a person reads it
    referral_first  good fit, but crowded / older than 72 hours / LinkedIn, or a 1-3 year (direct) / stretch band
    build_proof     the fit is held back by one or two missing required skills (named)
    follow_up       applied, no reply, 7+ days since applying (5+ since the last follow-up), fewer than 2 sent
    prep_interview  a screen or interview is on
    skip            incompatible, scam signals, closed, weak — with the one reason that blocks it

Deterministic and pure: no AI call, no I/O. Every reason is built from fields of the match, the posting and the
application record; nothing is invented.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from pydantic import BaseModel

from jobhunterx.domain.job import JobPosting
from jobhunterx.domain.match import MatchAssessment

Kind = Literal["apply_now", "referral_first", "build_proof", "follow_up", "prep_interview", "skip"]

FRESH_HOURS = 72
STALE_DAYS = 45          # most roles are filled or shortlisted by then; only a verified-open employer post is worth a referral
FOLLOW_UP_FIRST_DAYS = 7        # first follow-up a week after applying
FOLLOW_UP_SPACING_DAYS = 5      # the second at least 5 days after the first (research: day 5-7)
MAX_FOLLOW_UPS = 2              # a third hurts more than it helps
_GOOD = ("strong", "good")
_REPLIED = ("reply", "screen", "interview", "offer", "rejected")


class NextAction(BaseModel):
    kind: Kind
    label: str
    reason: str
    urgency: int = 0                    # 0-100: higher = do it sooner
    due_at: Optional[datetime] = None
    skills: list[str] = []              # build_proof: the missing skills to prove


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _parse(iso) -> Optional[datetime]:
    if isinstance(iso, datetime):
        return _utc(iso)
    if not iso:
        return None
    try:
        return _utc(datetime.fromisoformat(str(iso).replace("Z", "+00:00")))
    except ValueError:
        return None


def _clamp(n: float) -> int:
    return int(max(0, min(100, round(n))))


def _events(rec: Optional[dict]) -> set[str]:
    return {e.get("kind") for e in (rec or {}).get("events", []) if isinstance(e, dict)}


def follow_up_state(rec: Optional[dict], now: datetime) -> dict:
    """How follow-ups stand for one application: count, last, when the next one is due, whether one may be sent."""
    ups = [u for u in (rec or {}).get("follow_ups", []) if isinstance(u, dict)]
    applied = _parse((rec or {}).get("applied_at"))
    last = _parse(ups[-1].get("at")) if ups else None
    if applied is None:
        due = None
    elif last is None:
        due = applied + timedelta(days=FOLLOW_UP_FIRST_DAYS)
    else:
        due = last + timedelta(days=FOLLOW_UP_SPACING_DAYS)
    left = max(0, MAX_FOLLOW_UPS - len(ups))
    return {"count": len(ups), "max": MAX_FOLLOW_UPS, "last_at": last.isoformat() if last else None,
            "next_due_at": due.isoformat() if (due and left) else None,
            "can_send": bool(left and due and now >= due and not (_events(rec) & set(_REPLIED)))}


def _skip(reason: str, label: str = "Skip") -> NextAction:
    return NextAction(kind="skip", label=label, reason=reason[:240], urgency=0)


def _blocking_reason(m: MatchAssessment) -> str:
    for c in m.hard_constraints:
        if c.status == "fail":
            return c.detail
    if m.rejected_reasons:
        return m.rejected_reasons[0]
    if m.gaps:
        return m.gaps[0]
    return m.headline or f"Fit score {m.score}/100 is too low to spend time on."


def _after_applying(rec: dict, status: str, posting: JobPosting, now: datetime) -> NextAction:
    ev = _events(rec)
    what = f"{posting.title} at {posting.company}".strip()
    if status == "offer" or "offer" in ev:
        return _skip(f"You have an offer for {what}.", "Offer received")
    if status in ("rejected", "archived") or "rejected" in ev:
        return _skip(f"{what} is closed ({'rejected' if 'rejected' in ev or status == 'rejected' else 'archived'}).",
                     "Closed")
    if status == "interviewing" or ev & {"interview", "screen"}:
        when = _parse(rec.get("interview_at"))
        stage = "interview" if (status == "interviewing" or "interview" in ev) else "screening call"
        reason = f"A {stage} for {what} is on"
        reason += f" ({when.strftime('%d %b %Y %H:%M')} UTC)." if when else "."
        reason += " Revise the skills the posting asks for and the project you would walk them through."
        urg = 92 if when and when - now <= timedelta(days=2) else 85
        return NextAction(kind="prep_interview", label=f"Prepare for the {stage}", reason=reason, urgency=urg,
                          due_at=when)
    if "reply" in ev:
        return NextAction(kind="follow_up", label="Answer the recruiter", urgency=80,
                          reason=f"{posting.company or 'The company'} replied about {posting.title}. Answer within a day "
                                 "and offer two time slots.")
    st = follow_up_state(rec, now)
    applied = _parse(rec.get("applied_at"))
    days = (now - applied).days if applied else None
    if st["count"] >= MAX_FOLLOW_UPS:
        return _skip(f"No reply after {st['count']} follow-ups — a third one hurts more than it helps. Move on.",
                     "Move on")
    due = _parse(st["next_due_at"])
    sent = f"{st['count']} of {MAX_FOLLOW_UPS} follow-ups sent" if st["count"] else "no follow-up sent yet"
    if st["can_send"]:
        return NextAction(kind="follow_up", label="Send a follow-up", due_at=due, urgency=_clamp(70 + min(days or 0, 21)),
                          reason=f"Applied {days} days ago with no reply; {sent}. One short, polite note now.")
    return NextAction(kind="follow_up", label="Wait, then follow up", due_at=due, urgency=10,
                      reason=(f"Applied {days} days ago" if days is not None else "Applied (date not recorded)")
                             + f"; {sent}. "
                             f"Follow up on {due.strftime('%d %b') if due else 'a later day'} if nobody replies.")


def decide(posting: JobPosting, match: Optional[MatchAssessment], profile=None, application_record: Optional[dict] = None,
           now: Optional[datetime] = None, *, tracking_status: str = "") -> NextAction:
    """The next action for one job. `profile` is accepted for future rules; the decision uses only the match,
    the posting and the application record (outcomes.py), so it is the same everywhere the job is shown."""
    now = _utc(now) or datetime.now(timezone.utc)
    status = tracking_status or (application_record or {}).get("status") or ""
    rec = dict(application_record or {})
    if status in ("applied", "interviewing", "offer", "rejected") or rec.get("applied_at"):
        return _after_applying(rec, status, posting, now)
    if status == "archived":
        return _skip("You archived this job.", "Archived")

    if match is None:
        return _skip("Not scored against your profile yet — rescore it to get a next step.", "Not scored")
    if match.scam and match.scam.level in ("critical", "high"):
        flag = match.scam.flags[0].detail if match.scam.flags else "scam signals in the posting"
        return _skip(f"Scam warning: {flag}", "Skip — scam signals")
    if posting.validation.status in ("closed", "invalid"):
        return _skip("The posting looks closed or no longer valid.", "Skip — closed")
    if match.verdict == "incompatible":
        return _skip(_blocking_reason(match), "Skip — not a fit")

    band = match.experience.band
    missing = [s for s in match.missing_required if s][:3]
    if match.verdict in ("weak", "stretch") and 1 <= len(missing) <= 2 and band != "out_of_range":
        names = " and ".join(missing)
        return NextAction(kind="build_proof", label=f"Prove {names} first", skills=missing, urgency=30,
                          reason=f"Fit {match.score}/100 is held back by {names}, which the posting requires and your "
                                 f"profile doesn't show. One small public project using {names} turns this into an application.")
    if match.verdict == "weak":
        return _skip(_blocking_reason(match), "Skip — weak fit")

    # --- good fit (strong / good, or a stretch with no missing required skill) ---------------------------------
    posted = _utc(posting.posted_at)
    age_h = max(0.0, (now - posted).total_seconds() / 3600) if posted else None
    fresh = age_h is not None and age_h < FRESH_HOURS
    src = posting.primary_source
    first_party = bool(src and src.first_party)
    reach = match.reach
    email = reach.application_email if reach else ""
    linkedin = bool(src and src.name == "linkedin") or "linkedin.com/" in (posting.apply_url or "")
    channel_bad = bool(reach and any(s.key == "channel" and s.points < 0 for s in reach.signals))
    crowded = linkedin or channel_bad or bool(reach and reach.level == "low")
    direct_route = first_party or bool(email)
    due = posted + timedelta(hours=FRESH_HOURS) if posted else None
    age_txt = (f"posted {age_h:.0f} hours ago" if age_h is not None and age_h < 48 else
               f"posted {age_h / 24:.0f} days ago" if age_h is not None else "posting date not shown")
    fit_txt = f"Fit {match.score}/100 ({match.verdict})"

    if match.track == "floor":
        return NextAction(kind="apply_now", label="Register on the official portal", urgency=40, due_at=due,
                          reason=f"Safety net: {posting.company} hires freshers in volume through national tests and "
                                 "drives — register on its official portal; the test date matters more than this post.")

    if age_h is not None and age_h >= STALE_DAYS * 24 and not (first_party and posting.validation.status == "active"):
        return _skip(f"Posted {age_h / 24:.0f} days ago and not confirmed open on the employer's own site — it is probably "
                     "filled. Spend the time on a fresh post instead.", "Skip — probably filled")

    if band in ("direct", "stretch"):
        exp = match.experience
        asked = (f"{exp.required_min:g}" + (f"–{exp.required_max:g}" if exp.required_max is not None else "+") + " years"
                 if exp.required_min is not None else "more experience")
        you = exp.candidate_label or (f"{exp.candidate_years:g} years" if exp.candidate_years else "less")
        tail = " Apply on their site within 72 hours too." if fresh and direct_route else ""
        return NextAction(kind="referral_first", label="Get a referral, then apply",
                          urgency=_clamp((60 if fresh else 48) + (match.score - 60) / 4), due_at=due if fresh else None,
                          reason=f"{fit_txt}, but the posting asks for {asked} and you have {you} — recruiters filter "
                                 f"on years, so a person has to put your resume forward.{tail}")
    if fresh and not crowded:
        hours_left = max(0.0, FRESH_HOURS - (age_h or 0))
        urg = 62 + 25 * (hours_left / FRESH_HOURS) + (match.score - 60) / 5 + (6 if direct_route else 0)
        route = ("on the company's own careers site" if first_party else f"by email to {email}" if email
                 else "— find the same role on the company's own careers site if you can")
        return NextAction(kind="apply_now", label="Apply now", urgency=_clamp(urg), due_at=due,
                          reason=f"{fit_txt}, {age_txt}. Apply {route} while you can still be among the first applicants.")
    why = ("a LinkedIn listing — hundreds apply there" if linkedin else
           (reach.headline if crowded and reach and reach.headline else "")
           or (f"{age_txt} — shortlists are forming" if age_h is not None else "the posting date is not shown"))
    if not crowded and age_h is None and direct_route:
        return NextAction(kind="apply_now", label="Apply now", urgency=_clamp(55 + (match.score - 60) / 5),
                          reason=f"{fit_txt}, on the company's own route; the posting date is not shown, so apply soon.")
    return NextAction(kind="referral_first", label="Ask for a referral", urgency=_clamp(45 + (match.score - 60) / 4),
                      reason=f"{fit_txt}, but {why}. A referral or a note to the hiring team gets it read.")


def as_dict(a: NextAction) -> dict:
    return a.model_dump(mode="json")
