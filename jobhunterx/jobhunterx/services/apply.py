"""
Auto-apply: get the application kit ready, then hand it to the browser agent.

Order (shown to the user as a checklist):
  1. Resume       — job-specific, one page. Reused if one exists for the current profile.
  2. Cover letter — job-specific (optional, see APPLY_WITH_COVER_LETTER).
  3. CV           — the longer, general document; also kept to one page when possible
                    (optional, see APPLY_WITH_CV).
  4. Browser      — the agent opens the application page and fills it in, live in the app.

The session (kit, steps, last page) is saved, so a stopped or interrupted run can
be continued from where it left off.
"""

from __future__ import annotations

import asyncio
import re
from pathlib import Path
from typing import Awaitable, Callable, Optional

from jobhunterx import storage
from jobhunterx.config import auth_ctx
from jobhunterx.config import database as db
from jobhunterx.config.logging import get_logger
from jobhunterx.config.settings import get_settings
from jobhunterx.domain.documents import GeneratedDocument
from jobhunterx.services import documents as docs_svc
from jobhunterx.services import profile as profile_svc

log = get_logger("apply")

Emit = Callable[[dict], Awaitable[None]]

_tasks: dict[str, asyncio.Task] = {}          # job id -> its documents being prepared (removed when done)
_starting: set[str] = set()                   # a second click while the first is still being checked

KIT_LABELS = {"resume": "Resume", "cover_letter": "Cover letter", "cv": "CV"}


class ApplyError(RuntimeError):
    pass


def running(job_id: str) -> bool:
    return job_id in _tasks or job_id in _starting


def _wanted() -> list[str]:
    s = get_settings()
    kinds = ["resume"]
    if getattr(s, "apply_with_cover_letter", True):
        kinds.append("cover_letter")
    if getattr(s, "apply_with_cv", True):
        kinds.append("cv")
    return kinds


def _safe_name(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "_", text).strip("_")[:40] or "candidate"


async def _job_dict(job_id: str) -> dict:
    row = await storage.get_row(job_id)
    if not row:
        raise ApplyError("Job not found.")
    posting, _ = storage.row_to_objects(row)
    url = (posting.apply_url or posting.canonical_url) if posting else (row.get("apply_url") or "")
    if not url:
        raise ApplyError("This job has no application link.")
    return {"id": job_id, "company": posting.company if posting else row.get("company", ""),
            "role": posting.title if posting else row.get("role", ""), "apply_url": url,
            "career_page_url": posting.canonical_url if posting else url, "person_id": storage.active_person(),
            "user_id": _user_id()}


def _user_id() -> Optional[str]:
    user = auth_ctx.current()
    return user.id if user else None


async def _existing(kind: str, job_id: str, profile_hash: str) -> Optional[GeneratedDocument]:
    docs = await storage.list_documents(job_id=None if kind == "cv" else job_id, kind=kind)
    current = [d for d in docs if d.profile_hash == profile_hash and d.has_pdf]
    if kind == "resume":                         # prefer a version that already fits on one page
        current.sort(key=lambda d: d.page_count != 1)
    return current[0] if current else None


async def _prepare_kit(sess, job_id: str, emit: Emit) -> tuple[dict, dict[str, str]]:
    """Check → generate what is missing → write the PDFs the agent will upload."""
    profile = await profile_svc.get_profile()
    if not profile:
        raise ApplyError("Add your resume first.")
    snapshot = await profile_svc.get_snapshot(profile)
    phash = profile.content_hash()
    kinds = _wanted()
    kit = {k: {"label": KIT_LABELS[k], "status": "checking", "pages": 0, "doc_id": None, "note": ""} for k in kinds}
    sess.update(kit=kit, message="Checking your documents…")

    folder = Path(get_settings().screenshots_full_path) / "apply" / job_id
    folder.mkdir(parents=True, exist_ok=True)
    who = _safe_name(profile.name or "")
    files: dict[str, str] = {}

    for kind in kinds:
        item = kit[kind]
        doc = await _existing(kind, job_id, phash)
        if doc:
            item.update(status="found", note="Already made for this profile")
        else:
            item.update(status="generating", note="Writing it now…")
            sess.update(kit=kit, message=f"Writing your {KIT_LABELS[kind] if kind == 'cv' else KIT_LABELS[kind].lower()}…")
            try:
                if kind == "cv":
                    doc = await docs_svc.generate_cv_doc(profile, snapshot, "", emit)
                else:
                    doc = await docs_svc.generate_for_job(job_id, kind, profile, snapshot, emit)
            except docs_svc.AlreadyGenerating:
                await asyncio.sleep(2)
                for _ in range(90):              # someone else is writing it — wait for theirs
                    doc = await _existing(kind, job_id, phash)
                    if doc:
                        break
                    await asyncio.sleep(2)
            except Exception as exc:
                if kind == "resume":
                    item.update(status="failed", note=str(exc)[:140])
                    sess.update(kit=kit)
                    raise ApplyError(f"Could not write your resume: {str(exc)[:140]}")
                item.update(status="skipped", note="Could not be written — applying without it")
                sess.update(kit=kit)
                continue
            if not doc:
                item.update(status="skipped" if kind != "resume" else "failed", note="Not ready in time")
                if kind == "resume":
                    raise ApplyError("Your resume was not ready in time. Try again.")
                continue
            item.update(status="made", note="Freshly written")
        pdf = await storage.get_document_pdf(doc.id)
        if not pdf:
            item.update(status="skipped", note="No PDF available")
            continue
        path = folder / f"{who}_{'Cover_Letter' if kind == 'cover_letter' else kind.upper() if kind == 'cv' else 'Resume'}.pdf"
        path.write_bytes(pdf)
        files[kind] = str(path.resolve())
        item.update(pages=doc.page_count, doc_id=doc.id)
        if kind in ("resume", "cv") and doc.page_count > 1:
            item["note"] = f"{doc.page_count} pages — the content could not be squeezed onto one"
        sess.update(kit=kit)

    profile_dict = profile.model_dump(mode="json")
    profile_dict["qa_memory"] = form_answers(profile, snapshot)
    return profile_dict, files


