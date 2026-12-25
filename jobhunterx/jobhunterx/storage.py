"""
Persistence for the v2 domain (postings, matches, search runs, documents,
candidate snapshots), on the same SQLite database as the legacy tables.

The legacy `jobs` table is extended (not replaced) so the browser
auto-apply agent and interventions keep working: legacy columns (company,
role, location, apply_url, jd_text, match_score, status) are kept in sync.
"""

from __future__ import annotations

import hashlib
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from contextvars import ContextVar

import aiosqlite

from jobhunterx.config import app_state
from jobhunterx.config import auth_ctx
from jobhunterx.config import database as legacy
from jobhunterx.config.settings import server_settings
from jobhunterx.domain.candidate import CandidateSnapshot
from jobhunterx.domain.documents import GeneratedDocument
from jobhunterx.domain.job import JobPosting
from jobhunterx.domain.match import MatchAssessment

TRACKING_STATUSES = ["new", "saved", "preparing", "applied", "interviewing", "offer", "rejected", "archived"]

_JOB_COLUMNS = {
    "posting_json": "TEXT", "match_json": "TEXT", "fingerprint": "TEXT", "canonical_url": "TEXT",
    "ats_key": "TEXT", "run_id": "TEXT", "saved_at": "TEXT", "tracking_status": "TEXT DEFAULT 'new'",
    "verdict": "TEXT", "fit_score": "INTEGER", "profile_hash": "TEXT", "validation_status": "TEXT",
    "reach_score": "INTEGER", "connect_json": "TEXT",
    "outcome_json": "TEXT",          # what happened after applying (services/outcomes.py)
}

_SCHEMA = """
CREATE TABLE IF NOT EXISTS search_runs (
    id TEXT PRIMARY KEY, status TEXT NOT NULL, data_json TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, job_id TEXT, title TEXT, focus TEXT,
    profile_hash TEXT, data_json TEXT NOT NULL, pdf BLOB, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_job ON documents(job_id, kind);
CREATE TABLE IF NOT EXISTS snapshots (
    profile_hash TEXT PRIMARY KEY, data_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT
);
CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS apply_sessions (
    job_id TEXT PRIMARY KEY, person_id TEXT, status TEXT NOT NULL, data_json TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS company_monitors (
    id TEXT PRIMARY KEY, person_id TEXT, company TEXT NOT NULL, location TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL, data_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_company_monitors_person ON company_monitors(person_id);
-- Every search run a job was found in. jobs.run_id only keeps the LATEST run, so a job found again by a new search
-- used to vanish from the older run's list; this keeps the full membership (v6).
CREATE TABLE IF NOT EXISTS job_runs (
    job_id TEXT NOT NULL, run_id TEXT NOT NULL, seen_at TEXT NOT NULL, PRIMARY KEY (job_id, run_id)
);
CREATE INDEX IF NOT EXISTS idx_job_runs_run ON job_runs(run_id);
CREATE TABLE IF NOT EXISTS referral_contacts (
    id TEXT PRIMARY KEY, person_id TEXT, name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '',
    company_key TEXT NOT NULL DEFAULT '', relation TEXT NOT NULL DEFAULT 'other', linkedin_url TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', position TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual', connected_on TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_referral_contacts_person ON referral_contacts(person_id, company_key);
CREATE TABLE IF NOT EXISTS referral_asks (
    id TEXT PRIMARY KEY, person_id TEXT, contact_id TEXT NOT NULL, job_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'to_ask', asked_at TEXT, follow_ups INTEGER NOT NULL DEFAULT 0, last_follow_up_at TEXT,
    notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE(person_id, contact_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_referral_asks_person ON referral_asks(person_id, status);
CREATE TABLE IF NOT EXISTS coach_plans (
    id TEXT PRIMARY KEY, person_id TEXT, status TEXT NOT NULL, data_json TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coach_plans_person ON coach_plans(person_id);
CREATE TABLE IF NOT EXISTS interview_packs (
    id TEXT PRIMARY KEY, person_id TEXT, job_id TEXT NOT NULL, profile_hash TEXT NOT NULL,
    data_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_interview_packs_job ON interview_packs(person_id, job_id);
CREATE TABLE IF NOT EXISTS interview_attempts (
    id TEXT PRIMARY KEY, person_id TEXT, job_id TEXT NOT NULL, topic TEXT, score INTEGER,
    data_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_interview_attempts_job ON interview_attempts(person_id, job_id);
"""

SCHEMA_VERSION = 6          # v5: referral contacts/asks, coach plans, interview packs/attempts; v6: job_runs membership
# Tables whose rows belong to one person (a "profile" in the UI). Every query on them is scoped.
_PERSON_TABLES = ("profiles", "jobs", "documents", "search_runs")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _conn():
    return legacy.pooled()


