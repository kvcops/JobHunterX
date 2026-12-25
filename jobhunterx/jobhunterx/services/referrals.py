"""
Referral CRM — the people who can put your resume in front of a human, and the asks you made.

Someone who knows your work is the best first message (docs/research/freshers-getting-shortlisted.md); how much a referral
raises the odds in India has not been measured. This keeps it simple and local:

  * contacts — name, company, how you know them (alumni / colleague / friend / recruiter / other), LinkedIn link,
    notes. Added by hand or imported from the "Connections.csv" file LinkedIn lets you download yourself
    (Settings → Data privacy → Get a copy of your data; newer files reportedly leave out company, role and email, so
    know_someone() fills in the company of an imported contact when you name them for a job). Nothing is scraped and no account is connected.
  * asks — one per (contact, job): to_ask → asked → agreed → referred, or declined / no_reply, with at most two
    follow-ups.
  * warm paths — for a job, the contacts who work at that company (names normalised; the watchlist's aliases count).

Everything is stored per profile, like jobs.
"""

from __future__ import annotations

import csv
import io
import re
import uuid
from datetime import datetime, timezone
from typing import Optional

import aiosqlite

from jobhunterx import storage
from jobhunterx.discovery import watchlist
from jobhunterx.domain.job import JobPosting

RELATIONS = ["alumni", "colleague", "friend", "recruiter", "other"]
ASK_STATUSES = ["to_ask", "asked", "agreed", "referred", "declined", "no_reply"]
OPEN_ASKS = ("to_ask", "asked", "agreed")
MAX_FOLLOW_UPS = 2
ASK_FOLLOW_UP_DAYS = 5
MAX_IMPORT_ROWS = 30000
_CONTACT_FIELDS = ("name", "company", "relation", "linkedin_url", "email", "position", "notes")

_SUFFIX = re.compile(r"(?i)\b(private|pvt|limited|ltd|inc|llc|llp|plc|gmbh|corp(?:oration)?|co|company|technologies|"
                     r"technology|tech|labs?|software|solutions|systems|india|global|services|group|the)\b\.?")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def company_key(name: str) -> str:
    """'Razorpay Software Pvt. Ltd.' → 'razorpay'. Falls back to the plain key if the suffixes were the whole name."""
    k = re.sub(r"[^a-z0-9]", "", _SUFFIX.sub(" ", name or "").lower())
    return k or storage.company_key(name)


def _pid() -> Optional[str]:
    return storage.active_person()


def _scope(where: str = "", params: tuple = ()) -> tuple[str, tuple]:
    return storage._scope(where, params)


def _clean_url(u: str) -> str:
    u = (u or "").strip()[:300]
    return u if u.startswith(("https://", "http://")) else ""


def _contact_in(data: dict) -> dict:
    out = {k: str(data.get(k) or "").strip() for k in _CONTACT_FIELDS if k in data}
    if "name" in out:
        out["name"] = out["name"][:120]
    if "company" in out:
        out["company"] = out["company"][:120]
        out["company_key"] = company_key(out["company"])
    if "relation" in out and out["relation"] not in RELATIONS:
        out["relation"] = "other"
    if "linkedin_url" in out:
        out["linkedin_url"] = _clean_url(out["linkedin_url"])
    for k, n in (("email", 200), ("position", 160), ("notes", 2000)):
        if k in out:
            out[k] = out[k][:n]
    return out


# ---------------------------------------------------------------------------
# Contacts
# ---------------------------------------------------------------------------

async def list_contacts(q: str = "", company: str = "", limit: int = 500, offset: int = 0) -> tuple[list[dict], int]:
    conds, params = [], []
    if q:
        conds.append("(name LIKE ? OR company LIKE ? OR position LIKE ? OR notes LIKE ?)")
        params += [f"%{q}%"] * 4
    if company:
        conds.append("company_key = ?")
        params.append(company_key(company))
    where, p = _scope(" AND ".join(conds), tuple(params))
    async with storage._conn() as db:
        db.row_factory = aiosqlite.Row
        total = (await (await db.execute(f"SELECT COUNT(*) FROM referral_contacts WHERE {where}", p)).fetchone())[0]
        rows = await (await db.execute(f"SELECT * FROM referral_contacts WHERE {where} ORDER BY company_key, name, id "
                                       "LIMIT ? OFFSET ?", (*p, limit, offset))).fetchall()
    return [dict(r) for r in rows], total


