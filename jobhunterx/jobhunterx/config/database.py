"""
JobHunterX — Database Layer (aiosqlite 0.22.x)

SQLite persistence for jobs, profiles, tailored resumes, outreach drafts,
agent runs, and applied-URL deduplication.  Uses FTS5 for full-text
search on job descriptions.
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import aiosqlite

from jobhunterx.config.logging import get_logger

log = get_logger("database")

# ---------------------------------------------------------------------------
# Schema
# ---------------------------------------------------------------------------

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS profiles (
    id          TEXT PRIMARY KEY,
    data_json   TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS jobs (
    id                  TEXT PRIMARY KEY,
    company             TEXT NOT NULL,
    role                TEXT,
    location            TEXT,
    career_page_url     TEXT,
    apply_url           TEXT,
    apply_url_hash      TEXT UNIQUE,
    jd_text             TEXT,
    source              TEXT,
    discovery_confidence REAL DEFAULT 0.0,
    freshness_json      TEXT,
    validation_json     TEXT,
    match_score         REAL,
    status              TEXT NOT NULL DEFAULT 'discovered',
    tailored_pdf        BLOB,
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS outreach_drafts (
    id              TEXT PRIMARY KEY,
    job_id          TEXT REFERENCES jobs(id),
    company         TEXT NOT NULL,
    contact_name    TEXT,
    contact_role    TEXT,
    email_guesses   TEXT,
    subject         TEXT,
    body            TEXT,
    mailto_uri      TEXT,
    confidence      REAL DEFAULT 0.0,
    status          TEXT NOT NULL DEFAULT 'drafted',
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS agent_runs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id      TEXT NOT NULL,
    agent_name  TEXT NOT NULL,
    job_id      TEXT,
    event_type  TEXT NOT NULL,
    message     TEXT,
    data_json   TEXT,
    tokens_in   INTEGER DEFAULT 0,
    tokens_out  INTEGER DEFAULT 0,
    model       TEXT,
    latency_ms  REAL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS applied_urls (
    url_hash    TEXT PRIMARY KEY,
    url         TEXT NOT NULL,
    applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS seen_job_urls (
    url_hash    TEXT PRIMARY KEY,
    url         TEXT,
    company     TEXT,
    role        TEXT,
    seen_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- FTS5 virtual table for full-text search on job descriptions
CREATE VIRTUAL TABLE IF NOT EXISTS jobs_fts USING fts5(
    company,
    role,
    jd_text,
    content='jobs',
    content_rowid='rowid'
);

-- Triggers to keep FTS index in sync
CREATE TRIGGER IF NOT EXISTS jobs_ai AFTER INSERT ON jobs BEGIN
    INSERT INTO jobs_fts(rowid, company, role, jd_text)
    VALUES (new.rowid, new.company, new.role, new.jd_text);
END;

CREATE TRIGGER IF NOT EXISTS jobs_ad AFTER DELETE ON jobs BEGIN
    INSERT INTO jobs_fts(jobs_fts, rowid, company, role, jd_text)
    VALUES ('delete', old.rowid, old.company, old.role, old.jd_text);
END;

-- Only when the indexed text changes: saving, scoring or tracking a job must not re-index its whole description.
DROP TRIGGER IF EXISTS jobs_au;
CREATE TRIGGER jobs_au AFTER UPDATE OF company, role, jd_text ON jobs BEGIN
    INSERT INTO jobs_fts(jobs_fts, rowid, company, role, jd_text)
    VALUES ('delete', old.rowid, old.company, old.role, old.jd_text);
    INSERT INTO jobs_fts(rowid, company, role, jd_text)
    VALUES (new.rowid, new.company, new.role, new.jd_text);
END;

CREATE TABLE IF NOT EXISTS intervention_sessions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id      TEXT NOT NULL,
    hitl_type   TEXT NOT NULL,
    url         TEXT,
    company     TEXT,
    role        TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS companies (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL UNIQUE,
    website         TEXT DEFAULT '',
    careers_url     TEXT DEFAULT '',
    hub             TEXT DEFAULT '',
    ats             TEXT DEFAULT '',
    ats_token       TEXT DEFAULT '',
    last_probed_at  TEXT DEFAULT '',
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
"""