async def migrate() -> None:
    async with _conn() as db:
        cur = await db.execute("PRAGMA table_info(jobs)")
        have = {r[1] for r in await cur.fetchall()}
        for col, typ in _JOB_COLUMNS.items():
            if col not in have:
                await db.execute(f"ALTER TABLE jobs ADD COLUMN {col} {typ}")
        await db.executescript(_SCHEMA)
        for col in ("fingerprint", "ats_key", "canonical_url", "run_id"):
            await db.execute(f"CREATE INDEX IF NOT EXISTS idx_jobs_{col} ON jobs({col})")
        # v4: multiple people. Add person_id everywhere, then give legacy rows an owner.
        for table in _PERSON_TABLES:
            cur = await db.execute(f"PRAGMA table_info({table})")
            if "person_id" not in {r[1] for r in await cur.fetchall()}:
                await db.execute(f"ALTER TABLE {table} ADD COLUMN person_id TEXT")
            await db.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_person ON {table}(person_id)")
        # prod mode: each person (profile) belongs to one login user; NULL = the local single-user app
        cur = await db.execute("PRAGMA table_info(people)")
        if "user_id" not in {r[1] for r in await cur.fetchall()}:
            await db.execute("ALTER TABLE people ADD COLUMN user_id TEXT")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_people_user ON people(user_id)")
        orphans = 0
        for table in _PERSON_TABLES:
            orphans += (await (await db.execute(f"SELECT COUNT(*) FROM {table} WHERE person_id IS NULL")).fetchone())[0]
        if orphans and server_settings().prod and await (await db.execute(
                "SELECT 1 FROM people WHERE user_id IS NOT NULL LIMIT 1")).fetchone():
            orphans = 0         # login already in use: the most recent profile can be another user's, so leave them unowned
        if orphans:
            row = await (await db.execute("SELECT id FROM people ORDER BY COALESCE(last_used_at, created_at) DESC LIMIT 1")).fetchone()
            pid = row[0] if row else None
            if pid is None:
                name = "My profile"
                prof = await (await db.execute("SELECT data_json FROM profiles ORDER BY created_at DESC LIMIT 1")).fetchone()
                if prof:
                    try:
                        name = (json.loads(prof[0]).get("name") or "").strip() or name
                    except ValueError:
                        pass
                pid = str(uuid.uuid4())
                await db.execute("INSERT INTO people (id, name, created_at, last_used_at) VALUES (?, ?, ?, ?)", (pid, name, _now(), _now()))
            for table in _PERSON_TABLES:
                await db.execute(f"UPDATE {table} SET person_id = ? WHERE person_id IS NULL", (pid,))
        # v6: run membership. Backfill from the one run each job remembers, and drop links to deleted jobs.
        await db.execute("INSERT OR IGNORE INTO job_runs (job_id, run_id, seen_at) "
                         "SELECT id, run_id, COALESCE(updated_at, created_at, ?) FROM jobs WHERE run_id IS NOT NULL AND run_id != ''",
                         (_now(),))
        await db.execute("DELETE FROM job_runs WHERE job_id NOT IN (SELECT id FROM jobs)")
        await db.execute("INSERT INTO schema_meta (key, value) VALUES ('version', ?) "
                         "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (str(SCHEMA_VERSION),))
        await db.commit()


# ---------------------------------------------------------------------------
# People (the profiles you can switch between)
# ---------------------------------------------------------------------------

# The profile a request (and every task it starts) works for, fixed when the request begins. A resume still being
# read, a document still being written or an application still being prepared keeps saving into the profile it
# started for, even if the person switches to another profile meanwhile. Set by PinPerson (api/main.py).
_pinned: ContextVar[Optional[str]] = ContextVar("jhx_pinned_person", default=None)


def pin_person(pid: Optional[str]):
    return _pinned.set(pid)


def active_person() -> Optional[str]:
    pinned = _pinned.get()
    if pinned:
        return pinned
    user = auth_ctx.current()
    if user is not None:            # prod mode: every signed-in user has their own open profile
        return user.active_person
    return app_state.get("people.active")


def _owner(alias: str = "") -> tuple[str, tuple]:
    """SQL filter for people the current user may see (everyone's in the local single-user app)."""
    user = auth_ctx.current()
    if user is None:
        return "1 = 1", ()
    return f"{alias}user_id = ?", (user.id,)


# Each kind of record, and how to find the person it belongs to.
_OWNED = {
    "job": "SELECT person_id FROM jobs WHERE id = ?",
    "document": "SELECT person_id FROM documents WHERE id = ?",
    "monitor": "SELECT person_id FROM company_monitors WHERE id = ?",
    "run": "SELECT person_id FROM search_runs WHERE id = ?",
    "apply": "SELECT person_id FROM apply_sessions WHERE job_id = ?",
    "person": "SELECT id FROM people WHERE id = ?",
    "plan": "SELECT person_id FROM coach_plans WHERE id = ?",
}


async def owns(kind: str, oid: str) -> bool:
    """True when the signed-in user owns this record (always True without login). An unknown id is False in
    prod mode, so a guessed id answers exactly like a missing one."""
    user = auth_ctx.current()
    if user is None:
        return True
    async with _conn() as db:
        row = await (await db.execute(f"SELECT 1 FROM people WHERE user_id = ? AND id = ({_OWNED[kind]})",
                                      (user.id, oid))).fetchone()
    return row is not None


async def people_of_user(user_id: str) -> list[str]:
    async with _conn() as db:
        return [r[0] for r in await (await db.execute(
            "SELECT id FROM people WHERE user_id = ? ORDER BY COALESCE(last_used_at, created_at) DESC", (user_id,))).fetchall()]


def _scope(where: str = "", params: tuple = ()) -> tuple[str, tuple]:
    """Prefix a WHERE clause with the active person filter."""
    pid = active_person()
    # a signed-in user without a profile yet sees nothing: ownerless rows are not theirs
    clause = "person_id = ?" if pid else "person_id IS NULL" if auth_ctx.current() is None else "0 = 1"
    p = (pid,) if pid else ()
    return (f"{clause} AND ({where})" if where else clause), (*p, *params)


async def list_people() -> list[dict]:
    """Every person with a few facts for the picker (headline, location, job counts)."""
    where, params = _owner("p.")
    async with _conn() as db:
        db.row_factory = aiosqlite.Row
        people = [dict(r) for r in await (await db.execute(
            "SELECT p.*, "
            "(SELECT COUNT(*) FROM jobs j WHERE j.person_id = p.id) AS jobs, "
            "(SELECT COUNT(*) FROM jobs j WHERE j.person_id = p.id AND j.saved_at IS NOT NULL) AS saved "
            f"FROM people p WHERE {where} ORDER BY COALESCE(p.last_used_at, p.created_at) DESC", params)).fetchall()]
        for r in people:
            row = await (await db.execute("SELECT data_json FROM profiles WHERE person_id = ? ORDER BY created_at DESC LIMIT 1",
                                          (r["id"],))).fetchone()
            prof: dict = {}
            if row:
                try:
                    prof = json.loads(row[0])
                except ValueError:   # a corrupt profile row must never hide the person
                    prof = {}
            r["has_profile"] = bool(row)
            r["headline"] = (prof.get("suggested_role") or "").strip()
            r["location"] = (prof.get("location") or "").strip()
    return people


_person_user: dict[str, Optional[str]] = {}


async def user_of_person(pid: str) -> Optional[str]:
    """The login user a profile belongs to (None in the local app). Remembered: a profile never changes owner."""
    if pid not in _person_user:
        async with _conn() as db:
            row = await (await db.execute("SELECT user_id FROM people WHERE id = ?", (pid,))).fetchone()
        if row is None:
            return None
        _person_user[pid] = row[0]
    return _person_user[pid]


async def pending_interventions() -> list[dict]:
    """Pending interventions of the open profile only — another profile's application never shows here."""
    where, params = _scope()
    async with _conn() as db:
        db.row_factory = aiosqlite.Row
        rows = await (await db.execute(
            "SELECT i.id, i.job_id, i.hitl_type, i.url, i.company, i.role, i.status, i.created_at "
            f"FROM intervention_sessions i JOIN jobs j ON j.id = i.job_id WHERE i.status = 'pending' AND j.{where} "
            "ORDER BY i.created_at DESC", params)).fetchall()
        return [dict(r) for r in rows]


async def get_person(pid: str) -> Optional[dict]:
    """The person, or None when it does not exist or belongs to another user."""
    where, params = _owner()
    async with _conn() as db:
        db.row_factory = aiosqlite.Row
        row = await (await db.execute(f"SELECT * FROM people WHERE id = ? AND {where}", (pid, *params))).fetchone()
        return dict(row) if row else None


async def create_person(name: str) -> str:
    pid = str(uuid.uuid4())
    user = auth_ctx.current()
    async with _conn() as db:
        await db.execute("INSERT INTO people (id, name, created_at, last_used_at, user_id) VALUES (?, ?, ?, ?, ?)",
                         (pid, (name or "").strip()[:80] or "New profile", _now(), _now(), user.id if user else None))
        await db.commit()
    return pid


async def rename_person(pid: str, name: str) -> bool:
    where, params = _owner()
    async with _conn() as db:
        cur = await db.execute(f"UPDATE people SET name = ? WHERE id = ? AND {where}",
                               ((name or "").strip()[:80] or "Profile", pid, *params))
        await db.commit()
        return cur.rowcount > 0


async def activate_person(pid: Optional[str]) -> None:
    _pinned.set(pid)                # the rest of this request works for the newly opened profile
    if pid:
        async with _conn() as db:
            await db.execute("UPDATE people SET last_used_at = ? WHERE id = ?", (_now(), pid))
            await db.commit()
    user = auth_ctx.current()
    if user is not None:            # prod mode: remembered per user, never in the shared app state
        user.active_person = pid
        async with _conn() as db:
            await db.execute("UPDATE users SET active_person = ? WHERE id = ?", (pid, user.id))
            await db.commit()
        from jobhunterx import auth
        auth.forget_user(user.id)       # the login cache must not hand out the previous profile for a few seconds
        return
    await app_state.set("people.active", pid)


async def ensure_active_person(default_name: str = "") -> str:
    """Return the active person, creating one when the app has none yet (first upload / first save)."""
    pid = active_person()
    if pid and await get_person(pid):
        return pid
    people = await list_people()
    pid = people[0]["id"] if people else await create_person(default_name or "My profile")
    await activate_person(pid)
    return pid


async def heal_active_person() -> None:
    """At startup: the remembered person may have been deleted — fall back to the most recent one."""
    pid = active_person()
    if pid and await get_person(pid):
        return
    people = await list_people()
    await app_state.set("people.active", people[0]["id"] if people else None)


async def delete_person(pid: str) -> None:
    if not await get_person(pid):
        return                      # not this user's
    async with _conn() as db:
        ids = [r[0] for r in await (await db.execute("SELECT id FROM jobs WHERE person_id = ?", (pid,))).fetchall()]
    for jid in ids:
        await legacy.delete_job(jid)
    async with _conn() as db:
        for table in ("profiles", "documents", "search_runs", "apply_sessions", "company_monitors",
                      "referral_contacts", "referral_asks", "coach_plans", "interview_packs",
                      "interview_attempts"):
            await db.execute(f"DELETE FROM {table} WHERE person_id = ?", (pid,))
        await db.execute("DELETE FROM people WHERE id = ?", (pid,))
        await db.commit()
    answers = app_state.get("today.answers") or {}
    if pid in answers:
        await app_state.set("today.answers", {k: v for k, v in answers.items() if k != pid})
    if active_person() == pid:
        if auth_ctx.current() is not None:
            people = await list_people()
            await activate_person(people[0]["id"] if people else None)
            return
        await app_state.set("people.active", None)
        await heal_active_person()


# ---------------------------------------------------------------------------
# Jobs
# ---------------------------------------------------------------------------

def _ats_key(job: JobPosting) -> str:
    return f"{job.ats.kind}:{job.ats.token.lower()}:{job.ats.job_id}" if job.ats and job.ats.job_id else ""


async def find_existing(db, job: JobPosting) -> Optional[str]:
    for col, val in (("ats_key", _ats_key(job)), ("canonical_url", job.canonical_url), ("fingerprint", job.fingerprint)):
        if val:
            where, params = _scope(f"{col} = ?", (val,))
            cur = await db.execute(f"SELECT id FROM jobs WHERE {where} LIMIT 1", params)
            row = await cur.fetchone()
            if row:
                return row[0]
    return None


async def save_job(job: JobPosting, match: Optional[MatchAssessment], run_id: Optional[str]) -> str:
    """Insert or update a posting (dedup against stored jobs). Returns job id."""
    async with _conn() as db:
        existing = await find_existing(db, job)
        job.id = existing or job.id or str(uuid.uuid4())
        posting_json = job.model_dump_json()
        match_json = match.model_dump_json() if match else None
        url = job.apply_url or job.canonical_url
        pid = active_person()
        # the legacy UNIQUE hash is per person, so two people can track the same posting
        legacy_hash = hashlib.sha256(f"{pid or ''}|{url}".encode()).hexdigest() if url else None
        vals = {
            "company": job.company or "Unknown company", "role": job.title, "location": job.location_raw,
            "career_page_url": job.canonical_url, "apply_url": url, "jd_text": job.description,
            "source": job.primary_source.name if job.primary_source else "", "discovery_confidence": job.validation.confidence,
            "match_score": (match.score / 100) if match else None, "posting_json": posting_json, "match_json": match_json,
            "fingerprint": job.fingerprint, "canonical_url": job.canonical_url, "ats_key": _ats_key(job) or None,
            "verdict": match.verdict if match else None, "fit_score": match.score if match else None,
            "reach_score": match.reach.score if match and match.reach else None,
            "profile_hash": match.profile_hash if match else None, "validation_status": job.validation.status,
        }
        if existing:
            if run_id:
                vals["run_id"] = run_id
            sets = ", ".join(f"{k} = ?" for k in vals)
            await db.execute(f"UPDATE jobs SET {sets}, updated_at = ? WHERE id = ?", (*vals.values(), _now(), job.id))
        else:
            # apply_url_hash is UNIQUE in the legacy schema — a different posting with
            # the same URL is the same job.
            if legacy_hash:
                cur = await db.execute("SELECT id FROM jobs WHERE apply_url_hash = ?", (legacy_hash,))
                row = await cur.fetchone()
                if row:
                    job.id = row[0]
                    sets = ", ".join(f"{k} = ?" for k in vals)
                    await db.execute(f"UPDATE jobs SET {sets}, run_id = ?, updated_at = ? WHERE id = ?",
                                     (*vals.values(), run_id, _now(), job.id))
                    await _link_run(db, job.id, run_id)
                    await db.commit()
                    return job.id
            vals.update({"id": job.id, "apply_url_hash": legacy_hash, "status": "discovered", "run_id": run_id, "person_id": pid,
                         "tracking_status": "new", "created_at": _now(), "updated_at": _now()})
            cols = ", ".join(vals)
            await db.execute(f"INSERT INTO jobs ({cols}) VALUES ({', '.join('?' for _ in vals)})", tuple(vals.values()))
        await _link_run(db, job.id, run_id)
        await db.commit()
    return job.id


async def _link_run(db, job_id: str, run_id: Optional[str]) -> None:
    """Remember that this run found this job (kept even when a later run finds it again)."""
    if run_id:
        await db.execute("INSERT OR IGNORE INTO job_runs (job_id, run_id, seen_at) VALUES (?, ?, ?)", (job_id, run_id, _now()))


async def update_match(job_id: str, match: MatchAssessment) -> None:
    async with _conn() as db:
        await db.execute(
            "UPDATE jobs SET match_json = ?, verdict = ?, fit_score = ?, match_score = ?, reach_score = ?, profile_hash = ?, "
            "updated_at = ? WHERE id = ?",
            (match.model_dump_json(), match.verdict, match.score, match.score / 100,
             match.reach.score if match.reach else None, match.profile_hash, _now(), job_id))
        await db.commit()


async def set_connection(job_id: str, data: dict) -> None:
    """The Connector's referral kit for a job (routes to a real person + drafts)."""
    async with _conn() as db:
        await db.execute("UPDATE jobs SET connect_json = ? WHERE id = ?", (json.dumps(data), job_id))
        await db.commit()


def connection_of(row: dict) -> Optional[dict]:
    try:
        return json.loads(row["connect_json"]) if row.get("connect_json") else None
    except ValueError:
        return None


async def update_posting(job: JobPosting) -> None:
    async with _conn() as db:
        await db.execute("UPDATE jobs SET posting_json = ?, validation_status = ?, updated_at = ? WHERE id = ?",
                         (job.model_dump_json(), job.validation.status, _now(), job.id))
        await db.commit()


def row_to_objects(row: dict) -> tuple[Optional[JobPosting], Optional[MatchAssessment]]:
    posting = None
    if row.get("posting_json"):
        try:
            posting = JobPosting.model_validate_json(row["posting_json"])
        except ValueError:
            posting = None
    if posting is None:  # legacy row discovered by the old pipeline
        posting = JobPosting(id=row["id"], title=row.get("role") or "", company=row.get("company") or "",
                             location_raw=row.get("location") or "", description=row.get("jd_text") or "",
                             apply_url=row.get("apply_url") or "", canonical_url=row.get("career_page_url") or "")
    posting.id = row["id"]
    match = None
    if row.get("match_json"):
        try:
            match = MatchAssessment.model_validate_json(row["match_json"])
        except ValueError:
            match = None
    return posting, match


async def get_rows(job_ids: list[str]) -> dict[str, dict]:
    """Several jobs in one query (id -> row), e.g. the job behind each document in a list."""
    ids = list(dict.fromkeys(i for i in job_ids if i))
    if not ids:
        return {}
    async with _conn() as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(f"SELECT id, company, role, location, apply_url, posting_json, career_page_url, jd_text "
                               f"FROM jobs WHERE id IN ({','.join('?' for _ in ids)})", ids)
        return {r["id"]: dict(r) for r in await cur.fetchall()}


async def get_row(job_id: str) -> Optional[dict]:
    async with _conn() as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,))
        row = await cur.fetchone()
        return dict(row) if row else None