async def get_contact(cid: str) -> Optional[dict]:
    where, p = _scope("id = ?", (cid,))
    async with storage._conn() as db:
        db.row_factory = aiosqlite.Row
        row = await (await db.execute(f"SELECT * FROM referral_contacts WHERE {where}", p)).fetchone()
    return dict(row) if row else None


async def create_contact(data: dict, source: str = "manual", connected_on: str = "") -> dict:
    c = _contact_in(data)
    if not c.get("name"):
        raise ValueError("A contact needs a name.")
    c.setdefault("company", "")
    c.setdefault("company_key", company_key(c["company"]))
    c.setdefault("relation", "other")
    row = {"id": str(uuid.uuid4()), "person_id": _pid(), **{k: c.get(k, "") for k in (*_CONTACT_FIELDS, "company_key")},
           "source": source, "connected_on": connected_on[:40], "created_at": _now(), "updated_at": _now()}
    async with storage._conn() as db:
        await db.execute(f"INSERT INTO referral_contacts ({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})",
                         tuple(row.values()))
        await db.commit()
    return row


async def update_contact(cid: str, data: dict) -> Optional[dict]:
    c = _contact_in(data)
    if "name" in c and not c["name"]:
        raise ValueError("A contact needs a name.")
    if c:
        sets = ", ".join(f"{k} = ?" for k in c)
        where, p = _scope("id = ?", (cid,))
        async with storage._conn() as db:
            cur = await db.execute(f"UPDATE referral_contacts SET {sets}, updated_at = ? WHERE {where}",
                                   (*c.values(), _now(), *p))
            await db.commit()
            if cur.rowcount == 0:
                return None
    return await get_contact(cid)


async def delete_contact(cid: str) -> bool:
    where, p = _scope("id = ?", (cid,))
    async with storage._conn() as db:
        cur = await db.execute(f"DELETE FROM referral_contacts WHERE {where}", p)
        if cur.rowcount:
            w2, p2 = _scope("contact_id = ?", (cid,))
            await db.execute(f"DELETE FROM referral_asks WHERE {w2}", p2)
        await db.commit()
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# LinkedIn "Connections.csv" import
# ---------------------------------------------------------------------------

def parse_linkedin_csv(raw: bytes | str) -> list[dict]:
    """Rows of LinkedIn's Connections.csv export. The file starts with a few "Notes:" lines before the header row
    (First Name, Last Name, URL, Email Address, Company, Position, Connected On); they are skipped."""
    text = raw.decode("utf-8-sig", errors="replace") if isinstance(raw, (bytes, bytearray)) else raw.lstrip("﻿")
    lines = text.splitlines()
    start = next((i for i, ln in enumerate(lines[:50]) if re.match(r'^\s*"?first name"?\s*,', ln, re.I)), None)
    if start is None:
        raise ValueError("This doesn't look like LinkedIn's Connections.csv — no 'First Name, Last Name, …' header row.")
    reader = csv.DictReader(io.StringIO("\n".join(lines[start:])))
    out = []
    for i, r in enumerate(reader):
        if i >= MAX_IMPORT_ROWS:
            break
        r = {(k or "").strip().lower(): (v or "").strip() for k, v in r.items() if k}
        name = " ".join(x for x in (r.get("first name", ""), r.get("last name", "")) if x).strip()
        if not name:
            continue
        out.append({"name": name, "linkedin_url": r.get("url", ""), "email": r.get("email address", ""),
                    "company": r.get("company", ""), "position": r.get("position", ""),
                    "connected_on": r.get("connected on", "")})
    return out


async def import_linkedin(raw: bytes) -> dict:
    rows = parse_linkedin_csv(raw)
    existing, _ = await list_contacts(limit=MAX_IMPORT_ROWS * 2)
    by_url = {c["linkedin_url"]: c for c in existing if c["linkedin_url"]}
    by_name = {(c["name"].lower(), c["company_key"]): c for c in existing}
    added = updated = skipped = 0
    for r in rows:
        r_url = _clean_url(r["linkedin_url"])
        hit = by_url.get(r_url) if r_url else None
        hit = hit or by_name.get((r["name"].lower(), company_key(r["company"])))
        if hit:
            changes = {k: r[k] for k in ("company", "position", "email") if r[k] and r[k] != hit.get(k)}
            if r_url and not hit.get("linkedin_url"):
                changes["linkedin_url"] = r_url
            if changes:
                await update_contact(hit["id"], changes)
                updated += 1
            else:
                skipped += 1
            continue
        c = await create_contact({**r, "relation": "other"}, source="linkedin_csv", connected_on=r["connected_on"])
        if r_url:
            by_url[r_url] = c
        by_name[(c["name"].lower(), c["company_key"])] = c
        added += 1
    return {"rows": len(rows), "added": added, "updated": updated, "skipped": skipped}