# ---------------------------------------------------------------------------
# Connection management
# ---------------------------------------------------------------------------

_db_path: str | None = None


def set_db_path(path: str) -> None:
    """Set the database file path (called during startup)."""
    global _db_path
    _db_path = path
    Path(path).parent.mkdir(parents=True, exist_ok=True)


def get_db_path() -> str:
    """Get the current database path or fallback to settings."""
    global _db_path
    if _db_path:
        return _db_path
    from jobhunterx.config.settings import get_settings
    return get_settings().db_path


# ---------------------------------------------------------------------------
# Connection pool
# ---------------------------------------------------------------------------
# Every aiosqlite connection is its own thread: opening one costs ~10 ms, and a page could open a dozen. A few open
# connections are reused instead (per event loop: the server loop and the browser worker each get their own).
# A connection goes back only after a clean exit, with any unfinished transaction rolled back (exactly what closing
# it would have done) and the row format reset; after an error or cancellation it is closed instead.

POOL_SIZE = 4
_pool: dict[tuple[int, str], list[aiosqlite.Connection]] = {}


class _Pooled:
    __slots__ = ("conn", "key")

    async def __aenter__(self) -> aiosqlite.Connection:
        path = get_db_path()
        self.key = (id(asyncio.get_running_loop()), path)
        free = _pool.get(self.key)
        self.conn = free.pop() if free else await _open_daemon(path)
        return self.conn

    async def __aexit__(self, exc_type, exc, tb) -> bool:
        conn, self.conn = self.conn, None
        reuse = exc_type is None
        if reuse:
            try:
                if conn.in_transaction:
                    await conn.rollback()
                conn.row_factory = None
            except Exception:
                reuse = False
        free = _pool.setdefault(self.key, [])
        if reuse and len(free) < POOL_SIZE:
            free.append(conn)
        else:
            try:
                await conn.close()
            except Exception:
                pass
        return False


async def _open_daemon(path: str) -> aiosqlite.Connection:
    """A pooled connection lives on: its worker thread must never keep Python from exiting (scripts, tests, a loop
    that ends without close_pool). The thread is created when the connection object is made and started on await."""
    conn = aiosqlite.connect(path)
    conn._thread.daemon = True
    return await conn


def pooled() -> _Pooled:
    """`async with pooled() as db:` — like aiosqlite.connect(db_path), but the connection is reused."""
    return _Pooled()


async def close_pool() -> None:
    """Close every pooled connection (shutdown, reset, a database file being replaced)."""
    pools = list(_pool.values())
    _pool.clear()
    for conns in pools:
        while conns:
            try:
                await conns.pop().close()
            except Exception:
                pass


async def get_connection() -> aiosqlite.Connection:
    """Open a new connection to the database."""
    if _db_path is None:
        raise RuntimeError("Database path not set. Call set_db_path() first.")
    conn = await aiosqlite.connect(_db_path)
    conn.row_factory = aiosqlite.Row
    await conn.execute("PRAGMA journal_mode=WAL")
    await conn.execute("PRAGMA foreign_keys=ON")
    return conn


async def init_db() -> None:
    """Create tables and indexes if they don't already exist."""
    log.info("initialising_database", path=_db_path)
    conn = await get_connection()
    try:
        await conn.executescript(_SCHEMA_SQL)
        await conn.commit()
        # Lightweight migrations for databases created by older schemas.
        # SQLite has no "ADD COLUMN IF NOT EXISTS" — probe & ignore duplicate error.
        try:
            await conn.execute("ALTER TABLE companies ADD COLUMN last_probed_at TEXT DEFAULT ''")
            await conn.commit()
        except Exception:
            pass  # column already exists
        try:
            await conn.execute("ALTER TABLE jobs ADD COLUMN location TEXT DEFAULT ''")
            await conn.commit()
        except Exception:
            pass  # column already exists
        log.info("database_ready")
    finally:
        await conn.close()
    from jobhunterx import storage
    await storage.migrate()


# ---------------------------------------------------------------------------
# CRUD Helpers
# ---------------------------------------------------------------------------