async def list_rows(where: str = "", params: tuple = (), order: str = "fit_score DESC", limit: int = 200,
                    offset: int = 0) -> list[dict]:
    sql = "SELECT id, company, role, location, apply_url, status, posting_json, match_json, run_id, saved_at, " \
          "tracking_status, verdict, fit_score, reach_score, profile_hash, validation_status, created_at, updated_at, " \
          "outcome_json, (tailored_pdf IS NOT NULL) AS has_legacy_pdf, (connect_json IS NOT NULL) AS has_kit FROM jobs"
    where, params = _scope(where, params)
    sql += f" WHERE {where}"
    sql += f" ORDER BY {order}, id LIMIT ? OFFSET ?"          # id: a stable order, so pages never overlap or skip
    async with _conn() as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(sql, (*params, limit, max(0, offset)))
        return [dict(r) for r in await cur.fetchall()]


async def count_many(conditions: dict[str, str], where: str = "", params: tuple = ()) -> dict[str, int]:
    """Several COUNTs in one query: one per named condition (no parameters), all within `where`."""
    where, params = _scope(where, params)
    cols = ", ".join(f"COALESCE(SUM(CASE WHEN {cond or '1=1'} THEN 1 ELSE 0 END), 0)" for cond in conditions.values())
    async with _conn() as db:
        cur = await db.execute(f"SELECT {cols} FROM jobs WHERE {where}", params)
        row = await cur.fetchone()
    return dict(zip(conditions, row))


