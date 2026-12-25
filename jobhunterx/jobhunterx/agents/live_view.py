"""
Live view of the auto-apply browser inside the app (no separate Chrome window).

* Frames come from Chrome's own screencast (CDP Page.startScreencast), started on
  the browser worker's event loop — the same loop that owns the browser — so the
  agent and the stream never fight over the CDP connection.
* Frames, session updates and step events are handed to the server's event loop
  thread-safely and pushed to WebSocket clients.
* Mouse / keyboard input from the panel is sent back to the browser on the
  worker loop (only while the user has control).
"""

from __future__ import annotations

import asyncio
import json
from typing import Any, Optional

from jobhunterx.config.logging import get_logger

log = get_logger("live_view")

_main_loop: Optional[asyncio.AbstractEventLoop] = None
_clients: set[Any] = set()
# Each user's auto-apply browser has its own picture (prod mode: several cloud browsers can run at once).
# Key "" = the local single-user app. Late joiners get their owner's last frame.
_latest: dict[str, str] = {}
_frame_meta: dict[str, dict[str, float]] = {}    # owner -> deviceWidth / deviceHeight of their last frame
# The Company Scout's browser streams on its own channel, so it never mixes with the auto-apply view.
_scout_clients: set[Any] = set()
_scout_latest: Optional[str] = None
_scout_owner: Optional[str] = None
_viewer: dict[Any, dict] = {}                    # websocket -> who opened it (prod mode)
_panel: dict[str, tuple[int, int]] = {}          # owner -> size of their live-view area in the app (CSS px)
_queued: set[tuple[str, str]] = set()            # (channel, owner) pictures waiting to be sent
_send_locks: dict[tuple[str, str], asyncio.Lock] = {}
SEND_TIMEOUT = 5.0                               # a viewer that takes longer for one picture is dropped (it reconnects)

VIEWPORT_WIDTH = 1280                        # desktop layout for every site; the height follows the panel's shape


def _me() -> str:
    from jobhunterx.config import auth_ctx
    user = auth_ctx.current()
    return user.id if user else ""


def set_panel(w: Any, h: Any) -> bool:
    """Remember this user's live-view area size. True when the shape changed enough to resize the browser."""
    try:
        w, h = int(w), int(h)
    except (TypeError, ValueError):
        return False
    if w < 200 or h < 200:
        return False
    old = _panel.get(_me(), (0, 0))
    _panel[_me()] = (w, h)
    if not old[0]:
        return True
    return abs(old[1] / old[0] - h / w) > 0.04


def viewport_size() -> tuple[int, int]:
    """Browser viewport with the same shape as the panel, so the picture fills it edge to edge.

    The width stays a desktop width (sites switch to mobile layouts below ~1024px) but is kept
    close to the panel's width, so text in the live view is shown as large as possible.
    """
    w, h = _panel.get(_me(), (0, 0))
    if not w:
        return VIEWPORT_WIDTH, 900
    width = max(1024, min(VIEWPORT_WIDTH, round(w * 1.25)))
    return width, max(600, min(1800, round(width * h / w)))


async def apply_viewport(browser_session: Any) -> None:
    """Resize the open browser to the panel's shape (runs on the worker loop)."""
    width, height = viewport_size()
    profile = getattr(browser_session, "browser_profile", None)
    try:
        if profile is not None and getattr(profile, "viewport", None) is not None:
            profile.viewport.width, profile.viewport.height = width, height     # new tabs get it too
    except Exception:
        pass
    cdp = await browser_session.get_or_create_cdp_session(focus=False)
    await cdp.cdp_client.send.Emulation.setDeviceMetricsOverride(
        params={"width": width, "height": height, "deviceScaleFactor": 1, "mobile": False}, session_id=cdp.session_id)


def bind_main_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _main_loop
    _main_loop = loop


_tasks: set[asyncio.Task] = set()               # the loop itself only holds weak references to running tasks


def _keep(task: asyncio.Task) -> None:
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


def _on_main(coro) -> bool:
    """Run a coroutine on the server loop from any thread. False when there is no server loop (it was dropped)."""
    if _main_loop is None or _main_loop.is_closed():
        coro.close()
        return False
    _main_loop.call_soon_threadsafe(lambda: _keep(_main_loop.create_task(coro)))     # keeps this caller's login context
    return True


def broadcast_event(event: dict) -> None:
    """Send an app event (search/apply/etc.) to the main /ws clients from any thread."""
    from jobhunterx.api.ws import manager as ws_manager
    _on_main(ws_manager.broadcast(event))


# ---------------------------------------------------------------------------- who may watch

def _key(owner: Optional[str]) -> str:
    return owner or ""


def set_owner(channel: str, user_id: Optional[str]) -> None:
    """The Company Scout's browser now belongs to this login user (None without login: everyone may watch)."""
    global _scout_latest, _scout_owner
    if channel == "scout":
        if _scout_owner != user_id:
            _scout_latest = None               # never show the previous owner's last picture
        _scout_owner = user_id