def _now_iso() -> str:
    dt = datetime.now(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def _new_id() -> str:
    return str(uuid.uuid4())


async def insert_profile(data: dict) -> str:
    """Insert a candidate profile and return its id."""
    profile_id = _new_id()
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        from jobhunterx import storage
        await db.execute(
            "INSERT INTO profiles (id, data_json, created_at, person_id) VALUES (?, ?, ?, ?)",
            (profile_id, json.dumps(data), _now_iso(), storage.active_person()),
        )
        await db.commit()
    return profile_id


async def get_latest_profile() -> Optional[dict]:
    """Return the most recently stored profile or None."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        from jobhunterx import storage
        pid = storage.active_person()        # the signed-in user's open profile in prod mode
        if not pid:
            return None
        cursor = await db.execute(
            "SELECT data_json FROM profiles WHERE person_id = ? ORDER BY created_at DESC LIMIT 1", (pid,)
        )
        row = await cursor.fetchone()
        if row:
            try:
                return json.loads(row["data_json"])
            except ValueError:
                log.warning("profile_row_corrupt_skipped")
    return None


async def _update_existing_job(db, job_id: str, job_data: dict) -> None:
    """Refresh an existing job row with fresh discovered data."""
    await db.execute(
        """UPDATE jobs SET company = ?, role = ?, location = ?, jd_text = ?, 
           source = ?, updated_at = ? WHERE id = ?""",
        (
            job_data.get("company", ""),
            job_data.get("role"),
            job_data.get("location"),
            job_data.get("jd_text"),
            job_data.get("source"),
            _now_iso(),
            job_id,
        ),
    )


async def insert_job(job_data: dict) -> str:
    """Insert a discovered job. Returns job id.

    If a job with the same apply_url already exists, updates its data
    and returns the existing id (instead of creating a duplicate).
    """
    import hashlib

    job_id = job_data.get("id") or _new_id()
    apply_url = job_data.get("apply_url") or job_data.get("career_page_url", "")
    url_hash = hashlib.sha256(apply_url.encode()).hexdigest() if apply_url else None
    if not url_hash:
        log.warning("job_insert_without_url", job_id=job_id, company=job_data.get("company", ""))

    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        # Check for existing job with same URL
        if url_hash:
            cursor = await db.execute(
                "SELECT id FROM jobs WHERE apply_url_hash = ?", (url_hash,)
            )
            row = await cursor.fetchone()
            if row:
                existing_id = row["id"]
                # Update existing job with fresh data instead of returning stale data
                await _update_existing_job(db, existing_id, job_data)
                await db.commit()
                return existing_id

        try:
            await db.execute(
                """INSERT INTO jobs
                   (id, company, role, location, career_page_url, apply_url, apply_url_hash,
                    jd_text, source, discovery_confidence, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    job_id,
                    job_data.get("company", ""),
                    job_data.get("role"),
                    job_data.get("location", ""),
                    job_data.get("career_page_url"),
                    apply_url,
                    url_hash,
                    job_data.get("jd_text"),
                    job_data.get("source"),
                    job_data.get("discovery_confidence", 0.0),
                    job_data.get("status", "discovered"),
                    _now_iso(),
                    _now_iso(),
                ),
            )
            if url_hash:
                await db.execute(
                    "INSERT OR IGNORE INTO seen_job_urls (url_hash, url, company, role, seen_at) VALUES (?, ?, ?, ?, ?)",
                    (url_hash, apply_url, job_data.get("company", ""), job_data.get("role", ""), _now_iso()),
                )
            await db.commit()
        except sqlite3.IntegrityError:
            # Race: another task inserted the same URL between our SELECT and INSERT.
            if url_hash:
                cursor = await db.execute(
                    "SELECT id FROM jobs WHERE apply_url_hash = ?", (url_hash,)
                )
                row = await cursor.fetchone()
                if row:
                    await _update_existing_job(db, row["id"], job_data)
                    await db.commit()
                    return row["id"]
            raise
    return job_id


_JOB_UPDATEABLE_COLUMNS = frozenset({
    "company", "role", "location", "career_page_url", "apply_url", "apply_url_hash",
    "jd_text", "source", "discovery_confidence", "freshness_json",
    "validation_json", "match_score", "status", "tailored_pdf",
})