async def job_cities(where: str = "", params: tuple = ()) -> list[str]:
    """City names of the matching jobs, the ones with most jobs first (a country standing in for a city is left out)."""
    where, params = _scope(where, params)
    async with _conn() as db:
        cur = await db.execute(
            f"SELECT TRIM(l.value) FROM (SELECT posting_json FROM jobs WHERE {where} AND posting_json IS NOT NULL) j, "
            "json_each(j.posting_json, '$.locations') l WHERE TRIM(l.value) != '' AND LOWER(l.value) != 'remote' AND LOWER(l.value) NOT IN "
            "(SELECT LOWER(value) FROM json_each(j.posting_json, '$.countries')) "
            "GROUP BY LOWER(TRIM(l.value)) ORDER BY COUNT(*) DESC, 1 LIMIT 60", params)
        return [r[0] for r in await cur.fetchall()]


async def job_exists_many(jobs: list[JobPosting]) -> set[int]:
    """Indexes of the given postings that are already stored — one connection for the whole batch."""
    out = set()
    async with _conn() as db:
        for i, job in enumerate(jobs):
            if await find_existing(db, job) is not None:
                out.add(i)
    return out


def company_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (name or "").lower())


async def company_history() -> dict[str, dict]:
    """Per employer, what earlier searches already brought this person: how many jobs, how many were a real fit,
    how many were not. Searches use it to look past employers already covered (or never a fit) for new ones."""
    where, params = _scope()
    async with _conn() as db:
        cur = await db.execute(
            "SELECT company, COUNT(*), "
            "SUM(CASE WHEN verdict IN ('strong','good') THEN 1 ELSE 0 END), "
            "SUM(CASE WHEN verdict = 'incompatible' OR COALESCE(fit_score, 100) < 45 THEN 1 ELSE 0 END) "
            f"FROM jobs WHERE {where} GROUP BY company", params)
        rows = await cur.fetchall()
    out: dict[str, dict] = {}
    for company, total, good, poor in rows:
        k = company_key(company)
        if not k or k == "unknowncompany":
            continue
        h = out.setdefault(k, {"total": 0, "good": 0, "poor": 0})
        h["total"] += total or 0
        h["good"] += good or 0
        h["poor"] += poor or 0
    return out