def form_answers(profile, snapshot) -> dict:
    """The application-form answers, with every empty one filled from what the profile already says (preferences,
    the years worked) — so the agent never meets an empty "Years of experience" or "Willing to relocate"."""
    qa = profile.qa_memory.model_dump(mode="json")
    pr = profile.preferences
    if not qa.get("notice_period") and pr.notice_period_days is not None:
        qa["notice_period"] = "Immediate joiner" if pr.notice_period_days == 0 else f"{pr.notice_period_days} days"
    if not qa.get("preferred_work_mode") and pr.work_modes:
        qa["preferred_work_mode"] = " / ".join(m.value.capitalize() for m in pr.work_modes)
    if not qa.get("willing_to_relocate"):
        qa["willing_to_relocate"] = "Yes" if pr.willing_to_relocate else "No"
    if not qa.get("years_of_experience") and snapshot is not None:
        qa["years_of_experience"] = f"{round(snapshot.professional_years, 1):g}"
    qa["current_total_lpa"] = profile.qa_memory.current_total_lpa
    return qa


async def _restore(job_id: str):
    """Get the in-memory session, or rebuild one from what was saved."""
    from jobhunterx.agents import browser_agent as ba
    sess = ba.get_session(job_id)
    if sess:
        return sess
    saved = await storage.get_apply_session(job_id)
    job = await _job_dict(job_id)
    _refuse_if_working(ba, job_id)               # another application may have started during the reads
    sess = ba.new_session(job)
    if saved:
        keep = {k: saved[k] for k in ("steps", "url", "title", "kit", "runs", "started_at") if k in saved}
        sess.data.update(keep)
    return sess


def _refuse_if_working(ba, job_id: str) -> None:
    """One application at a time per person: starting another would close the browser in the middle of a form."""
    busy = next((s for s in ba._sessions.values() if s.data["status"] in ba.ACTIVE and s.data.get("user_id") == _user_id()), None)
    if busy is None:
        return
    if busy.data["job_id"] == job_id:
        raise ApplyError("The agent is already working on this job.")
    raise ApplyError(f"The agent is still working on {busy.data['role'] or 'an application'} at {busy.data['company'] or 'another company'}. "
                     "Wait until it is done, or stop it first.")


async def start(job_id: str, emit: Emit, continuing: bool = False) -> dict:
    """Prepare the kit and launch the agent in the background. Returns the session snapshot."""
    if running(job_id):
        raise ApplyError("This application is already being prepared.")
    _starting.add(job_id)
    try:
        return await _start(job_id, emit, continuing)
    finally:
        _starting.discard(job_id)