def _allowed(ws: Any, owner: Optional[str]) -> bool:
    from jobhunterx.api.ws import may_receive
    return may_receive(_viewer.get(ws, {}), owner)


async def close_for(user_id: Optional[str] = None, token_hash: Optional[str] = None, keep: Optional[str] = None) -> None:
    for ws, meta in list(_viewer.items()):
        if (token_hash and meta.get("token_hash") == token_hash) or \
                (user_id and meta.get("user_id") == user_id and meta.get("token_hash") != keep):
            _clients.discard(ws)
            _scout_clients.discard(ws)
            _viewer.pop(ws, None)
            try:
                await ws.close(code=4401)
            except Exception:
                pass


# ---------------------------------------------------------------------------- frames

def publish_frame(data_b64: str, metadata: dict, channel: str = "apply", owner: Optional[str] = None) -> None:
    global _scout_latest
    if channel == "scout":
        _scout_latest = json.dumps({"type": "frame", "data": data_b64, "w": metadata.get("deviceWidth"),
                                    "h": metadata.get("deviceHeight")})
        _push(channel, "")
        return
    meta = _frame_meta.setdefault(_key(owner), {})
    meta.update({k: metadata.get(k) for k in ("deviceWidth", "deviceHeight") if metadata.get(k)})
    _latest[_key(owner)] = json.dumps({"type": "frame", "data": data_b64, "w": meta.get("deviceWidth"), "h": meta.get("deviceHeight")})
    _push(channel, _key(owner))


def clear_frame(channel: str = "apply", owner: Optional[str] = None) -> None:
    global _scout_latest
    if channel == "scout":
        _scout_latest = None
        _push(channel, "")
        return
    _latest.pop(_key(owner), None)
    _push(channel, _key(owner))


def _push(channel: str, owner: str) -> None:
    """Send the newest picture. At most one send runs and one waits per picture, so a slow viewer makes the view skip
    frames instead of piling them up in memory."""
    key = (channel, owner)
    if not (_scout_clients if channel == "scout" else _clients) or key in _queued:
        return
    _queued.add(key)
    if not _on_main(_pump(key)):
        _queued.discard(key)


async def _pump(key: tuple[str, str]) -> None:
    channel, owner = key
    async with _send_locks.setdefault(key, asyncio.Lock()):
        _queued.discard(key)                   # before reading: a frame that arrives from here on queues its own send
        idle = json.dumps({"type": "idle"})
        if channel == "scout":
            await _send_to(_scout_clients, _scout_latest or idle, _scout_owner)
        else:
            await _send_to(_clients, _latest.get(owner) or idle, owner or None)


async def _send_to(clients: set[Any], msg: str, owner: Optional[str]) -> None:
    async def one(ws: Any) -> None:
        try:
            await asyncio.wait_for(ws.send_text(msg), SEND_TIMEOUT)
        except Exception:
            clients.discard(ws)
            try:
                await asyncio.wait_for(ws.close(), 1)      # the page's socket reconnects by itself
            except Exception:
                pass
    await asyncio.gather(*(one(ws) for ws in list(clients) if _allowed(ws, owner)))


async def add_client(ws: Any, channel: str = "apply", meta: Optional[dict] = None) -> None:
    _viewer[ws] = meta or {}
    if channel == "scout":
        clients, latest, owner = _scout_clients, _scout_latest, _scout_owner
    else:
        owner = (meta or {}).get("user_id")
        clients, latest = _clients, _latest.get(_key(owner))
    clients.add(ws)
    if latest and _allowed(ws, owner):
        try:
            await ws.send_text(latest)
        except Exception:
            clients.discard(ws)


def remove_client(ws: Any, channel: str = "apply") -> None:
    (_scout_clients if channel == "scout" else _clients).discard(ws)
    _viewer.pop(ws, None)


def frame_size() -> tuple[float, float]:
    """Size of the signed-in user's own browser picture (for mapping clicks)."""
    meta = _frame_meta.get(_me(), {})
    return float(meta.get("deviceWidth") or 1280), float(meta.get("deviceHeight") or 800)


# ---------------------------------------------------------------------------- screencast (runs on the worker loop)