async def stored_urls() -> set[str]:
    """Every posting link this person already has (canonical and apply links)."""
    where, params = _scope()
    async with _conn() as db:
        cur = await db.execute(f"SELECT career_page_url, apply_url FROM jobs WHERE {where}", params)
        return {u for row in await cur.fetchall() for u in row if u}


async def count(where: str = "", params: tuple = ()) -> int:
    where, params = _scope(where, params)
    async with _conn() as db:
        cur = await db.execute(f"SELECT COUNT(*) FROM jobs WHERE {where}", params)
        return (await cur.fetchone())[0]


async def set_saved(job_id: str, saved: bool) -> bool:
    async with _conn() as db:
        if saved:
            cur = await db.execute(
                "UPDATE jobs SET saved_at = COALESCE(saved_at, ?), "
                "tracking_status = CASE WHEN tracking_status IS NULL OR tracking_status = 'new' THEN 'saved' ELSE tracking_status END "
                "WHERE id = ?", (_now(), job_id))
        else:
            cur = await db.execute(
                "UPDATE jobs SET saved_at = NULL, "
                "tracking_status = CASE WHEN tracking_status = 'saved' THEN 'new' ELSE tracking_status END WHERE id = ?",
                (job_id,))
        await db.commit()
        return cur.rowcount > 0


async def set_tracking(job_id: str, status: str) -> bool:
    async with _conn() as db:
        saved_clause = ", saved_at = COALESCE(saved_at, ?)" if status != "new" else ""
        params = (status, _now(), job_id) if saved_clause else (status, job_id)
        cur = await db.execute(f"UPDATE jobs SET tracking_status = ?{saved_clause} WHERE id = ?", params)
        await db.commit()
        return cur.rowcount > 0


async def set_outcome(job_id: str, outcome: dict) -> bool:
    async with _conn() as db:
        cur = await db.execute("UPDATE jobs SET outcome_json = ? WHERE id = ?", (json.dumps(outcome), job_id))
        await db.commit()
        return cur.rowcount > 0


async def list_outcomes() -> list[dict]:
    """Outcome records of the active profile's tracked jobs."""
    where, params = _scope("outcome_json IS NOT NULL")
    async with _conn() as db:
        cur = await db.execute(f"SELECT id, outcome_json, tracking_status FROM jobs WHERE {where}", params)
        rows = await cur.fetchall()
    out = []
    for jid, raw, status in rows:
        try:
            out.append({"id": jid, "status": status, **json.loads(raw)})
        except (TypeError, ValueError):
            continue
    return out