async def _start(job_id: str, emit: Emit, continuing: bool) -> dict:
    from jobhunterx.agents import browser_agent as ba
    _refuse_if_working(ba, job_id)
    if ba.cloud_required() and not ba.browser_use_key():
        raise ApplyError("Auto-apply needs your own Browser Use API key (it runs the browser in your Browser Use cloud, "
                         "not on this server). Add it in Settings → Web search & browser.")
    if ba.busy_for(_user_id()):
        raise ApplyError(ba.busy_message())       # prod mode: one browser, and another user has it open

    if not continuing:
        from jobhunterx.intelligence import account_wall
        row = await storage.get_row(job_id)
        posting = storage.row_to_objects(row)[0] if row else None
        if posting is not None and account_wall.needs_account(posting):
            raise ApplyError("This job's site makes you sign in or create an account before applying, which the agent "
                             "can't do. Your resume, CV and cover letter can still be made here — then apply on their site.")
    if continuing:
        sess = await _restore(job_id)
        sess.update(status="preparing", message="Getting ready to continue…", notice="", result="")
    else:
        job = await _job_dict(job_id)
        await ba.close(job_id)                   # an earlier try of this job may still have its browser open
        _refuse_if_working(ba, job_id)           # another application may have started during the checks
        sess = ba.new_session(job)
    await db.update_job(job_id, status="preparing")

    async def go():
        try:
            profile, files = await _prepare_kit(sess, job_id, emit)
            await ba.launch(sess, profile, files, continuing=continuing)
        except asyncio.CancelledError:
            sess.update(status="stopped", message="Stopped", notice="Stopped before the browser opened.")
            await ba._park(sess)
        except Exception as exc:
            log.error("apply_failed", job_id=job_id, error=str(exc)[:200])
            await db.update_job(job_id, status="apply_failed")
            sess.update(status="failed", message="Could not start", notice=str(exc)[:200])
        finally:
            row = await storage.get_row(job_id)
            if row:
                from jobhunterx.services.jobs import summary
                await emit({"type": "job.updated", "job_id": job_id, "data": {"job": summary(row, None)}})

    task = _tasks[job_id] = asyncio.create_task(go())
    task.add_done_callback(lambda _: _tasks.pop(job_id, None))
    return sess.snapshot()


async def import_link(url: str, jd_text: str = "", title: str = "", company: str = "") -> str:
    """A job the user found somewhere else: save it as one of their jobs (so the tracker, documents and the agent all
    work on it) and return its id. The posting page is read when it can be; when it can't, the link alone is enough
    to apply — the documents are then written from the title and company given."""
    from urllib.parse import urlparse

    from jobhunterx.domain.job import JobPosting

    url = (url or "").strip()
    parts = urlparse(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ApplyError("That link doesn't look like a web address (it should start with https://).")
    if docs_svc._LINKEDIN.search(parts.hostname):
        raise ApplyError("LinkedIn applications are not automated. Open the job on the company's own site and use that link.")
    profile = await profile_svc.get_profile()
    if not profile:
        raise ApplyError("Add your resume first.")
    snapshot = await profile_svc.get_snapshot(profile)
    try:
        posting = await docs_svc.job_from_input(jd_text, url, title, company, snapshot)
    except docs_svc.BadTarget:
        if jd_text.strip():
            raise
        labels = parts.hostname.split(".")[:-1] or [parts.hostname]     # without the ending (.com, .ai)
        site = max(labels, key=len)                                       # jobs.zetalabs.ai -> zetalabs
        posting = JobPosting(title=(title or "").strip()[:120] or "Job application",
                             company=(company or "").strip()[:120] or site.capitalize(),
                             canonical_url=url, apply_url=url, description="")
    posting.canonical_url = posting.canonical_url or url
    posting.apply_url = url
    posting.id = ""                                # a real job id (the "custom-…" one is for documents only)
    job_id = await storage.save_job(posting, None, None)
    await storage.set_saved(job_id, True)
    return job_id


async def stop(job_id: str) -> Optional[dict]:
    from jobhunterx.agents import browser_agent as ba
    t = _tasks.get(job_id)
    if t:
        t.cancel()                        # still preparing documents
        await asyncio.wait({t}, timeout=5)
    return await ba.stop(job_id)


async def current() -> Optional[dict]:
    from jobhunterx.agents import browser_agent as ba
    sess = ba.current_session()
    if sess and sess.data.get("person_id") in (None, storage.active_person()) and sess.data.get("user_id") == _user_id():
        return sess.snapshot()
    snap = await storage.latest_apply_session()
    if snap and snap.get("status") == "needs_you":        # saved by an earlier run of the app: its browser is gone
        snap.update(status="stopped", live=False, control="agent", message="Browser closed",
                    notice="The browser is closed. Press Continue to start again from the last page.")
    return snap


async def cancel_all() -> None:
    from jobhunterx.agents import browser_agent as ba
    tasks = set(_tasks.values())
    for t in tasks:
        t.cancel()
    if tasks:
        await asyncio.wait(tasks, timeout=3)      # each saves itself as stopped while the database is still open
    await ba.stop_all_active_browsers()