async def update_job(job_id: str, **fields: Any) -> None:
    """Update specific fields on a job row."""
    fields = {k: v for k, v in fields.items() if k in _JOB_UPDATEABLE_COLUMNS}
    if not fields:
        return
    set_clause = ", ".join(f"{k} = ?" for k in fields)
    values = list(fields.values()) + [_now_iso(), job_id]
    async with pooled() as db:
        await db.execute(
            f"UPDATE jobs SET {set_clause}, updated_at = ? WHERE id = ?", values
        )
        await db.commit()


async def get_jobs(status: Optional[str] = None, limit: int = 100) -> list[dict]:
    """Return jobs, optionally filtered by status."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        if status:
            cursor = await db.execute(
                "SELECT * FROM jobs WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                (status, limit),
            )
        else:
            cursor = await db.execute(
                "SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?", (limit,)
            )
        rows = await cursor.fetchall()
        return [dict(r) for r in rows]


async def get_jobs_excluding(statuses: list[str], limit: int = 100) -> list[dict]:
    """Return jobs whose status is NOT in the given list."""
    if not statuses:
        return await get_jobs(limit=limit)
    placeholders = ",".join("?" for _ in statuses)
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            f"SELECT * FROM jobs WHERE status NOT IN ({placeholders}) "
            "ORDER BY created_at DESC LIMIT ?",
            (*statuses, limit),
        )
        rows = await cursor.fetchall()
        return [dict(r) for r in rows]


async def get_job(job_id: str) -> Optional[dict]:
    """Return a single job by id."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,))
        row = await cursor.fetchone()
        return dict(row) if row else None


async def _reconcile_fts(conn) -> None:
    """Belt-and-braces FTS consistency check.

    `jobs_fts` is an FTS5 EXTERNAL-CONTENT table (content='jobs') — direct
    DELETE statements against it are illegal and corrupt the database, so
    cleanup must go through the AFTER DELETE trigger. For legacy databases
    created without triggers, reconcile by rebuilding the index from
    content, which drops any phantom FTS rows safely.
    """
    cur = await conn.execute(
        "SELECT (SELECT count(*) FROM jobs) AS n_jobs, (SELECT count(*) FROM jobs_fts) AS n_fts"
    )
    row = await cur.fetchone()
    if row["n_jobs"] != row["n_fts"]:
        await conn.execute("INSERT INTO jobs_fts(jobs_fts) VALUES('rebuild')")
        log.warning(
            "fts_reconciled",
            n_jobs=row["n_jobs"],
            n_fts=row["n_fts"],
        )


async def delete_job(job_id: str) -> bool:
    """Delete a single job by id, along with its associated outreach drafts & interventions.

    FTS index cleanup is handled by the AFTER DELETE trigger; for legacy
    databases without triggers, `_reconcile_fts` rebuilds the index so
    `jobs_fts` never retains ghost entries.
    """
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        await db.execute("DELETE FROM outreach_drafts WHERE job_id = ?", (job_id,))
        await db.execute("DELETE FROM intervention_sessions WHERE job_id = ?", (job_id,))
        cursor = await db.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
        await _reconcile_fts(db)
        await db.commit()
        return cursor.rowcount > 0


async def clear_jobs(status: Optional[str] = None) -> int:
    """Delete all jobs (or jobs with specified status) from database.

    FTS index cleanup is handled by the AFTER DELETE trigger; for legacy
    databases without triggers, `_reconcile_fts` rebuilds the index so
    `jobs_fts_data` never keeps stale rows.
    """
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        if status:
            await db.execute("DELETE FROM outreach_drafts WHERE job_id IN (SELECT id FROM jobs WHERE status = ?)", (status,))
            await db.execute("DELETE FROM intervention_sessions WHERE job_id IN (SELECT id FROM jobs WHERE status = ?)", (status,))
            cursor = await db.execute("DELETE FROM jobs WHERE status = ?", (status,))
        else:
            await db.execute("DELETE FROM outreach_drafts")
            await db.execute("DELETE FROM intervention_sessions")
            cursor = await db.execute("DELETE FROM jobs")
        await _reconcile_fts(db)
        await db.commit()
        return cursor.rowcount


async def mark_url_seen(url_hash: str, url: str = "", company: str = "", role: str = "") -> None:
    """Record a URL hash as seen so it isn't re-discovered after a job queue clear."""
    if not url_hash:
        return
    async with pooled() as db:
        await db.execute(
            "INSERT OR IGNORE INTO seen_job_urls (url_hash, url, company, role, seen_at) VALUES (?, ?, ?, ?, ?)",
            (url_hash, url, company, role, _now_iso()),
        )
        await db.commit()