# ---------------------------------------------------------------------------
# Asks
# ---------------------------------------------------------------------------

def _ask_out(r: dict) -> dict:
    out = dict(r)
    out["can_follow_up"] = False
    if r["status"] == "asked" and r.get("follow_ups", 0) < MAX_FOLLOW_UPS:
        last = r.get("last_follow_up_at") or r.get("asked_at")
        try:
            dt = datetime.fromisoformat(last) if last else None
            out["can_follow_up"] = bool(dt and (datetime.now(timezone.utc) - dt).days >= ASK_FOLLOW_UP_DAYS)
        except ValueError:
            pass
    return out


async def list_asks(status: str = "", job_id: str = "") -> list[dict]:
    conds, params = [], []
    if status:
        conds.append("a.status = ?")
        params.append(status)
    if job_id:
        conds.append("a.job_id = ?")
        params.append(job_id)
    pid = _pid()
    conds.insert(0, "a.person_id = ?" if pid else "a.person_id IS NULL")
    p = ((pid,) if pid else ()) + tuple(params)
    async with storage._conn() as db:
        db.row_factory = aiosqlite.Row
        rows = await (await db.execute(
            "SELECT a.*, c.name AS contact_name, c.company AS contact_company, c.relation AS contact_relation, "
            "c.linkedin_url AS contact_linkedin, j.role AS job_title, j.company AS job_company "
            "FROM referral_asks a JOIN referral_contacts c ON c.id = a.contact_id JOIN jobs j ON j.id = a.job_id "
            f"WHERE {' AND '.join(conds)} ORDER BY a.updated_at DESC, a.id", p)).fetchall()
    return [_ask_out(dict(r)) for r in rows]


async def get_ask(aid: str) -> Optional[dict]:
    where, p = _scope("id = ?", (aid,))
    async with storage._conn() as db:
        db.row_factory = aiosqlite.Row
        row = await (await db.execute(f"SELECT * FROM referral_asks WHERE {where}", p)).fetchone()
    return _ask_out(dict(row)) if row else None


async def create_ask(contact_id: str, job_id: str, status: str = "to_ask", notes: str = "") -> dict:
    if status not in ASK_STATUSES:
        raise ValueError(f"status must be one of {ASK_STATUSES}")
    if not await get_contact(contact_id):
        raise LookupError("Contact not found")
    where, p = _scope("contact_id = ? AND job_id = ?", (contact_id, job_id))
    async with storage._conn() as db:
        row = await (await db.execute(f"SELECT id FROM referral_asks WHERE {where}", p)).fetchone()
    if row:
        return await get_ask(row[0])            # one ask per (contact, job): asking twice returns the same one
    now = _now()
    vals = {"id": str(uuid.uuid4()), "person_id": _pid(), "contact_id": contact_id, "job_id": job_id, "status": status,
            "asked_at": now if status != "to_ask" else None, "follow_ups": 0, "last_follow_up_at": None,
            "notes": (notes or "")[:2000], "created_at": now, "updated_at": now}
    async with storage._conn() as db:
        await db.execute(f"INSERT INTO referral_asks ({', '.join(vals)}) VALUES ({', '.join('?' for _ in vals)})",
                         tuple(vals.values()))
        await db.commit()
    return await get_ask(vals["id"])