class Screencast:
    """Keeps a CDP screencast running on whichever tab the agent is focused on."""

    PARAMS = {"format": "jpeg", "quality": 62, "maxWidth": 1280, "maxHeight": 1600, "everyNthFrame": 1}

    def __init__(self, browser_session: Any, channel: str = "apply", owner: Optional[str] = None):
        self.session = browser_session
        self.channel = channel
        self.owner = owner                     # the login user whose browser this is (prod mode)
        self.sid: Optional[str] = None
        self._task: Optional[asyncio.Task] = None
        self._client: Any = None               # the CDP connection our frame listener is on

    def _on_frame(self, event: dict, session_id: Optional[str] = None) -> None:
        if self.sid and session_id and session_id != self.sid:
            return
        try:
            publish_frame(event["data"], event.get("metadata") or {}, self.channel, self.owner)
        finally:
            client = self.session.cdp_client
            _keep(asyncio.ensure_future(self._ack(client, event.get("sessionId"), session_id)))

    @staticmethod
    async def _ack(client: Any, frame_session: Any, session_id: Optional[str]) -> None:
        # Chrome sends the next frame only after this answer: about 12 a second while someone watches, 1 otherwise
        await asyncio.sleep(0.08 if _clients else 1.0)
        try:
            await client.send.Page.screencastFrameAck(params={"sessionId": frame_session}, session_id=session_id)
        except Exception:
            pass

    async def _follow_focus(self) -> None:
        while True:
            try:
                if getattr(self.session, "_cdp_client_root", None) is not None:
                    if self._client is not self.session.cdp_client:      # first time, or browser-use reconnected
                        self._client, self.sid = self.session.cdp_client, None
                        self._client.register.Page.screencastFrame(self._on_frame)
                    cdp = await self.session.get_or_create_cdp_session(focus=False)
                    if cdp.session_id != self.sid:
                        if self.sid:
                            try:
                                await self.session.cdp_client.send.Page.stopScreencast(session_id=self.sid)
                            except Exception:
                                pass
                        await cdp.cdp_client.send.Page.startScreencast(params=self.PARAMS, session_id=cdp.session_id)
                        self.sid = cdp.session_id
            except asyncio.CancelledError:
                raise
            except Exception as exc:    # tab closing / navigation in flight — retry on the next tick
                log.debug("screencast_follow_retry", error=str(exc)[:120])
                self.sid = None
            await asyncio.sleep(1.0)

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.ensure_future(self._follow_focus())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None
        if self.sid:
            try:
                await self.session.cdp_client.send.Page.stopScreencast(session_id=self.sid)
            except Exception:
                pass
            self.sid = None


# ---------------------------------------------------------------------------- input (runs on the worker loop)

_SPECIAL_KEYS = {"Enter": 13, "Backspace": 8, "Tab": 9, "Escape": 27, "Delete": 46, "ArrowLeft": 37, "ArrowUp": 38,
                 "ArrowRight": 39, "ArrowDown": 40, "Home": 36, "End": 35, "PageUp": 33, "PageDown": 34, " ": 32}


async def dispatch_input(browser_session: Any, msg: dict) -> None:
    """Replay a mouse / wheel / key event from the panel into the focused tab."""
    cdp = await browser_session.get_or_create_cdp_session(focus=False)
    send = cdp.cdp_client.send
    sid = cdp.session_id
    w, h = frame_size()
    kind = msg.get("type")
    if kind in ("mouse", "wheel"):
        x = max(0.0, min(1.0, float(msg.get("fx", 0)))) * w
        y = max(0.0, min(1.0, float(msg.get("fy", 0)))) * h
        if kind == "wheel":
            await send.Input.dispatchMouseEvent(params={"type": "mouseWheel", "x": x, "y": y,
                                                        "deltaX": float(msg.get("deltaX", 0)), "deltaY": float(msg.get("deltaY", 0))}, session_id=sid)
            return
        button = {0: "left", 1: "middle", 2: "right"}.get(int(msg.get("button", 0)), "left")
        action = msg.get("action", "click")
        if action == "move":
            await send.Input.dispatchMouseEvent(params={"type": "mouseMoved", "x": x, "y": y}, session_id=sid)
            return
        clicks = 2 if action == "dblclick" else 1
        await send.Input.dispatchMouseEvent(params={"type": "mousePressed", "x": x, "y": y, "button": button, "clickCount": clicks}, session_id=sid)
        await send.Input.dispatchMouseEvent(params={"type": "mouseReleased", "x": x, "y": y, "button": button, "clickCount": clicks}, session_id=sid)
    elif kind == "keyboard":
        key = str(msg.get("key", ""))
        if msg.get("action") != "keyDown":
            return
        if key in _SPECIAL_KEYS and key != " ":
            code = _SPECIAL_KEYS[key]
            for t in ("rawKeyDown", "keyUp"):
                await send.Input.dispatchKeyEvent(params={"type": t, "key": key, "windowsVirtualKeyCode": code,
                                                          "nativeVirtualKeyCode": code}, session_id=sid)
            if key == "Enter":
                await send.Input.dispatchKeyEvent(params={"type": "char", "text": "\r"}, session_id=sid)
        elif len(key) == 1:
            await send.Input.insertText(params={"text": key}, session_id=sid)
    elif kind == "paste":
        text = str(msg.get("text", ""))[:2000]
        if text:
            await send.Input.insertText(params={"text": text}, session_id=sid)