async def get_seen_url_hashes() -> set[str]:
    """Get all seen URL hashes."""
    async with pooled() as db:
        cursor = await db.execute("SELECT url_hash FROM seen_job_urls")
        rows = await cursor.fetchall()
        return {r[0] for r in rows if r[0]}


async def is_url_seen(url_hash: str) -> bool:
    """Check if a URL hash has ever been seen/discovered."""
    if not url_hash:
        return False
    async with pooled() as db:
        cursor = await db.execute("SELECT 1 FROM seen_job_urls WHERE url_hash = ?", (url_hash,))
        row = await cursor.fetchone()
        return row is not None



async def insert_outreach(draft: dict) -> str:
    """Insert an outreach draft."""
    draft_id = draft.get("id") or _new_id()
    async with pooled() as db:
        await db.execute(
            """INSERT INTO outreach_drafts
               (id, job_id, company, contact_name, contact_role, email_guesses,
                subject, body, mailto_uri, confidence, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                draft_id,
                draft.get("job_id"),
                draft.get("company", ""),
                draft.get("contact_name"),
                draft.get("contact_role"),
                json.dumps(draft.get("email_guesses", [])),
                draft.get("subject"),
                draft.get("body"),
                draft.get("mailto_uri"),
                draft.get("confidence", 0.0),
                draft.get("status", "drafted"),
                _now_iso(),
            ),
        )
        await db.commit()
    return draft_id


async def get_outreach_drafts(limit: int = 100) -> list[dict]:
    """Return active outreach drafts for existing jobs."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            """SELECT o.* FROM outreach_drafts o
               JOIN jobs j ON o.job_id = j.id
               WHERE o.status != 'discarded'
               ORDER BY o.created_at DESC
               LIMIT ?""", (limit,)
        )
        rows = await cursor.fetchall()
        result = []
        for r in rows:
            d = dict(r)
            if d.get("email_guesses"):
                d["email_guesses"] = json.loads(d["email_guesses"])
            result.append(d)
        return result


async def log_agent_event(
    run_id: str,
    agent_name: str,
    event_type: str,
    message: str = "",
    job_id: str | None = None,
    data: dict | None = None,
    tokens_in: int = 0,
    tokens_out: int = 0,
    model: str | None = None,
    latency_ms: float | None = None,
) -> None:
    """Persist an agent run event for observability."""
    async with pooled() as db:
        await db.execute(
            """INSERT INTO agent_runs
               (run_id, agent_name, job_id, event_type, message, data_json,
                tokens_in, tokens_out, model, latency_ms, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                run_id,
                agent_name,
                job_id,
                event_type,
                message,
                json.dumps(data) if data else None,
                tokens_in,
                tokens_out,
                model,
                latency_ms,
                _now_iso(),
            ),
        )
        await db.commit()


