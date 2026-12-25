"""
Board registry — every employer job board JobHunterX has ever found, polled again on later runs.

The researched watchlist is a fixed list. Searches keep turning up more employers (an ATS link in a search result,
a LinkedIn post resolved to the company's own Greenhouse / Lever / Ashby board, Deep Search's company resolution).
Each of those boards is remembered here, and every run checks a rotating slice of them, so coverage grows with every
search instead of returning the same companies.

What a board gave is remembered per person: boards that had something within their reach are checked again first, and
boards that keep giving nothing (wrong country, field or level) rest for a while.
"""

from __future__ import annotations

import time
from typing import Optional

from jobhunterx.config.logging import get_logger
from jobhunterx.domain.job import AtsRef

log = get_logger("board_registry")

KEY = "boards"
EMPTY_REST_S = 7 * 86400          # a board that gave nothing useful 3 times in a row rests a week
EMPTY_STREAK = 3
REVISIT_S = 20 * 3600

_store = None


def _cache():
    global _store
    if _store is None:
        from jobhunterx.config import capacity
        from jobhunterx.config.settings import get_settings
        _store = capacity.disk_cache(get_settings().cache_full_path / "board_registry", 64)
    return _store


def _key(kind: str, token: str) -> str:
    return f"{kind}:{token.lower()}"


def _all() -> dict[str, dict]:
    return _cache().get(KEY) or {}


def remember(boards: list[tuple[AtsRef, str]], source: str) -> int:
    """Add (board, company name) pairs. Returns how many were new."""
    if not boards:
        return 0
    from jobhunterx.discovery import ats
    data, new = _all(), 0
    for ref, company in boards:
        if not ref or not ref.token or ref.kind not in ats.ADAPTERS:
            continue
        k = _key(ref.kind, ref.token)
        if k in data:
            if company and not data[k].get("name"):
                data[k]["name"] = company
            continue
        data[k] = {"kind": ref.kind, "token": ref.token, "name": company or "", "source": source, "added": time.time()}
        new += 1
    if new:
        _cache().set(KEY, data)
        log.info("boards_remembered", new=new, total=len(data), source=source)
    return new


def _mine(person: str) -> dict[str, dict]:
    """What each board gave this person: {board: polled, found, empty, rest_until}. A board of senior roles only is
    worthless to a fresher and useful to someone else, so this is never shared."""
    return _cache().get(f"seen:{person}") or {}


def pick(n: int, exclude: set[tuple[str, str]], person: str = "") -> list[tuple[AtsRef, str]]:
    """Up to n boards to poll this run. Up to half: boards that gave this person an eligible job before, not checked in the
    last day. Then boards never polled, then the least recently polled; resting boards are skipped."""
    now, mine = time.time(), _mine(person)
    rows = []
    for k, r in _all().items():
        m = mine.get(k, {})
        if m.get("rest_until", 0) <= now and (r["kind"], r["token"].lower()) not in exclude:
            rows.append((m.get("polled", 0.0), m.get("found", 0), r))
    rows.sort(key=lambda x: x[0])
    proven = [x for x in rows if x[1] and now - x[0] > REVISIT_S][: n // 2]
    rows = proven + [x for x in rows if x not in proven]
    return [(AtsRef(kind=r["kind"], token=r["token"]), r.get("name") or "") for _, _, r in rows[:n]]


def resting(ref: AtsRef, person: str = "") -> bool:
    return _mine(person).get(_key(ref.kind, ref.token), {}).get("rest_until", 0) > time.time()


def polled(results: dict[tuple[str, str], int], person: str = "") -> None:
    """Record a poll: board → number of fresh jobs within this person's reach it gave."""
    if not results:
        return
    mine, now = _mine(person), time.time()
    for (kind, token), n in results.items():
        r = mine.setdefault(_key(kind, token), {"empty": 0, "rest_until": 0.0})
        r.update(polled=now, found=n, empty=0 if n else r["empty"] + 1)
        if r["empty"] >= EMPTY_STREAK:
            r["rest_until"], r["empty"] = now + EMPTY_REST_S, 0
    _cache().set(f"seen:{person}", mine, expire=90 * 86400)


JUDGED_KEEP = 5000


def judged(person: str, profile_hash: str) -> dict[str, float]:
    """Openings background checks already looked at for this person: link -> 0..3 (0-1 = done with, 2-3 = still to be
    read). Kept per profile version: an edited profile judges them afresh."""
    return _cache().get(f"judged:{person}:{profile_hash}") or {}


def judge(person: str, profile_hash: str, scores: dict[str, float]) -> None:
    if scores:
        data = {**judged(person, profile_hash), **scores}
        _cache().set(f"judged:{person}:{profile_hash}", dict(list(data.items())[-JUDGED_KEEP:]), expire=60 * 86400)


def size() -> int:
    return len(_all())


def name_of(ref: AtsRef) -> Optional[str]:
    r = _all().get(_key(ref.kind, ref.token))
    return (r or {}).get("name") or None