async def delete_jobs(scope: str) -> int:
    async with _conn() as db:
        where, params = _scope("1 = 1" if scope == "all" else
                               "saved_at IS NULL AND COALESCE(tracking_status,'new') IN ('new','archived')")
        ids = [r[0] for r in await (await db.execute(f"SELECT id FROM jobs WHERE {where}", params)).fetchall()]
    for jid in ids:
        await legacy.delete_job(jid)
    if ids:
        async with _conn() as db:
            await db.execute(f"DELETE FROM documents WHERE job_id IN ({','.join('?' for _ in ids)})", ids)
            await db.commit()
    return len(ids)


# ---------------------------------------------------------------------------
# Search runs
# ---------------------------------------------------------------------------

async def save_run(run: dict) -> None:
    async with _conn() as db:
        await db.execute(
            "INSERT INTO search_runs (id, status, data_json, created_at, updated_at, person_id) VALUES (?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(id) DO UPDATE SET status = excluded.status, data_json = excluded.data_json, updated_at = excluded.updated_at",
            (run["id"], run["status"], json.dumps(run, default=str), run.get("started_at") or _now(), _now(), run.get("person_id")))
        await db.commit()


async def get_run(run_id: str) -> Optional[dict]:
    async with _conn() as db:
        cur = await db.execute("SELECT data_json FROM search_runs WHERE id = ?", (run_id,))
        row = await cur.fetchone()
        return json.loads(row[0]) if row else None


async def latest_run() -> Optional[dict]:
    async with _conn() as db:
        where, params = _scope()
        cur = await db.execute(f"SELECT data_json FROM search_runs WHERE {where} ORDER BY created_at DESC LIMIT 1", params)
        row = await cur.fetchone()
        return json.loads(row[0]) if row else None


async def mark_interrupted_runs() -> None:
    """Runs left 'running' by a previous process can never finish."""
    async with _conn() as db:
        cur = await db.execute("SELECT id, data_json FROM search_runs WHERE status IN ('queued','running')")
        for rid, data in await cur.fetchall():
            run = json.loads(data)
            run.update(status="failed", error="Interrupted by a server restart.", finished_at=_now())
            await db.execute("UPDATE search_runs SET status = 'failed', data_json = ? WHERE id = ?", (json.dumps(run), rid))
        await db.commit()


# ---------------------------------------------------------------------------
# Auto-apply sessions (what the browser agent did, so you can continue later)
# ---------------------------------------------------------------------------

_APPLY_ACTIVE = ("preparing", "launching", "running", "paused", "stopping")


async def save_apply_session(snap: dict) -> None:
    async with _conn() as db:
        await db.execute(
            "INSERT INTO apply_sessions (job_id, person_id, status, data_json, updated_at) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(job_id) DO UPDATE SET status = excluded.status, data_json = excluded.data_json, "
            "updated_at = excluded.updated_at, person_id = COALESCE(excluded.person_id, apply_sessions.person_id)",
            (snap["job_id"], snap.get("person_id"), snap.get("status", ""), json.dumps(snap, default=str), _now()))
        await db.commit()


async def get_apply_session(job_id: str) -> Optional[dict]:
    async with _conn() as db:
        cur = await db.execute("SELECT data_json FROM apply_sessions WHERE job_id = ?", (job_id,))
        row = await cur.fetchone()
        return json.loads(row[0]) if row else None


async def latest_apply_session() -> Optional[dict]:
    where, params = _scope()
    async with _conn() as db:
        cur = await db.execute(f"SELECT data_json FROM apply_sessions WHERE {where} ORDER BY updated_at DESC LIMIT 1", params)
        row = await cur.fetchone()
        return json.loads(row[0]) if row else None


# ---------------------------------------------------------------------------
# Custom company monitors (Company Scout recipes)
# ---------------------------------------------------------------------------

async def save_monitor(m: dict) -> None:
    m["updated_at"] = _now()
    async with _conn() as db:
        await db.execute(
            "INSERT INTO company_monitors (id, person_id, company, location, status, data_json, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, "
            "data_json = excluded.data_json, updated_at = excluded.updated_at, location = excluded.location",
            (m["id"], m.get("person_id"), m["company"], m.get("location", ""), m.get("status", ""),
             json.dumps(m, default=str), m.get("created_at") or _now(), m["updated_at"]))
        await db.commit()


async def update_monitor(m: dict) -> bool:
    """Like save_monitor for one that exists; False when it was deleted meanwhile (a running scout must not bring it back)."""
    m["updated_at"] = _now()
    async with _conn() as db:
        cur = await db.execute("UPDATE company_monitors SET status = ?, data_json = ?, updated_at = ? WHERE id = ?",
                               (m.get("status", ""), json.dumps(m, default=str), m["updated_at"], m["id"]))
        await db.commit()
        return cur.rowcount > 0


async def mark_interrupted_monitors() -> None:
    """A scout from a previous process is gone: a company it already knew stays ready, a new one can be scouted again."""
    async with _conn() as db:
        cur = await db.execute("SELECT data_json FROM company_monitors WHERE status IN ('queued', 'scouting')")
        rows = [json.loads(r[0]) for r in await cur.fetchall()]
    for m in rows:
        m.update(status="ready" if m.get("recipe") else "failed", message="Scouting was interrupted",
                 error="The app restarted while this was being scouted. Press Re-scout.")
        await update_monitor(m)


async def list_monitors(person_id: Optional[str] = None) -> list[dict]:
    pid = person_id if person_id is not None else active_person()
    if pid is None and auth_ctx.current() is not None:
        return []
    async with _conn() as db:
        cur = await db.execute("SELECT data_json FROM company_monitors WHERE person_id IS ? ORDER BY created_at DESC", (pid,))
        return [json.loads(r[0]) for r in await cur.fetchall()]


async def get_monitor(monitor_id: str) -> Optional[dict]:
    async with _conn() as db:
        cur = await db.execute("SELECT data_json FROM company_monitors WHERE id = ?", (monitor_id,))
        row = await cur.fetchone()
        return json.loads(row[0]) if row else None


async def delete_monitor(monitor_id: str) -> bool:
    async with _conn() as db:
        cur = await db.execute("DELETE FROM company_monitors WHERE id = ?", (monitor_id,))
        await db.commit()
        return cur.rowcount > 0