async def get_token_usage_summary() -> dict:
    """Aggregate token usage by model across all runs."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            """SELECT model,
                      SUM(tokens_in) as total_in,
                      SUM(tokens_out) as total_out,
                      COUNT(*) as call_count
               FROM agent_runs
               WHERE model IS NOT NULL
               GROUP BY model"""
        )
        rows = await cursor.fetchall()
        by_model = {}
        grand_in = 0
        grand_out = 0
        grand_calls = 0
        for row in rows:
            t_in = row["total_in"] or 0
            t_out = row["total_out"] or 0
            calls = row["call_count"] or 0
            by_model[row["model"]] = {
                "tokens_in": t_in,
                "tokens_out": t_out,
                "total_tokens": t_in + t_out,
                "calls": calls,
            }
            grand_in += t_in
            grand_out += t_out
            grand_calls += calls

        return {
            "by_model": by_model,
            "total_in": grand_in,
            "total_out": grand_out,
            "grand_total": grand_in + grand_out,
            "total_calls": grand_calls,
            **by_model,
        }


def _empty_cache_dir(cache_dir: Path) -> None:
    """Empty the caches without deleting their files: this process has them open, and on Linux every later write to a
    deleted cache database fails until a restart."""
    import shutil
    for d in cache_dir.iterdir() if cache_dir.exists() else ():
        try:
            if (d / "cache.db").exists():
                from diskcache import Cache
                with Cache(str(d)) as cache:
                    cache.clear()
            elif d.is_dir():
                shutil.rmtree(d)
            else:
                d.unlink()
        except Exception as exc:
            log.warning("cache_clear_failed", path=str(d), error=str(exc)[:160])


async def clear_database() -> None:
    """Nuclear reset: destroy ALL tables, database files, cache, screenshots, and browser profiles.
    Rebuilds schema from scratch.
    """
    log.info("nuclear_reset_started")
    
    # 1. Stop active browsers
    try:
        from jobhunterx.agents.browser_agent import stop_all_active_browsers
        await stop_all_active_browsers()
    except Exception as exc:
        log.warning("failed_to_stop_browsers_during_clear", error=str(exc))

    # Let loop processes finish and run garbage collection to release file descriptors
    await asyncio.sleep(0.5)
    import gc
    gc.collect()

    import shutil
    import os
    from jobhunterx.config.settings import _BASE_DIR, get_settings
    
    settings = get_settings()
    
    # Directories to delete
    dirs_to_delete = [
        _BASE_DIR / "data" / "browser_profile",
        _BASE_DIR / "data" / "browser_profile_test",
        Path(settings.screenshots_dir),
    ]
    await asyncio.to_thread(_empty_cache_dir, Path(settings.cache_dir))
    
    for dir_path in dirs_to_delete:
        if dir_path.exists():
            for i in range(5):
                try:
                    shutil.rmtree(dir_path)
                    log.info("deleted_directory", path=str(dir_path))
                    break
                except Exception as exc:
                    if i == 4:
                         log.warning("failed_to_delete_dir", path=str(dir_path), error=str(exc))
                    await asyncio.sleep(0.5)

    await close_pool()                       # pooled connections hold the file open
    # 2. Delete database files with retries
    if _db_path:
        db_file = Path(_db_path)
        db_files = [
            db_file,
            Path(str(db_file) + "-wal"),
            Path(str(db_file) + "-shm")
        ]
        for f_path in db_files:
            if f_path.exists():
                for i in range(5):
                    try:
                        os.remove(f_path)
                        log.info("deleted_db_file", path=str(f_path))
                        break
                    except Exception as exc:
                        if i == 4:
                            log.warning("failed_to_delete_db_file", path=str(f_path), error=str(exc))
                        await asyncio.sleep(0.5)

    # 3. Re-initialize database schema
    await init_db()
    log.info("nuclear_reset_complete")


# ---------------------------------------------------------------------------
# Intervention Sessions
# ---------------------------------------------------------------------------

async def create_intervention_session(
    job_id: str,
    hitl_type: str,
    url: str,
    company: str = "",
    role: str = "",
) -> int:
    """Insert a new intervention session and return its id."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            """INSERT INTO intervention_sessions
               (job_id, hitl_type, url, company, role, status, created_at)
               VALUES (?, ?, ?, ?, ?, 'pending', ?)""",
            (job_id, hitl_type, url, company, role, _now_iso()),
        )
        await db.commit()
        return cursor.lastrowid


async def open_intervention(job_id: str, hitl_type: str, url: str, company: str = "", role: str = "") -> int:
    """Keep exactly one pending intervention per job: update the open one, or create it.

    An intervention stays pending until the application is really finished (submitted,
    marked done, or dismissed) — taking over, continuing or closing the browser keep it.
    """
    async with pooled() as db:
        cur = await db.execute("SELECT id FROM intervention_sessions WHERE job_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
                               (job_id,))
        row = await cur.fetchone()
        if row:
            await db.execute("UPDATE intervention_sessions SET hitl_type = ?, url = COALESCE(NULLIF(?, ''), url) WHERE id = ?",
                             (hitl_type, url, row[0]))
            await db.commit()
            return row[0]
    return await create_intervention_session(job_id=job_id, hitl_type=hitl_type, url=url, company=company, role=role)


async def resolve_job_interventions(job_id: str, status: str = "resolved") -> None:
    """Close every pending intervention of a job (the application is finished)."""
    async with pooled() as db:
        await db.execute("UPDATE intervention_sessions SET status = ?, resolved_at = ? WHERE job_id = ? AND status = 'pending'",
                         (status, _now_iso(), job_id))
        await db.commit()


async def get_pending_interventions() -> list[dict]:
    """Return all pending intervention sessions."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cursor = await db.execute(
            """SELECT id, job_id, hitl_type, url, company, role, status, created_at
               FROM intervention_sessions
               WHERE status = 'pending'
               ORDER BY created_at DESC"""
        )
        rows = await cursor.fetchall()
        return [dict(row) for row in rows]