async def update_ask(aid: str, status: Optional[str] = None, notes: Optional[str] = None,
                     follow_up: bool = False) -> Optional[dict]:
    ask = await get_ask(aid)
    if not ask:
        return None
    sets: dict = {}
    if status is not None:
        if status not in ASK_STATUSES:
            raise ValueError(f"status must be one of {ASK_STATUSES}")
        sets["status"] = status
        if status != "to_ask" and not ask.get("asked_at"):
            sets["asked_at"] = _now()
    if notes is not None:
        sets["notes"] = notes[:2000]
    if follow_up:
        if (status or ask["status"]) != "asked":
            raise ValueError("Follow up only on an ask that is waiting for an answer.")
        if ask["follow_ups"] >= MAX_FOLLOW_UPS:
            raise ValueError(f"You already followed up {MAX_FOLLOW_UPS} times — leave it there.")
        sets["follow_ups"] = ask["follow_ups"] + 1
        sets["last_follow_up_at"] = _now()
    if sets:
        where, p = _scope("id = ?", (aid,))
        async with storage._conn() as db:
            await db.execute(f"UPDATE referral_asks SET {', '.join(f'{k} = ?' for k in sets)}, updated_at = ? WHERE {where}",
                             (*sets.values(), _now(), *p))
            await db.commit()
    return await get_ask(aid)


async def delete_ask(aid: str) -> bool:
    where, p = _scope("id = ?", (aid,))
    async with storage._conn() as db:
        cur = await db.execute(f"DELETE FROM referral_asks WHERE {where}", p)
        await db.commit()
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Warm paths
# ---------------------------------------------------------------------------

def company_keys(job: JobPosting) -> set[str]:
    """Every normalised name the job's employer goes by (its own name + the watchlist's aliases)."""
    names = [job.company]
    wc = watchlist.find(job)
    if wc:
        names += [wc.name, *wc.aliases]
    return {k for k in (company_key(n) for n in names if n) if len(k) >= 2 and k != "unknown"}


def _by_company(contacts: list[dict]) -> dict[str, list[dict]]:
    """Contacts by the first letters of their company key: names _same_company() accepts always share them, so a large
    import is never compared contact by contact with every job."""
    out: dict[str, list[dict]] = {}
    for c in contacts:
        out.setdefault(c["company_key"][:5], []).append(c)
    return out


def _same_company(key: str, keys: set[str]) -> bool:
    if not key:
        return False
    for k in keys:
        if key == k or (min(len(key), len(k)) >= 5 and (key.startswith(k) or k.startswith(key))):
            return True
    return False


_RELATION_RANK = {"colleague": 0, "alumni": 1, "friend": 2, "recruiter": 3, "other": 4}


async def contacts_at(jobs: list[JobPosting]) -> dict[str, list[dict]]:
    """job id → your contacts at that job's company, the closest first."""
    where, p = _scope("company_key != ''")
    async with storage._conn() as db:
        db.row_factory = aiosqlite.Row
        rows = [dict(r) for r in await (await db.execute(f"SELECT * FROM referral_contacts WHERE {where}", p)).fetchall()]
    index = _by_company(rows)
    out = {}
    for job in jobs:
        keys = company_keys(job)
        hits = {c["id"]: c for k in keys for c in index.get(k[:5], []) if _same_company(c["company_key"], keys)}
        out[job.id] = sorted(hits.values(), key=lambda r: (_RELATION_RANK.get(r["relation"], 9), r["name"].lower(), r["id"]))
    return out


async def warm_paths(job: JobPosting) -> list[dict]:
    hits = (await contacts_at([job]))[job.id]
    asks = {a["contact_id"]: a for a in await list_asks(job_id=job.id)} if job.id else {}
    for h in hits:
        h["ask"] = asks.get(h["id"])
    return hits


def needs_you(ask: dict) -> bool:
    """The person has to do something: send it, or give a polite nudge that is due."""
    return ask["status"] == "to_ask" or ask["can_follow_up"]


async def know_someone(job: JobPosting, data: dict) -> dict:
    """"I know someone here": the contact at this job's company and an ask for the job, in one step. A contact already
    saved under that name at this company, or with no company (LinkedIn's newer exports), is used instead of a second one."""
    name = " ".join((data.get("name") or "").split())
    keys = company_keys(job)
    if not keys:
        raise ValueError("This posting does not name its company.")
    named = [c for c in (await list_contacts(q=name))[0] if c["name"].lower() == name.lower()] if name else []
    hit = (next((c for c in named if _same_company(c["company_key"], keys)), None)
           or next((c for c in named if not c["company_key"]), None))
    if hit:
        changes = {k: v for k, v in data.items() if v and k != "name"}
        contact = await update_contact(hit["id"], changes if hit["company_key"] else {**changes, "company": job.company})
    else:
        contact = await create_contact({**data, "name": name, "company": job.company})
    return {"contact": contact, "ask": await create_ask(contact["id"], job.id)}
