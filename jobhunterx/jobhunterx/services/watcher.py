"""
Watchlist watcher — checks researched companies' own job boards every few hours.

The first applicants to a post are the ones who get read. While the app is
open, this runs a light "watch" search (no web search, only the watchlist
companies in the candidate's cities and, early in a career, the new entry-level
openings of the employer-board index there), keeps only postings never seen
before, scores them, and tells the UI how many new roles fit.
"""

from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone
from typing import Awaitable, Callable, Optional

from jobhunterx import auth, storage
from jobhunterx.config import app_state, auth_ctx
from jobhunterx.config.logging import get_logger
from jobhunterx.config.settings import get_settings
from jobhunterx.discovery import watchlist
from jobhunterx.discovery.search import early_career
from jobhunterx.services import profile as profile_svc
from jobhunterx.services.search import manager as search_manager

log = get_logger("watcher")

Emit = Callable[[dict], Awaitable[None]]

STARTUP_DELAY_S = 90         # let the app finish booting before the first check
TICK_S = 300                 # how often we look at the clock


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Watcher:
    def __init__(self):
        self._task: Optional[asyncio.Task] = None
        # one check at a time per profile (person); people never wait for each other's checks
        self._locks: dict[str, asyncio.Lock] = {}
        self._checking: set[str] = set()
        self._pruned_at: Optional[float] = None

    @staticmethod
    def _key() -> str:
        return storage.active_person() or ""

    @property
    def checking(self) -> bool:
        return self._key() in self._checking

    def start(self, emit: Emit) -> None:
        if not self._task or self._task.done():
            self._task = asyncio.create_task(self._loop(emit))

    def last_check(self) -> Optional[dict]:
        return (app_state.get("watch.last") or {}).get(storage.active_person() or "")

    async def _record(self, result: dict) -> None:
        last = app_state.get("watch.last") or {}
        last[storage.active_person() or ""] = result
        await app_state.set("watch.last", last)

    def status(self) -> dict:
        hours = get_settings().watch_interval_hours
        return {"interval_hours": hours, "enabled": hours > 0, "checking": self.checking, "last": self.last_check()}

    def _due(self) -> bool:
        hours = get_settings().watch_interval_hours
        if hours <= 0:
            return False
        last = self.last_check()
        if not last or not last.get("at"):
            return True
        try:
            at = datetime.fromisoformat(last["at"])
        except ValueError:
            return True
        return (_now() - at).total_seconds() >= hours * 3600

    async def _loop(self, emit: Emit) -> None:
        await asyncio.sleep(STARTUP_DELAY_S)
        while True:
            token = None
            try:
                if self._pruned_at is None or time.monotonic() - self._pruned_at > 86400:
                    self._pruned_at = time.monotonic()
                    await storage.prune_logs()
                if (user := auth_ctx.current()) is not None:       # prod: the profile the admin has open now, not at startup
                    auth_ctx.set_current(await auth.admin_user() or user)
                # one profile for the whole check, even if the person opens another one meanwhile
                token = storage.pin_person(storage.active_person())
                if self._due():
                    await self.check_now(emit)
            except asyncio.CancelledError:
                raise
            except Exception as exc:              # the watcher must never die
                log.warning("watch_tick_failed", error=str(exc)[:200])
            finally:
                if token is not None:
                    storage._pinned.reset(token)
            await asyncio.sleep(TICK_S)

    async def check_now(self, emit: Emit) -> dict:
        """Run one watchlist check. Skips (never interrupts) a search the user started. Every outcome is announced
        with watch.done, so the page's "Checking…" never waits for an event that is not coming."""
        try:
            return await self._check(emit)
        except Exception as exc:
            log.warning("watch_check_failed", error=str(exc)[:200])
            await emit({"type": "watch.done", "data": {"status": "failed", "status_info": self.status()}})
            return {"status": "failed"}

    async def _check(self, emit: Emit) -> dict:
        key = self._key()
        lock = self._locks.setdefault(key, asyncio.Lock())

        async def skipped(status: str) -> dict:
            await emit({"type": "watch.done", "data": {"status": status, "status_info": self.status()}})
            return {"status": status}

        if lock.locked():
            return await skipped("already_checking")
        cur = search_manager.current
        if cur and cur.get("status") in ("queued", "running"):
            return await skipped("busy")
        async with lock:
            profile = await profile_svc.get_profile()
            if profile is None or profile.is_empty():
                return await skipped("no_profile")
            snap = await profile_svc.get_snapshot(profile)
            companies = watchlist.for_candidate(snap)
            from jobhunterx.services import monitors
            has_index = get_settings().enable_ats_index and early_career(snap)
            if not has_index and not watchlist.board_refs(companies) and not await monitors.ready():
                result = {"status": "no_watchlist", "at": _now().isoformat(), "cities": watchlist.cities_for(snap)}
                await self._record(result)
                await emit({"type": "watch.done", "data": {**result, "status_info": self.status()}})
                return result
            self._checking.add(key)
            await emit({"type": "watch.status", "data": self.status()})
            try:
                run = await search_manager.start(profile, {"mode": "watch"}, emit)
                await search_manager.wait()
                done = search_manager.current or run
                counts = done.get("counts", {})
                result = {"status": done.get("status", "completed"), "at": _now().isoformat(), "run_id": done.get("id"),
                          "new_fits": counts.get("recommended", 0), "new_jobs": counts.get("scored", 0),
                          "companies": len(companies), "drop": done.get("drop")}
            finally:
                self._checking.discard(key)
            await self._record(result)
            await emit({"type": "watch.done", "data": {**result, "status_info": self.status()}})
            log.info("watch_check_done", **{k: v for k, v in result.items() if k not in ("at", "drop")})
            return result


watcher = Watcher()