async def resolve_intervention(session_id: int, status: str = "resolved") -> None:
    """Mark an intervention session as resolved."""
    async with pooled() as db:
        await db.execute(
            """UPDATE intervention_sessions
               SET status = ?, resolved_at = ?
               WHERE id = ?""",
            (status, _now_iso(), session_id),
        )
        await db.commit()


# ---------------------------------------------------------------------------
# Companies (board-first discovery)
# ---------------------------------------------------------------------------

async def insert_company(data: dict) -> str:
    """Insert a company; returns id. If name exists, refresh ATS fields.

    data keys: name, website, careers_url, hub, ats, ats_token.
    """
    cid = data.get("id") or _new_id()
    name = (data.get("name") or "").strip()
    if not name:
        raise ValueError("Company name required")
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute("SELECT id FROM companies WHERE name = ?", (name,))
        row = await cur.fetchone()
        if row:
            await db.execute(
                """UPDATE companies SET website = ?, careers_url = ?, hub = ?, ats = ?,
                   ats_token = ?, updated_at = ? WHERE id = ?""",
                (data.get("website", ""), data.get("careers_url", ""),
                 data.get("hub", ""), data.get("ats", ""),
                 data.get("ats_token", ""), _now_iso(), row["id"]),
            )
            await db.commit()
            return row["id"]
        await db.execute(
            """INSERT INTO companies (id, name, website, careers_url, hub, ats, ats_token, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (cid, name, data.get("website", ""), data.get("careers_url", ""),
             data.get("hub", ""), data.get("ats", ""), data.get("ats_token", ""),
             _now_iso(), _now_iso()),
        )
        await db.commit()
        return cid


async def get_companies() -> list[dict]:
    """All tracked companies."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(
            "SELECT id, name, website, careers_url, hub, ats, ats_token, created_at FROM companies ORDER BY name"
        )
        rows = await cur.fetchall()
        return [dict(r) for r in rows]


async def delete_company(company_id: str) -> bool:
    """Remove a tracked company by id."""
    async with pooled() as db:
        cur = await db.execute("DELETE FROM companies WHERE id = ?", (company_id,))
        await db.commit()
        return cur.rowcount > 0


async def update_company_ats(company_id: str, ats: str, ats_token: str, careers_url: str = "") -> None:
    """Persist detected ATS board info after a probe + stamp last_probed_at."""
    async with pooled() as db:
        await db.execute(
            """UPDATE companies SET ats = ?, ats_token = ?, careers_url = CASE
               WHEN ? != '' THEN ? ELSE careers_url END,
               last_probed_at = ?, updated_at = ? WHERE id = ?""",
            (ats, ats_token, careers_url, careers_url, _now_iso(), _now_iso(), company_id),
        )
        await db.commit()


async def get_companies_due_probe(stale_after_hours: float = 24.0) -> list[dict]:
    """Companies that haven't been probed in the window, or never probed."""
    from datetime import datetime, timedelta, timezone

    cutoff = (datetime.now(timezone.utc) - timedelta(hours=stale_after_hours)).isoformat()
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(
            """SELECT id, name, website, careers_url, hub, ats, ats_token,
                      last_probed_at, created_at
               FROM companies
               WHERE last_probed_at = '' OR last_probed_at IS NULL OR last_probed_at < ?
               ORDER BY last_probed_at ASC""",
            (cutoff,),
        )
        rows = await cur.fetchall()
        return [dict(r) for r in rows]


async def get_company_by_name(name: str) -> Optional[dict]:
    """Look up a company by exact name."""
    async with pooled() as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute("SELECT * FROM companies WHERE name = ?", (name,))
        row = await cur.fetchone()
        return dict(row) if row else None