async def find_monitor_recipe(company: str, location: str) -> Optional[dict]:
    """A recipe any profile already learned for this company + place: scouting is one-time work, not per person."""
    async with _conn() as db:
        cur = await db.execute("SELECT data_json FROM company_monitors WHERE lower(company) = lower(?) AND "
                               "lower(location) = lower(?) AND status = 'ready' ORDER BY updated_at DESC LIMIT 1",
                               (company.strip(), location.strip()))
        row = await cur.fetchone()
        return json.loads(row[0]) if row else None


async def mark_interrupted_apply_sessions() -> None:
    """A browser from a previous process is gone; keep the steps so the user can start again from there."""
    async with _conn() as db:
        cur = await db.execute("SELECT job_id, status, data_json FROM apply_sessions")
        for jid, status, data in await cur.fetchall():
            snap = json.loads(data)
            if status in _APPLY_ACTIVE or status == "needs_you":
                snap.update(status="stopped", message="Stopped",
                            notice="The app restarted while this was running. Press Continue to pick up from the last page.")
            elif not snap.get("live"):
                continue
            snap.update(live=False, control="agent")
            await db.execute("UPDATE apply_sessions SET status = ?, data_json = ? WHERE job_id = ?", (snap["status"], json.dumps(snap), jid))
        await db.execute("UPDATE jobs SET status = 'needs_attention' WHERE status = 'preparing'")     # nothing else resets it
        await db.commit()


LOG_KEEP_DAYS = 90


async def prune_logs() -> None:
    """Old telemetry and caches only (AI call log, search usage ledger, profile understandings no job or document uses,
    watch checks that found nothing) — never jobs, documents, profiles or outcomes."""
    from jobhunterx.tools.usage_ledger import init_ledger_db
    await init_ledger_db()
    cutoff = (datetime.now(timezone.utc) - timedelta(days=LOG_KEEP_DAYS)).strftime("%Y-%m-%d")
    async with _conn() as db:
        for sql in ("DELETE FROM agent_runs WHERE created_at < ?",
                    "DELETE FROM search_usage_ledger WHERE timestamp < ?",
                    "DELETE FROM snapshots WHERE created_at < ? "
                    "AND NOT EXISTS (SELECT 1 FROM jobs WHERE jobs.profile_hash = snapshots.profile_hash) "
                    "AND NOT EXISTS (SELECT 1 FROM documents WHERE documents.profile_hash = snapshots.profile_hash)",
                    "DELETE FROM search_runs WHERE created_at < ? AND json_extract(data_json, '$.mode') = 'watch' "
                    "AND id NOT IN (SELECT run_id FROM job_runs)"):
            await db.execute(sql, (cutoff,))
            await db.commit()               # one short write at a time


# ---------------------------------------------------------------------------
# Snapshots
# ---------------------------------------------------------------------------

async def get_snapshot(profile_hash: str) -> Optional[CandidateSnapshot]:
    async with _conn() as db:
        cur = await db.execute("SELECT data_json FROM snapshots WHERE profile_hash = ?", (profile_hash,))
        row = await cur.fetchone()
    if not row:
        return None
    from jobhunterx.intelligence.candidate import with_today
    try:
        return with_today(CandidateSnapshot.model_validate_json(row[0]))
    except ValueError:
        return None


async def put_snapshot(snap: CandidateSnapshot) -> None:
    async with _conn() as db:
        await db.execute("INSERT OR REPLACE INTO snapshots (profile_hash, data_json, created_at) VALUES (?, ?, ?)",
                         (snap.profile_hash, snap.model_dump_json(), _now()))
        await db.commit()


# ---------------------------------------------------------------------------
# Documents
# ---------------------------------------------------------------------------

async def save_document(doc: GeneratedDocument, pdf: Optional[bytes]) -> str:
    doc.id = doc.id or str(uuid.uuid4())
    doc.has_pdf = bool(pdf)
    async with _conn() as db:
        await db.execute(
            "INSERT OR REPLACE INTO documents (id, kind, job_id, title, focus, profile_hash, data_json, pdf, created_at, person_id) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (doc.id, doc.kind, doc.job_id, doc.title, doc.focus, doc.profile_hash, doc.model_dump_json(), pdf,
             doc.created_at.isoformat(), active_person()))
        if doc.kind == "resume" and doc.job_id and pdf:
            # keep the legacy column in sync: the browser agent uploads this file
            await db.execute("UPDATE jobs SET tailored_pdf = ? WHERE id = ?", (pdf, doc.job_id))
        await db.commit()
    return doc.id


async def get_document(doc_id: str) -> Optional[GeneratedDocument]:
    where, params = _scope("id = ?", (doc_id,))
    async with _conn() as db:
        cur = await db.execute(f"SELECT data_json FROM documents WHERE {where}", params)
        row = await cur.fetchone()
    return GeneratedDocument.model_validate_json(row[0]) if row else None


async def get_document_pdf(doc_id: str) -> Optional[bytes]:
    where, params = _scope("id = ?", (doc_id,))
    async with _conn() as db:
        cur = await db.execute(f"SELECT pdf FROM documents WHERE {where}", params)
        row = await cur.fetchone()
    return row[0] if row else None


async def update_document(doc: GeneratedDocument, pdf: bytes) -> bool:
    where, scope_params = _scope("id = ?", (doc.id,))
    async with _conn() as db:
        cur = await db.execute(
            f"UPDATE documents SET data_json = ?, pdf = ?, title = ?, focus = ?, profile_hash = ? WHERE {where}",
            (doc.model_dump_json(), pdf, doc.title, doc.focus, doc.profile_hash, *scope_params))
        if cur.rowcount == 0:
            return False
        if doc.kind == "resume" and doc.job_id:
            await db.execute(
                "UPDATE jobs SET tailored_pdf = ? WHERE id = ? AND " +
                ("person_id = ?" if active_person() else "person_id IS NULL"),
                (pdf, doc.job_id, active_person()) if active_person() else (pdf, doc.job_id))
        await db.commit()
    return True


