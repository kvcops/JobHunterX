"""
Direct client for OpenAI-compatible chat APIs: Kilo Gateway, LLM7 and NVIDIA NIM.

Why not LiteLLM here: Kilo's free models must be called with *no* Authorization
header (any token, even a placeholder, is rejected with 401 INVALID_TOKEN), and
LiteLLM always sends one. Both providers speak the same /chat/completions
format, so a small httpx client is simpler and fully under our control.
"""

from __future__ import annotations

import time
import weakref
from typing import Any, Optional

import httpx

KILO_BASE = "https://api.kilo.ai/api/gateway"
NIM_BASE = "https://integrate.api.nvidia.com/v1"
LLM7_BASE = "https://api.llm7.io/v1"     # no key: one request at a time per client, small daily token quota


class ChatError(Exception):
    """Raised with the HTTP status in the message so the router can tell rate limits / auth / server errors apart."""

    def __init__(self, status: int, detail: str):
        super().__init__(f"{status} {detail}")
        self.status = status


class EmptyAnswer(ChatError):
    """The model spent its whole output budget thinking. Not the model's fault: retry with more room, never rest it."""

    def __init__(self):
        super().__init__(200, "empty answer: the model used its whole output budget for reasoning")


# Kilo's free models are reasoning models; with thinking on, a short budget often ends before any answer.
# Measured Oct 2026: {"reasoning": {"enabled": false}} gives a real answer on every chosen Kilo model, and faster.
KILO_EXTRA = {"reasoning": {"enabled": False}}
# NVIDIA NIM: thinking models (Nemotron, GLM, DeepSeek) read these chat-template switches.
NIM_EXTRA = {"chat_template_kwargs": {"enable_thinking": False, "thinking": False}}
def nim_extra(model: str) -> dict:
    """Thinking off or lowest for one NIM model. The chat-template switches cover Nemotron; GPT-OSS and MiniMax ignore them and
    take an effort level instead — live test (Oct 2026): MiniMax M3.1 Flash with no setting 5-30 s, with "low" 1.3-3.3 s and a
    short, steady reasoning trace. A model that rejects any of this is asked again without (chat())."""
    extra = {**NIM_EXTRA}
    if any(k in model for k in ("gpt-oss", "minimax", "mistral-large")):
        extra["reasoning_effort"] = "low"
    return extra


# LLM7 (measured 17 Oct 2026): reasoning_effort "none" gives shorter, faster answers.
LLM7_EXTRA = {"reasoning_effort": "none"}
# LLM7's model selectors (docs.llm7.io/guides/models): LLM7 maps each to a concrete model on its side, and its docs say
# concrete IDs are being phased out. "default" = first free model that is up, "fast" = lowest latency, "pro" = paid only
# (402 "pro_access_required" without a funded account, checked 8 Dec 2026), so only the two free ones are used.
LLM7_FREE_SELECTORS = ("fast", "default")

# Kilo free models that refuse {"reasoning": {"enabled": false}} with 400 "Reasoning is mandatory for this endpoint and
# cannot be disabled" (checked 8 Dec 2026). They are called without the switch, instead of a failed call and a retry each time.
KILO_REASONING_REQUIRED = frozenset({"meta/muse-ember-1.1:free"})


KILO_THINKING: dict[str, dict] = {}        # model -> its switch, from Kilo's live list (config/models.py _sync_kilo)


def kilo_thinking(entry: dict) -> dict:
    """Thinking off, or as low as this model goes, read from its entry in Kilo's list."""
    variants = [v.get("reasoning") or {} for v in ((entry.get("opencode") or {}).get("variants") or {}).values() if isinstance(v, dict)]
    if not variants or any(v.get("enabled") is False for v in variants):
        return KILO_EXTRA
    low = next((v for e in ("minimal", "low") for v in variants if v.get("effort") == e), None)
    return {"reasoning": low} if low else {}


def kilo_extra(model: str) -> dict:
    """The thinking switch for one Kilo model (empty for a model whose reasoning cannot be turned off)."""
    if model in KILO_THINKING:
        return KILO_THINKING[model]
    return {} if model in KILO_REASONING_REQUIRED else KILO_EXTRA


_pools: weakref.WeakKeyDictionary[Any, httpx.AsyncClient] = weakref.WeakKeyDictionary()     # event loop -> client


def _client() -> httpx.AsyncClient:
    """Reused per event loop: AI calls to the same provider skip a fresh TLS handshake every time."""
    import asyncio
    loop = asyncio.get_running_loop()       # the server's or the browser worker's: each keeps its own open client
    client = _pools.get(loop)
    if client is None or client.is_closed:
        client = _pools[loop] = httpx.AsyncClient(limits=httpx.Limits(max_connections=20, keepalive_expiry=60))
    return client


async def chat(base: str, model: str, messages: list[dict], *, key: Optional[str] = None, max_tokens: int = 1024,
               temperature: Optional[float] = None, json_mode: bool = False, timeout: float = 60.0,
               extra: Optional[dict] = None) -> dict[str, Any]:
    body: dict[str, Any] = {"model": model, "messages": messages, "max_tokens": max_tokens, **(extra or {})}
    if temperature is not None:
        body["temperature"] = temperature
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    t0 = time.monotonic()
    client = _client()
    r = await client.post(f"{base}/chat/completions", json=body, headers=headers, timeout=timeout)
    if r.status_code == 400 and json_mode:          # a model without JSON mode: retry plainly (prompts ask for JSON anyway)
        body.pop("response_format", None)
        r = await client.post(f"{base}/chat/completions", json=body, headers=headers, timeout=timeout)
    if r.status_code in (400, 422) and extra:       # a model that rejects the thinking switch: ask without it
        for k in extra:
            body.pop(k, None)
        r = await client.post(f"{base}/chat/completions", json=body, headers=headers, timeout=timeout)
    if r.status_code >= 400:
        wait = r.headers.get("retry-after", "").strip()
        raise ChatError(r.status_code, r.text[:300] + (f" retry after {wait}" if wait.isdigit() else ""))
    data = r.json()
    choices = data.get("choices") or []
    if not choices:
        raise ChatError(502, f"no choices in response: {str(data)[:200]}")
    content = (choices[0].get("message") or {}).get("content") or ""
    if not content.strip():
        raise EmptyAnswer()
    usage = data.get("usage") or {}
    return {"content": content, "tokens_in": int(usage.get("prompt_tokens") or 0), "tokens_out": int(usage.get("completion_tokens") or 0),
            "served_by": data.get("model") or model, "latency_ms": round((time.monotonic() - t0) * 1000, 1)}


async def list_models(base: str, key: Optional[str] = None) -> list[dict]:
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(f"{base}/models", headers=headers)
        r.raise_for_status()
        data = r.json()
    return data.get("data", data) if isinstance(data, dict) else data