async def list_documents(job_id: Optional[str] = None, kind: Optional[str] = None) -> list[GeneratedDocument]:
    where, params = [], []
    if job_id:
        where.append("job_id = ?")
        params.append(job_id)
    if kind:
        where.append("kind = ?")
        params.append(kind)
    w, p = _scope(" AND ".join(where), tuple(params))
    sql = f"SELECT data_json FROM documents WHERE {w} ORDER BY created_at DESC"
    async with _conn() as db:
        cur = await db.execute(sql, p)
        return [GeneratedDocument.model_validate_json(r[0]) for r in await cur.fetchall()]


async def latest_document_ids(job_ids: list[str]) -> dict[str, dict[str, str]]:
    if not job_ids:
        return {}
    out: dict[str, dict[str, str]] = {}
    async with _conn() as db:
        cur = await db.execute(
            f"SELECT job_id, kind, id FROM documents WHERE job_id IN ({','.join('?' for _ in job_ids)}) ORDER BY created_at ASC",
            job_ids)
        for jid, kind, did in await cur.fetchall():
            out.setdefault(jid, {})[kind] = did
    return out


async def delete_document(doc_id: str) -> bool:
    where, params = _scope("id = ?", (doc_id,))
    async with _conn() as db:
        cur = await db.execute(f"DELETE FROM documents WHERE {where}", params)
        await db.commit()
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Growth: proof-of-work plans, interview packs and practice attempts (services/coach.py, services/interview.py).
# Every row belongs to one person and every query is scoped to the open profile.
# ---------------------------------------------------------------------------

async def save_coach_plan(plan: dict) -> str:
    plan["id"] = plan.get("id") or str(uuid.uuid4())
    plan["updated_at"] = _now()
    plan.setdefault("created_at", plan["updated_at"])
    async with _conn() as db:
        where, params = _scope("id = ?", (plan["id"],))
        cur = await db.execute(f"UPDATE coach_plans SET status = ?, data_json = ?, updated_at = ? WHERE {where}",
                               (plan.get("status", "active"), json.dumps(plan, default=str), plan["updated_at"], *params))
        if cur.rowcount == 0:
            await db.execute("INSERT INTO coach_plans (id, person_id, status, data_json, created_at, updated_at) "
                             "VALUES (?, ?, ?, ?, ?, ?)",
                             (plan["id"], active_person(), plan.get("status", "active"), json.dumps(plan, default=str),
                              plan["created_at"], plan["updated_at"]))
        await db.commit()
    return plan["id"]


async def get_coach_plan(plan_id: str) -> Optional[dict]:
    where, params = _scope("id = ?", (plan_id,))
    async with _conn() as db:
        row = await (await db.execute(f"SELECT data_json FROM coach_plans WHERE {where}", params)).fetchone()
    return json.loads(row[0]) if row else None


async def list_coach_plans(limit: int = 20) -> list[dict]:
    where, params = _scope()
    async with _conn() as db:
        rows = await (await db.execute(f"SELECT data_json FROM coach_plans WHERE {where} ORDER BY created_at DESC LIMIT ?",
                                       (*params, limit))).fetchall()
    return [json.loads(r[0]) for r in rows]


async def job_row_scoped(job_id: str) -> Optional[dict]:
    """The job, only when it belongs to the open profile (a job id of another profile answers like a missing one)."""
    where, params = _scope("id = ?", (job_id,))
    async with _conn() as db:
        db.row_factory = aiosqlite.Row
        row = await (await db.execute(f"SELECT * FROM jobs WHERE {where}", params)).fetchone()
    return dict(row) if row else None


async def get_interview_pack(job_id: str, profile_hash: Optional[str] = None) -> Optional[dict]:
    """The pack for this job and profile version (or, without a version, the newest one)."""
    cond, extra = ("job_id = ? AND profile_hash = ?", (job_id, profile_hash)) if profile_hash else ("job_id = ?", (job_id,))
    where, params = _scope(cond, extra)
    async with _conn() as db:
        row = await (await db.execute(f"SELECT data_json FROM interview_packs WHERE {where} ORDER BY created_at DESC LIMIT 1",
                                      params)).fetchone()
    return json.loads(row[0]) if row else None


async def save_interview_pack(job_id: str, profile_hash: str, pack: dict) -> None:
    pid = active_person()
    key = f"{pid or ''}:{job_id}:{profile_hash}"
    async with _conn() as db:
        await db.execute("INSERT OR REPLACE INTO interview_packs (id, person_id, job_id, profile_hash, data_json, created_at) "
                         "VALUES (?, ?, ?, ?, ?, ?)", (key, pid, job_id, profile_hash, json.dumps(pack, default=str), _now()))
        await db.commit()


async def add_interview_attempt(job_id: str, attempt: dict) -> dict:
    attempt["id"] = str(uuid.uuid4())
    attempt["created_at"] = _now()
    async with _conn() as db:
        await db.execute("INSERT INTO interview_attempts (id, person_id, job_id, topic, score, data_json, created_at) "
                         "VALUES (?, ?, ?, ?, ?, ?, ?)",
                         (attempt["id"], active_person(), job_id, attempt.get("topic", ""), attempt.get("score"),
                          json.dumps(attempt, default=str), attempt["created_at"]))
        await db.commit()
    return attempt


async def list_interview_attempts(job_id: str, limit: int = 200) -> list[dict]:
    where, params = _scope("job_id = ?", (job_id,))
    async with _conn() as db:
        rows = await (await db.execute(f"SELECT data_json FROM interview_attempts WHERE {where} ORDER BY created_at DESC LIMIT ?",
                                       (*params, limit))).fetchall()
    return [json.loads(r[0]) for r in rows]


def as_json(obj: Any) -> Any:
    return json.loads(obj.model_dump_json()) if hasattr(obj, "model_dump_json") else obj
