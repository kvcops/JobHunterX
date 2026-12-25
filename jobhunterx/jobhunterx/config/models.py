"""
Model catalog, free-tier limits, live availability and per-model rate limiting.

Limits are the providers' published free-tier numbers (Google AI Studio, Groq
free plan, Mistral free/Experiment plan) as of October 2026. They change often,
so three safety nets keep the app working when they drift:

* every limit can be overridden with MODEL_LIMITS_JSON in .env, e.g.
  MODEL_LIMITS_JSON={"gemini/gemini-3.5-flash-lite": {"rpm": 30, "rpd": 1000}}
* the provider's own /models endpoint is queried with your key, and models the
  account cannot use are skipped instead of failing every call;
* a 429 puts that provider in cooldown and the chain moves on.
"""

from __future__ import annotations

import asyncio
import contextvars
import json
import os
import re
import time
import weakref
from collections import deque
from datetime import datetime, timezone
from typing import Any, Optional

from jobhunterx.config.logging import get_logger
from jobhunterx.config.settings import get_settings, is_real_key

log = get_logger("models")

# rpm / rph / rpd = requests per minute / hour / day; tpm / tpd = tokens per minute / day. None = not limited (or unknown).
CATALOG: list[dict[str, Any]] = [
    # Kilo Gateway free pool — no API key, no card. These entries are only the starting point: the live list replaces them
    # (_sync_kilo below), so a model Kilo adds or removes reaches the chains and the Settings page by itself. The names here
    # are the ones tested by hand (8 Dec 2026: clean JSON, kept every fact), so they keep their place in front of new ones.
    # Limit: ONE request allowance per IP (per account with a key), shared by all free models (kilo.ai/docs/gateway).
    # NOTE: every free model here may use prompts for training.
    {"id": "kilo/kilo-auto/free", "name": "Kilo Auto (Kilo, free)", "provider": "kilo", "rpm": None, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Kilo routes each request to a free model (Nemotron today). 4-19 s. No key."},
    {"id": "kilo/nvidia/nemotron-3.5-lightning:free", "name": "Nemotron 3.5 Lightning (Kilo, free)", "provider": "kilo", "rpm": None, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Fastest free model, clean JSON, kept every fact; ~1.3 s. No key."},
    {"id": "kilo/nvidia/nemotron-3-ultra-550b-a55b:free", "name": "Nemotron 3 Ultra 550B (Kilo, free)", "provider": "kilo", "rpm": None, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Strongest free model; clean JSON, kept every fact; usually 2-10 s. No key."},
    {"id": "kilo/nvidia/nemotron-3.5-super-vl:free", "name": "Nemotron 3.5 Super VL (Kilo, free)", "provider": "kilo", "rpm": None, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Clean JSON, ~1-9 s; the first call can be a slow cold start. No key."},
    {"id": "kilo/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "name": "Nemotron 3 Nano Omni (Kilo, free)", "provider": "kilo", "rpm": None, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Small MoE (3B active), ~1.2-1.8 s, kept every fact. No key."},
    # LLM7.io free tier — no API key, no account. Re-checked 8 Dec 2026 (GET /v1/models + live calls):
    # * Both old IDs (GLM-5.3-Flash, DeepSeek-V4-Flash-0731) answer 400 "model_unavailable".
    # * usage_based_only is NOT enough to tell free from paid: minimax-m3, kimi-k2.7-code and gpt-oss:120b say
    #   usage_based_only=false but answer 402 "pro_access_required". The free chat models are the tier "turbo" ones
    #   (gpt-oss:20b, mistral-Nemo-Instruct-2407, gemma4:31b) and they change without notice.
    # * LLM7's docs say concrete model IDs are being phased out in favour of the selectors "default" (first free model that
    #   is up), "fast" (lowest latency) and "pro" (paid). So the app calls the selectors, not fragile IDs: LLM7 picks a
    #   working free model on its side. Free allowance is a per-client token quota ("retry in 3600 seconds" when used up).
    # Still the very last resort in every chain: one call at a time and a small daily quota.
    {"id": "llm7/fast", "name": "LLM7 fast selector (LLM7, free)", "provider": "llm7", "rpm": None, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "LLM7 picks its lowest-latency free model. Last-resort backup. No key."},
    {"id": "llm7/default", "name": "LLM7 default selector (LLM7, free)", "provider": "llm7", "rpm": None, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "LLM7 picks the first free model that is up. Last-resort backup. No key."},
    # NVIDIA NIM (build.nvidia.com) — free key, 40 requests/minute per ACCOUNT across all models. Chosen from a live test with a
    # real free key on 29 Oct 2026 (JSON extraction + a fact-keeping rewrite, thinking off):
    #   Nemotron 3 Ultra 550B 1-7 s, kept every fact · Nemotron 3.5 Lightning / Bolt ~1 s (fast, but dropped a number when
    #   rewriting, so not used for writing) · GPT-OSS 20B 2-6 s (reasoning effort low) · Nemotron 3 Nano Omni 1.4 s but often
    #   "16/16 requests" busy · MiniMax M3.1 Flash 3-25 s, always thinks a little.
    # 8 Dec 2026: GPT-OSS 20B (EOL 18 Nov 2026), Muse Glimmer 30B (EOL 24 Nov) and DiffusionGemma 26B (EOL 12 Nov) now answer
    # 410 Gone on NIM and were removed (the router also rests any model that answers 410 / "end of life" for 12 h).
    # Left out: Nemotron 3 Super, Nemotron Nano 3, Kimi K2.6 (listed, but "Not found for account" on the free key), DeepSeek V4.1
    # Flash, GLM 5.3 Flash, Step 5 (no answer within 150 s), Llama models (not used), Gemma (dropped app-wide).
    {"id": "nim/nvidia/nemotron-3-ultra-550b-a55b", "name": "Nemotron 3 Ultra 550B (NIM)", "provider": "nvidia", "rpm": 40, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Strongest free NVIDIA model; 1-7 s, clean JSON, keeps facts when rewriting. Thinking off."},
    # Second round, 29 Oct 2026 (same four tasks: extraction, fit judgment, fact-keeping rewrite, cover-letter paragraph; x2):
    #   Mistral Large 4 8/8, 1-6 s, the only one that kept the "2,000" figure AND invented nothing — the best writer here ·
    #   Nemotron 3.5 Super VL 8/8, 0.8-2.3 s (dropped the figure, invented nothing) · Muse Glimmer 30B 7/8, kept facts, 7-21 s ·
    #   DiffusionGemma 26B judged well but added the job's tools in both rewrites (never used for writing), 3-15 s.
    #   Still left out: Laguna XS 2.1 (busy 503 on every call), DeepSeek V4.1 Flash / GLM 5.3 Flash / Step 5 (45 s timeouts).
    {"id": "nim/mistralai/mistral-large-4-1t-a52b", "name": "Mistral Large 4 (NIM)", "provider": "nvidia", "rpm": 40, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Best writer in the tests: keeps every fact, invents nothing; 1-6 s. Reasoning effort low."},
    {"id": "nim/nvidia/nemotron-3.5-super-vl-120b-a12b", "name": "Nemotron 3.5 Super VL 120B (NIM)", "provider": "nvidia", "rpm": 40, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Fastest of the strong models (0.8-2.3 s), clean JSON. Thinking off."},
    {"id": "nim/nvidia/nemotron-3.5-lightning-30b-a3b", "name": "Nemotron 3.5 Lightning 30B (NIM)", "provider": "nvidia", "rpm": 40, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "3B active, ~1 s, clean JSON. Quick tasks. Thinking off."},
    {"id": "nim/nvidia/nemotron-3.5-bolt-e4b", "name": "Nemotron 3.5 Bolt (NIM)", "provider": "nvidia", "rpm": 40, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Tiny and ~1 s. Quick tasks only."},
    {"id": "nim/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "name": "Nemotron 3 Nano Omni (NIM)", "provider": "nvidia", "rpm": 40, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Fast when free, often busy (503). Backup. Thinking off."},
    # MiniMax M3.1 Flash, tested separately (reasoning effort low): the most thorough job-fit judgments of the three and good
    # cover-letter prose, 3-13 s; but in resume-bullet rewrites it added the job's tools the candidate never used (both runs) —
    # the fact-checker rejects that — so it is second for analysis and third for writing. Its shared endpoint often answers 429.
    {"id": "nim/minimaxai/minimax-m3.1-flash", "name": "MiniMax M3.1 Flash (NIM)", "provider": "nvidia", "rpm": 40, "rph": None, "rpd": None, "tpm": None, "tpd": None,
     "note": "Thorough analysis and good prose, 3-13 s with reasoning effort low. Second for matching, third for writing."},
    # Google AI Studio.
    {"id": "gemini/gemini-3.5-flash-lite", "name": "Gemini 3.5 Flash Lite", "provider": "google", "rpm": 15, "rpd": 500, "tpm": 250_000, "tpd": None,
     "note": "Fast (~1 s) and reliable — first choice for every task."},
    # Groq — production/preview open models (Llama deliberately not used). Checked 8 Dec 2026 against Groq's deprecations page:
    # Kimi K2 (kimi-k2-instruct, shut down 10 Oct 2025) and Kimi K2 0905 (shut down 15 Apr 2026) were removed; Groq names
    # GPT-OSS 120B as their replacement. Qwen3.8 27B is a Groq *preview* model (may be withdrawn at short notice).
    {"id": "groq/openai/gpt-oss-120b", "name": "GPT-OSS 120B", "provider": "groq", "rpm": 30, "rpd": 1000, "tpm": 8000, "tpd": 200_000,
     "note": "Best open reasoning model on Groq; low TPM on the free plan."},
    {"id": "groq/qwen/qwen3.8-27b", "name": "Qwen3.8 27B", "provider": "groq", "rpm": 30, "rpd": 1000, "tpm": None, "tpd": None,
     "note": "Newest Qwen on Groq (preview; replaced Qwen3.6 / Qwen3 32B). Measured 17 Oct 2026: ~0.2 s, clean JSON, no thinking."},
    {"id": "groq/openai/gpt-oss-20b", "name": "GPT-OSS 20B", "provider": "groq", "rpm": 30, "rpd": 1000, "tpm": 8000, "tpd": 200_000,
     "note": "Fast and light."},
    # Mistral — free-plan limits are per model and per account (Admin console → Limits); these match the
    # project's documented account limits (requests/second converted to RPM).
    {"id": "mistral/mistral-medium-latest", "name": "Mistral Medium (latest)", "provider": "mistral", "rpm": 50, "rpd": None, "tpm": 25_000, "tpd": None,
     "note": "Flagship; reasoning toggle."},
    {"id": "mistral/mistral-small-latest", "name": "Mistral Small (latest)", "provider": "mistral", "rpm": 50, "rpd": None, "tpm": 50_000, "tpd": None,
     "note": "Fast, multimodal."},
    {"id": "mistral/mistral-large-latest", "name": "Mistral Large (latest)", "provider": "mistral", "rpm": 4, "rpd": None, "tpm": 250_000, "tpd": None,
     "note": "Heavy reasoning; very low request rate on the free plan."},
]
BY_ID = {m["id"]: m for m in CATALOG}
# Not in CATALOG: it answers typed questions only (intelligence/decisions.py), so no chat chain may offer it.
# Free limits from aistudio.google.com/docs/rate-limits, December 2026.
DECISION_MODEL = "gemini/gemini-decision-2"
BY_ID[DECISION_MODEL] = {"id": DECISION_MODEL, "name": "Gemini Decision 2", "provider": "google", "rpm": 200, "rpd": 10_000, "tpm": 50_000, "tpd": None}

# Task → ordered preferences. Unavailable/disabled models are skipped at call time.
# Live tests (Oct 2026): Gemini 3.5 Flash Lite answers in ~1 s, so it leads every chain.
# Order: Gemini Flash Lite (fastest, if you have a key) -> Kilo free pool (no key) -> NVIDIA NIM -> Groq -> Mistral -> LLM7.
# NVIDIA NIM (free key): 40 requests/minute for the whole account — about 2,400 an hour against Kilo's 200 or so for all models together —
# so with a key NIM leads right after Gemini. Without a key these entries are skipped. Thinking is off / low on all of them.
_NIM_FAST = ["nim/nvidia/nemotron-3.5-lightning-30b-a3b", "nim/nvidia/nemotron-3.5-super-vl-120b-a12b",
             "nim/nvidia/nemotron-3.5-bolt-e4b", "nim/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"]
_NIM_SMART = ["nim/mistralai/mistral-large-4-1t-a52b", "nim/nvidia/nemotron-3-ultra-550b-a55b", "nim/nvidia/nemotron-3.5-super-vl-120b-a12b",
              "nim/minimaxai/minimax-m3.1-flash", "nim/nvidia/nemotron-3.5-lightning-30b-a3b",
              "nim/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"]
_NIM_READ = ["nim/mistralai/mistral-large-4-1t-a52b", "nim/nvidia/nemotron-3.5-super-vl-120b-a12b", "nim/nvidia/nemotron-3-ultra-550b-a55b",
             "nim/minimaxai/minimax-m3.1-flash", "nim/nvidia/nemotron-3.5-lightning-30b-a3b",
             "nim/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"]
# writing: only models that never invented a tool in the rewrite test lead; MiniMax (keyword-stuffs rewrites) comes last.
# Long answers (resume / CV / letter): Mistral Large 4 (187 tok/s, 684 words in 16 s) then Super VL (85 tok/s, 661 words in 9 s),
# both of which invented nothing. Ultra is left out of writing: it stalled on long prose in the live test.
_NIM_WRITE = ["nim/mistralai/mistral-large-4-1t-a52b", "nim/nvidia/nemotron-3.5-super-vl-120b-a12b",
              "nim/nvidia/nemotron-3.5-lightning-30b-a3b", "nim/minimaxai/minimax-m3.1-flash"]
# Kilo: the quick ones first for short tasks, the strong ones first for judgment. New free models join after these (_sync_kilo).
_KILO_FAST = ["kilo/nvidia/nemotron-3.5-lightning:free", "kilo/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
              "kilo/kilo-auto/free", "kilo/nvidia/nemotron-3.5-super-vl:free"]
_KILO_SMART = ["kilo/nvidia/nemotron-3-ultra-550b-a55b:free", "kilo/nvidia/nemotron-3.5-super-vl:free", "kilo/kilo-auto/free",
               "kilo/nvidia/nemotron-3.5-lightning:free",
               "kilo/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"]
_KILO_WRITE = ["kilo/nvidia/nemotron-3.5-super-vl:free", "kilo/nvidia/nemotron-3-ultra-550b-a55b:free", "kilo/kilo-auto/free"]
# No-key backup after Kilo: LLM7's selectors (one call at a time, small per-client token quota). LLM7 resolves them to a
# free model that is up, so no LLM7 model ID is hard-coded.
_LLM7 = ["llm7/fast", "llm7/default"]
CHAINS: dict[str, list[str]] = {
    # quick tasks want speed; LLM7 last (slow)
    "fast": ["gemini/gemini-3.5-flash-lite", *_NIM_FAST, *_KILO_FAST, "groq/qwen/qwen3.8-27b",
             "groq/openai/gpt-oss-20b", "mistral/mistral-small-latest", *_LLM7],
    "reasoning": ["gemini/gemini-3.5-flash-lite", *_NIM_SMART, *_KILO_SMART, "groq/qwen/qwen3.8-27b",
                  "groq/openai/gpt-oss-120b", "mistral/mistral-medium-latest", *_LLM7],
    "tailoring": ["gemini/gemini-3.5-flash-lite", *_NIM_WRITE, *_KILO_WRITE, "groq/openai/gpt-oss-120b",
                  "groq/qwen/qwen3.8-27b", "mistral/mistral-medium-latest", *_LLM7],
    "extraction": ["gemini/gemini-3.5-flash-lite", *_NIM_READ, *_KILO_SMART, "groq/qwen/qwen3.8-27b",
                   "mistral/mistral-medium-latest", "groq/openai/gpt-oss-120b",
                   *_LLM7],
    # chat editor for resumes / CVs / letters: Gemini 3.5 Flash Lite or Kilo's free models only, thinking off
    "editor": ["gemini/gemini-3.5-flash-lite", *_KILO_FAST],
    "browser": ["gemini/gemini-3.5-flash-lite", "nim/nvidia/nemotron-3.5-super-vl-120b-a12b", "nim/mistralai/mistral-large-4-1t-a52b",
                "nim/nvidia/nemotron-3-ultra-550b-a55b", "kilo/nvidia/nemotron-3-ultra-550b-a55b:free", "groq/openai/gpt-oss-120b",
                "mistral/mistral-small-latest", "llm7/fast"],
}
CHAIN_LABELS = {"fast": "Quick tasks", "reasoning": "Matching & analysis", "tailoring": "Resume & letter writing",
                "extraction": "Resume reading", "editor": "Resume chat editor", "browser": "Browser agent"}


def provider_of(model: str) -> str:
    return {"gemini": "google", "groq": "groq", "mistral": "mistral", "kilo": "kilo", "nim": "nvidia", "llm7": "llm7"}.get(model.split("/", 1)[0], "other")


KILO_FREE = "free"                # Kilo's free pool needs no key; a Kilo account key (optional) is used when set
NIM_ACCOUNT = "nim/__account__"   # one shared limiter: NIM's 40 requests/minute counts across all models
NIM_ACCOUNT_RPM = 36              # 10% under the documented 40/min, so retries and parallel searches stay inside it
# Shared limiters for providers whose limits count per client, not per model.
# LLM7: about one call every 5 s keeps clear of its short per-minute caps.
# Kilo: one hourly allowance for all free models; Kilo's own 429 has the last word (KILO_ALLOWANCE_REST_S).
ACCOUNT_LIMITERS: dict[str, tuple[str, Optional[int]]] = {"llm7": ("llm7/__account__", 12), "kilo": ("kilo/__account__", None)}
KILO_FREE_PER_HOUR = 200


# Measured with a free NIM key (29 Oct 2026, streaming, ~500-token answers): generation speed in tokens/s, seconds to the
# first token, and how many output tokens the model spends per answer token (its reasoning cannot be switched off — Mistral
# Large 4 rejects reasoning_effort "none" / "minimal" and still reasons ~58% of its output at "low").
CALL_SPEED: dict[str, tuple[float, float, float]] = {        # model -> (tokens/s, first-token s, output overhead)
    "nim/mistralai/mistral-large-4-1t-a52b": (187, 0.6, 2.5),
    "nim/nvidia/nemotron-3.5-super-vl-120b-a12b": (85, 0.6, 1.0),
    "nim/nvidia/nemotron-3.5-lightning-30b-a3b": (86, 0.5, 1.0),
    "nim/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning": (43, 0.6, 1.0),
    "nim/nvidia/nemotron-3-ultra-550b-a55b": (12, 2.5, 1.0),       # 1-8 s for short JSON, but 16-40 tok/s on prose and a 2,000-token
                                                                   # answer gave nothing in 138 s: sized by its slow end, so the plan
                                                                   # skips it for very long answers instead of waiting
    "nim/minimaxai/minimax-m3.1-flash": (18, 1.8, 1.3),
}
_DEFAULT_SPEED = {"nvidia": (40.0, 3.0, 1.0)}
MIN_CALL_TIMEOUT_S, MAX_CALL_TIMEOUT_S = 30.0, 150.0
SLOW_SKIP_S = 120.0          # a model that would likely need longer than this for one answer is passed over for that call


def call_plan(model: str, max_tokens: int) -> tuple[int, Optional[float], Optional[str]]:
    """(output token budget, timeout seconds or None for the provider default, reason to skip this model for this call).

    The budget leaves room for a model's reasoning so the answer is never cut off; the timeout grows with the answer it is
    asked for (a 2,500-token CV at 28 tokens/s needs ~90 s, a JSON verdict ~5 s); and a model that is clearly too slow for
    this answer size is skipped for this call only — it is not rested, a short call may still go to it."""
    speed = CALL_SPEED.get(model) or _DEFAULT_SPEED.get(provider_of(model))
    want = max(1, int(max_tokens or 1024))
    if not speed:
        return max(1500, want), None, None
    tps, first, overhead = speed
    budget = min(8192, max(1500, int(want * overhead)))
    likely = first + (want * overhead * 0.6) / tps          # answers usually fill ~60% of the cap they are given
    if likely > SLOW_SKIP_S:
        return budget, None, f"too slow for an answer this long (~{int(likely)} s at {int(tps)} tokens/s)"
    need = min(budget, want * overhead)                        # what this call can really produce (budget only adds headroom)
    timeout = min(MAX_CALL_TIMEOUT_S, max(MIN_CALL_TIMEOUT_S, 2 * first + 1.2 * need / tps))
    return budget, timeout, None


def account_limiter(model: str) -> Optional[str]:
    """The shared limiter id for a model whose provider limits calls per account / IP (None when limits are per model)."""
    if model.startswith("nim/"):
        return NIM_ACCOUNT
    hit = ACCOUNT_LIMITERS.get(provider_of(model))
    return hit[0] if hit else None


def limits(model: str) -> dict[str, Optional[int]]:
    if model == NIM_ACCOUNT:
        return {"rpm": NIM_ACCOUNT_RPM, "rph": None, "rpd": None, "tpm": None, "tpd": None}
    for lid, rpm in ACCOUNT_LIMITERS.values():
        if model == lid:
            return {"rpm": rpm, "rph": KILO_FREE_PER_HOUR if lid.startswith("kilo/") else None, "rpd": None, "tpm": None, "tpd": None}
    base = {k: BY_ID.get(model, {}).get(k) for k in ("rpm", "rph", "rpd", "tpm", "tpd")}
    raw = os.getenv("MODEL_LIMITS_JSON") or getattr(get_settings(), "model_limits_json", "") or ""
    if raw:
        try:
            base.update({k: v for k, v in (json.loads(raw).get(model) or {}).items() if k in base})
        except (ValueError, AttributeError):
            log.warning("model_limits_json_invalid")
    return base


def provider_key(provider: str) -> Optional[str]:
    from jobhunterx.config import auth_ctx
    if provider in auth_ctx.SHARED_POOLS and not auth_ctx.shared_pools_allowed():
        return None                     # prod mode: the IP-limited free pools are kept for the admin
    s = get_settings()
    env = {"google": ("GOOGLE_API_KEY", "GEMINI_API_KEY"), "groq": ("GROQ_API_KEY",), "mistral": ("MISTRAL_API_KEY",),
           "nvidia": ("NVIDIA_API_KEY", "NVIDIA_NIM_API_KEY"), "kilo": ("KILO_API_KEY",)}.get(provider)
    if provider == "llm7":
        return KILO_FREE                # used without any key
    if env is None:
        return None
    candidates = [getattr(s, f"{provider}_api_key", None)] + [auth_ctx.env_key(n) for n in env]
    real = next((k for k in candidates if is_real_key(k)), None)
    if provider == "kilo":
        return real or KILO_FREE       # works without a key
    return real


# ---------------------------------------------------------------------------
# Live availability (provider /models endpoints, cached)
# ---------------------------------------------------------------------------

_available: dict[str, dict[str, Any]] = {}   # provider -> {"ids": set, "at": monotonic, "error": str|None, "all": [...]}
_TTL_S = 6 * 3600
_refresh_lock: Optional[asyncio.Lock] = None


def llm7_is_free(entry: dict) -> bool:
    """A model from LLM7's /v1/models that a no-key client can call. usage_based_only alone is not enough: on 8 Dec 2026
    minimax-m3, kimi-k2.7-code and gpt-oss:120b had usage_based_only=false but tier "pro" and answered 402
    "pro_access_required". Only chat models outside the "pro" tier (today: tier "turbo") answered for free."""
    if entry.get("usage_based_only"):
        return False
    if str(entry.get("tier") or "").lower() == "pro":
        return False
    return entry.get("model_type", "chat") == "chat"


# --- Kilo's free models, straight from its live list ---------------------------------------------------------------
_KILO_KNOWN = {m["id"]: m for m in CATALOG if m["provider"] == "kilo"}      # tested by hand: name, note and chain place kept
_BASE_CHAINS = {k: list(v) for k, v in CHAINS.items()}
# Offered in Settings, never picked automatically: "~x" repeats another entry, a router hides which model answers, and a
# stealth model hides who runs it (a resume should not go there unasked).
_KILO_MANUAL = ("~", "openrouter/", "stealth/")
KILO_TEST_KEEP_S = 7 * 86400
_kilo_new: list[str] = []            # free models not tested by hand, in Kilo's order
_kilo_tasks: set = set()
_kilo_store = None


def _kilo_tests():
    """{model id: seconds its quick test took, -1 = failed}, remembered on disk for a week."""
    global _kilo_store
    if _kilo_store is None:
        from jobhunterx.config import capacity
        _kilo_store = capacity.disk_cache(get_settings().cache_full_path / "kilo_models", 4)
    return _kilo_store


def _sync_kilo(data: list[dict]) -> None:
    """Rebuild the Kilo part of the catalog and of every chain from Kilo's own list."""
    from jobhunterx.config import openai_compat as oc
    free = [m for m in data if isinstance(m, dict) and m.get("id") and m.get("isFree", str(m["id"]).endswith(":free"))
            and "text" in ((m.get("architecture") or {}).get("output_modalities") or ["text"])]
    if not free:
        return                       # an empty or changed answer: keep what works
    free.sort(key=lambda m: m.get("preferredIndex") or 999)
    oc.KILO_THINKING.clear()
    oc.KILO_THINKING.update({m["id"]: oc.kilo_thinking(m) for m in free})
    entries = []
    for m in free:
        mid = f"kilo/{m['id']}"
        name = re.sub(r"\s*\(free\)\s*$", "", str(m.get("name") or m["id"]), flags=re.I).split(": ", 1)[-1]
        entries.append(_KILO_KNOWN.get(mid) or {"id": mid, "name": f"{name} (Kilo, free)", "provider": "kilo", "rpm": None, "rph": None,
                                                "rpd": None, "tpm": None, "tpd": None, "note": ""})
    ids = {m["id"] for m in entries}
    _kilo_new[:] = [m["id"] for m in entries if m["id"] not in _KILO_KNOWN]
    for old in [k for k, m in BY_ID.items() if m["provider"] == "kilo" and k not in ids]:
        del BY_ID[old]
    BY_ID.update({m["id"]: m for m in entries})
    CATALOG[:] = entries + [m for m in CATALOG if m["provider"] != "kilo"]
    _kilo_chains()


def _kilo_chains() -> None:
    """Every chain: the hand-tested Kilo models that are still free, then new ones that passed the quick test, fastest first."""
    tests = _kilo_tests()
    took = {}
    for mid in _kilo_new:
        t = tests.get(mid)
        manual = mid.split("/", 1)[1].startswith(_KILO_MANUAL)
        BY_ID[mid]["tag"] = ("only used if you pick it" if manual else "new, not tested yet" if t is None
                             else "failed the quick test" if t < 0 else "")
        if t is not None and t >= 0 and not manual:
            took[mid] = t
    fresh = sorted(took, key=took.get)
    for name, base in _BASE_CHAINS.items():
        last = max((i for i, m in enumerate(base) if m.startswith("kilo/")), default=-1)
        out: list[str] = []
        for i, m in enumerate(base):
            if not m.startswith("kilo/") or m in BY_ID:
                out.append(m)
            if i == last:
                out += fresh
        CHAINS[name][:] = out


def kilo_new_models() -> list[str]:
    """New free models that passed the quick test (for the browser agent, which has its own list)."""
    return [m for m in CHAINS["reasoning"] if m in _kilo_new]


async def _test_new_kilo() -> None:
    """Ask each new free model one small made-up question. Only a right answer in reasonable time puts it in the chains."""
    from jobhunterx.config import openai_compat as oc
    BACKGROUND.set(True)
    key, tests = provider_key("kilo"), _kilo_tests()
    ask = [{"role": "user", "content": 'Return ONLY a JSON object {"years_min": number, "skills": [strings]} for this job: "Junior Backend '
                                       'Engineer. 1-3 years of experience. You must know Python, FastAPI and PostgreSQL."'}]
    for mid in list(_kilo_new):
        model = mid.split("/", 1)[1]
        if model.startswith(_KILO_MANUAL) or tests.get(mid) is not None:
            continue
        if resting(mid) or budget("kilo/__account__").exhausted():
            break                    # no allowance now: the next refresh carries on
        took = -1.0
        t0 = time.monotonic()
        try:
            await budget("kilo/__account__").acquire(0)
            out = await asyncio.wait_for(oc.chat(oc.KILO_BASE, model, ask, key=None if key == KILO_FREE else key, max_tokens=1500,
                                                 timeout=KILO_TEST_MAX_S, extra=oc.kilo_extra(model)), KILO_TEST_MAX_S)
            text = out["content"]
            got = json.loads(text[text.find("{"):text.rfind("}") + 1])
            skills = {str(s).strip().lower() for s in got["skills"]}
            if float(got["years_min"]) == 1 and skills == {"python", "fastapi", "postgresql"}:
                took = round(time.monotonic() - t0, 1)
        except oc.ChatError as exc:
            if exc.status == 429 or exc.status >= 500:
                mark_failure(mid, str(exc))       # busy, not bad: ask again at the next refresh
                continue
        except (asyncio.TimeoutError, ValueError, KeyError, TypeError):
            pass
        except Exception as exc:                  # no network: says nothing about the model
            log.info("kilo_test_skipped", model=mid, error=str(exc)[:120])
            continue
        tests.set(mid, took, expire=KILO_TEST_KEEP_S)
        log.info("kilo_model_tested", model=mid, seconds=took)
    _kilo_chains()


KILO_TEST_MAX_S = 25.0


def _start_kilo_tests() -> None:
    from jobhunterx.config import app_state
    if _kilo_new and not _kilo_tasks and provider_key("kilo") and app_state.llm_provider_enabled("kilo"):
        task = asyncio.create_task(_test_new_kilo())       # returns at once when every new model has a result
        _kilo_tasks.add(task)                              # the loop only holds weak references
        task.add_done_callback(_kilo_tasks.discard)


async def _list_provider(provider: str, key: str) -> list[str]:
    if provider == "google":
        # plain REST: listing models must not load the whole Google SDK (tens of MB) at startup
        import httpx
        names: list[str] = []
        token = ""
        async with httpx.AsyncClient(timeout=20) as client:
            for _ in range(10):
                r = await client.get("https://generativelanguage.googleapis.com/v1beta/models",
                                     params={"pageSize": 1000, **({"pageToken": token} if token else {})},
                                     headers={"x-goog-api-key": key})
                r.raise_for_status()
                data = r.json()
                names += [m["name"].split("/", 1)[-1] for m in data.get("models", []) if m.get("name")]
                token = data.get("nextPageToken") or ""
                if not token:
                    break
        return [f"gemini/{n}" for n in names]
    if provider in ("kilo", "nvidia", "llm7"):
        from jobhunterx.config import openai_compat as oc
        base, prefix = {"kilo": (oc.KILO_BASE, "kilo"), "nvidia": (oc.NIM_BASE, "nim"),
                        "llm7": (oc.LLM7_BASE, "llm7")}[provider]
        data = await oc.list_models(base, None if key == KILO_FREE else key)
        if provider == "kilo":
            _sync_kilo(data)
        ids = [f"{prefix}/{m['id']}" for m in data if isinstance(m, dict) and m.get("id")
               and not (provider == "llm7" and not llm7_is_free(m))]
        if provider == "llm7":
            # the selectors are not in LLM7's list but always answer: LLM7 maps them to a free model that is up
            ids += [f"llm7/{sel}" for sel in oc.LLM7_FREE_SELECTORS]
        return ids
    import httpx
    url = {"groq": "https://api.groq.com/openai/v1/models", "mistral": "https://api.mistral.ai/v1/models"}[provider]
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(url, headers={"Authorization": f"Bearer {key}"})
        r.raise_for_status()
        data = r.json().get("data", [])
    out = []
    for m in data:
        mid = m.get("id")
        if mid and m.get("active", True) is not False:
            out.append(f"{provider}/{mid}")
            for alias in m.get("aliases") or []:          # Mistral exposes *-latest as aliases
                out.append(f"{provider}/{alias}")
    return out


async def refresh_available(force: bool = False) -> dict[str, dict[str, Any]]:
    """Ask each configured provider which models this key can use (cached for 6 h)."""
    global _refresh_lock
    from jobhunterx.config import auth_ctx
    if auth_ctx.restricted() is not None:
        return _available               # the shared list is learned with the server's keys, never a user's
    if _refresh_lock is None:
        _refresh_lock = asyncio.Lock()
    async with _refresh_lock:
        now = time.monotonic()
        for provider in ("google", "groq", "mistral", "kilo", "nvidia", "llm7"):
            key = provider_key(provider)
            if not key:
                _available.pop(provider, None)
                continue
            cur = _available.get(provider)
            if cur and not force and now - cur["at"] < (60 if cur.get("error") else _TTL_S):
                continue
            try:
                ids = await _list_provider(provider, key)
                _available[provider] = {"ids": set(ids), "all": sorted(set(ids)), "at": now, "error": None}
                log.info("models_discovered", provider=provider, count=len(ids))
                if provider == "kilo":
                    _start_kilo_tests()
            except Exception as exc:   # network / auth problems must never block calls
                _available[provider] = {"ids": set(), "all": [], "at": now, "error": str(exc)[:200]}
                log.warning("models_discovery_failed", provider=provider, error=str(exc)[:200])
    return _available


async def keep_fresh() -> None:
    """While the app runs: look again whenever the cached lists run out, so new models appear without a restart."""
    while True:
        try:
            await refresh_available()              # asks the providers only when the cached lists ran out
            _start_kilo_tests()                    # those the used-up allowance left untested
        except Exception as exc:
            log.warning("models_refresh_failed", error=str(exc)[:200])
        await asyncio.sleep(1800)


def is_listed(model: str) -> Optional[bool]:
    """True/False when the provider's list is known, None when unknown (then we just try)."""
    info = _available.get(provider_of(model))
    if not info or info.get("error") or not info["ids"]:
        return None
    return model in info["ids"]


def availability() -> dict[str, Any]:
    return {p: {"ok": not v.get("error"), "error": v.get("error"), "count": len(v["ids"]), "models": v["all"][:200]}
            for p, v in _available.items()}


# ---------------------------------------------------------------------------
# Per-model limiter: RPM spacing, rolling TPM window, daily RPD/TPD counters
# ---------------------------------------------------------------------------

# True inside work nobody is waiting on (a search run, a watchlist check). Calls from what the person just clicked —
# a resume, a cover letter, the AI editor, auto-apply — go ahead of those in every model's queue, so a search that
# keeps the free tiers busy never makes them wait behind its backlog. Set per task; tasks started inside inherit it.
BACKGROUND: contextvars.ContextVar[bool] = contextvars.ContextVar("llm_background", default=False)


class _ModelBudget:
    def __init__(self, model: str):
        self.model = model
        self._locks: weakref.WeakKeyDictionary[Any, asyncio.Lock] = weakref.WeakKeyDictionary()
        self.last = 0.0
        self.window: deque[tuple[float, int]] = deque()
        self.hour: deque[float] = deque()      # request times in the last hour (per-hour limits like Kilo's)
        self.day = ""
        self.req_today = 0
        self.tok_today = 0
        self.waiting = 0                       # calls queued for this model right now
        self.urgent = 0                        # of those, calls someone is waiting on (not BACKGROUND)

    @property
    def lock(self) -> asyncio.Lock:
        """One per event loop (server, browser worker): a lock two loops wait on raises RuntimeError."""
        return self._locks.setdefault(asyncio.get_running_loop(), asyncio.Lock())

    def _roll_day(self) -> None:
        d = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        if d != self.day:
            self.day, self.req_today, self.tok_today = d, 0, 0

    def exhausted(self) -> Optional[str]:
        self._roll_day()
        lim = limits(self.model)
        if lim["rpd"] and self.req_today >= lim["rpd"]:
            return "daily request limit reached"
        if lim.get("rph"):
            now = time.monotonic()
            while self.hour and now - self.hour[0] > 3600:
                self.hour.popleft()
            if len(self.hour) >= lim["rph"]:
                return "hourly request limit reached"
        if lim["tpd"] and self.tok_today >= lim["tpd"]:
            return "daily token limit reached"
        return None

    def eta(self, est_tokens: int = 0) -> float:
        """Seconds a new call would wait for this model's free-tier limits (queued calls included)."""
        lim = limits(self.model)
        now = time.monotonic()
        wait = 0.0
        if lim["rpm"]:
            gap = 60.0 / lim["rpm"]
            ahead = self.waiting if BACKGROUND.get() else self.urgent     # background calls queue behind everyone
            wait = max(0.0, self.last + gap - now) + ahead * gap
        if lim["tpm"] and self.window:
            used = sum(t for ts, t in self.window if now - ts <= 60)
            if used + est_tokens > lim["tpm"]:
                wait = max(wait, 60 - (now - self.window[0][0]))
        return wait

    async def acquire(self, est_tokens: int) -> None:
        background = BACKGROUND.get()
        self.waiting += 1
        if not background:
            self.urgent += 1
        try:
            await self._acquire(est_tokens, background)
        finally:
            self.waiting -= 1
            if not background:
                self.urgent -= 1

    async def _acquire(self, est_tokens: int, background: bool = False) -> None:
        lim = limits(self.model)
        while True:
            async with self.lock:
                # Checked at the moment of taking the slot: a background call that reaches the front while someone
                # is waiting for a call steps back, so the waiting call gets the next slot.
                if not (background and self.urgent):
                    await self._take(lim, est_tokens)
                    return
            await asyncio.sleep(0.02)

    async def _take(self, lim: dict, est_tokens: int) -> None:
        now = time.monotonic()
        if lim["rpm"]:
            wait = self.last + 60.0 / lim["rpm"] - now
            if wait > 0:
                await asyncio.sleep(wait)
        if lim["tpm"]:
            while True:
                now = time.monotonic()
                while self.window and now - self.window[0][0] > 60:
                    self.window.popleft()
                used = sum(t for _, t in self.window)
                if used + est_tokens <= lim["tpm"] or not self.window:
                    break
                await asyncio.sleep(max(0.5, 60 - (now - self.window[0][0])))
        self.last = time.monotonic()
        if lim["tpm"]:                 # only limits that are checked are recorded: nothing else ever empties these
            self.window.append((self.last, est_tokens))
        if lim.get("rph"):
            self.hour.append(self.last)
        self._roll_day()
        self.req_today += 1

    def record(self, tokens: int) -> None:
        self._roll_day()
        self.tok_today += tokens

    def status(self) -> dict[str, Any]:
        self._roll_day()
        return {"requests_today": self.req_today, "tokens_today": self.tok_today, **limits(self.model)}


_budgets: dict[str, _ModelBudget] = {}


def _scope() -> str:
    from jobhunterx.config import auth_ctx
    return auth_ctx.scope()


def budget(model: str) -> _ModelBudget:
    key = model + _scope()              # a user's own key has its own limits (prod mode)
    if key not in _budgets:
        _budgets[key] = _ModelBudget(model)
    return _budgets[key]


def budgets_status() -> dict[str, dict[str, Any]]:
    sc = _scope()
    return {k[:len(k) - len(sc)] if sc else k: b.status() for k, b in _budgets.items()
            if (k.endswith(sc) if sc else "@" not in k)}


# ---------------------------------------------------------------------------
# Model health: rest a model for a while after server errors (per model, not per provider)
# ---------------------------------------------------------------------------
# A free endpoint can answer "500 INTERNAL" for minutes at a time. Without this, every
# call would first wait on it before falling back. With it, the first failure rests only that model
# (other Google models keep working), and the rest grows if it keeps failing: 2 → 4 → 8 → 16 → 30 min.

_SERVER_ERR = ("500", "502", "503", "504", "internal", "unavailable", "deadline", "overloaded", "timed out", "timeout",
               "having trouble")
_RATE_ERR = ("429", "resource_exhausted", "rate limit", "rate_limit", "quota", "too many requests")
_AUTH_ERR = ("401", "403", "api key not valid", "api_key_invalid", "invalid api key", "invalid_api_key", "incorrect api key",
             "unauthorized", "authentication", "permission_denied", "permission denied")
_health: dict[str, dict[str, Any]] = {}
# provider -> (fingerprint of the rejected key, until). A rejected key is skipped for every model of that
# provider instead of being retried on each call; pasting a new key clears it at once.
_bad_keys: dict[str, tuple[str, float]] = {}
BAD_KEY_REST_S = 1800.0


def _fingerprint(key: Optional[str]) -> str:
    import hashlib
    return hashlib.sha256((key or "").encode()).hexdigest()[:16]


def key_rejected(provider: str) -> bool:
    slot = provider + _scope()
    hit = _bad_keys.get(slot)
    if not hit:
        return False
    fp, until = hit
    if fp != _fingerprint(provider_key(provider)) or time.monotonic() >= until:
        _bad_keys.pop(slot, None)            # key changed or the rest is over: try again
        return False
    return True


def mark_success(model: str) -> None:
    _health.pop(model, None)


def mark_failure(model: str, error: str) -> Optional[float]:
    """Record a failed call. Returns the rest period in seconds (None if the error is not the model's fault)."""
    e = (error or "").lower()
    if not model.startswith("gemini/"):
        hit = _non_gemini_failure(model, e)
        if hit is not None:
            return hit
    if "not found for account" in e or ("404" in e and "function" in e):
        # NIM lists models a free key cannot call ("Function …: Not found for account"): rest that model, not the provider
        _health[model] = {"trips": 1, "until": time.monotonic() + 12 * 3600, "why": "not available on this account"}
        log.warning("model_not_on_account", model=model)
        return 12 * 3600.0
    if "402" in e or "usage credits" in e or "payment required" in e or "insufficient credit" in e:
        # a pay-per-token provider or key with no credits left: skip every model of it for a while
        provider = provider_of(model)
        _bad_keys[provider + _scope()] = (_fingerprint(provider_key(provider)), time.monotonic() + BAD_KEY_REST_S)
        _health[model] = {"trips": 1, "until": time.monotonic() + BAD_KEY_REST_S, "why": "the account has no usage credits"}
        log.warning("provider_needs_credits", provider=provider)
        return BAD_KEY_REST_S
    if any(k in e for k in _AUTH_ERR) and not any(k in e for k in _RATE_ERR) and provider_key(provider_of(model)) == KILO_FREE:
        # a no-key pool (LLM7) answers 401 for a model that became paid: rest that model, not the whole provider
        _health[model] = {"trips": 1, "until": time.monotonic() + 6 * 3600, "why": "now needs a paid key"}
        log.warning("model_needs_key", model=model)
        return 6 * 3600.0
    if any(k in e for k in _AUTH_ERR) and not any(k in e for k in _RATE_ERR):
        provider = provider_of(model)
        _bad_keys[provider + _scope()] = (_fingerprint(provider_key(provider)), time.monotonic() + BAD_KEY_REST_S)
        log.warning("api_key_rejected", provider=provider, rest_s=int(BAD_KEY_REST_S))
        return BAD_KEY_REST_S
    if "request limit reached" in e or "resourceexhausted" in e:
        # NIM: "503 ResourceExhausted: Worker local total request limit reached (16/16)" — that endpoint is full right now.
        # It frees up in seconds, so a short flat rest (no growing back-off) and the next model answers meanwhile.
        _health[model] = {"trips": 0, "until": time.monotonic() + 60, "why": "the free endpoint is busy"}
        log.info("model_busy", model=model)
        return 60.0
    if any(k in e for k in _RATE_ERR) and model.startswith("nim/") and _nim_account_limited(model):
        # several different NIM models answered 429 within a minute: the key itself is limited, not one busy endpoint —
        # rest all of NIM briefly so the chain moves to Kilo / Groq instead of trying every NIM model in turn
        _provider_rest["nvidia" + _scope()] = time.monotonic() + NIM_ACCOUNT_REST_S
        log.warning("nim_account_rate_limited", rest_s=int(NIM_ACCOUNT_REST_S))
    if any(k in e for k in _RATE_ERR):
        # the provider says how long ("retry after 86464 seconds", "retryDelay": "33s"): a used-up daily quota rests
        # for hours instead of failing once a minute; capped at 6 h so a restarted day is picked up again
        hint = re.search(r"retry[ _-]?(?:after|delay)\D{0,6}(\d+)", e)
        rest = min(6 * 3600.0, max(60.0, float(hint.group(1)))) if hint else 60.0
    elif any(k in e for k in _SERVER_ERR):
        h = _health.get(model, {})
        trips = h.get("trips", 0) + 1
        rest = min(1800.0, 120.0 * 2 ** (trips - 1))
        _health[model] = {"trips": trips, "until": time.monotonic() + rest, "why": "Google server errors" if model.startswith("gemini/") else "server errors"}
        log.warning("model_resting", model=model, rest_s=int(rest), trips=trips)
        return rest
    else:
        return None
    slot = model + _scope()                  # a used-up quota belongs to the key that used it
    _health[slot] = {**_health.get(slot, {}), "until": time.monotonic() + rest, "why": "rate limited"}
    log.warning("model_resting", model=model, rest_s=int(rest), reason="rate limited")
    return rest


RETIRED_REST_S = 12 * 3600.0
# Answers that mean the model ID itself is gone, seen live on 8 Dec 2026: NIM "410 Gone … reached its end of life",
# Kilo "404 … does not exist. Please use an exact model id", LLM7 "400 … is currently unavailable" (model_unavailable).
_RETIRED = ("end of life", "no longer available", "does not exist", "model_unavailable", "is currently unavailable")
_GONE = re.compile(r"^\s*410\b|\"status\"\s*:\s*410\b|\bgone\b")
# LLM7's per-client free quota: "429 Your free token allowance has been reached. Please retry in 3600 seconds."
_LLM7_QUOTA = re.compile(r"(?:free token allowance|retry in)\D{0,40}?(\d+)\s*s", re.S)


def _llm7_selectors() -> tuple[str, ...]:
    from jobhunterx.config import openai_compat as oc
    return oc.LLM7_FREE_SELECTORS


def _non_gemini_failure(model: str, e: str) -> Optional[float]:
    """Errors from the OpenAI-compatible pools (Kilo, LLM7, NIM) and Groq / Mistral that the generic rules below misread.
    Gemini never reaches this (its handling is unchanged). Returns the rest in seconds, or None to fall through."""
    if (_GONE.search(e) or any(k in e for k in _RETIRED)) and not any(k in e for k in _RATE_ERR):
        # a retired / renamed model: before, a 410 matched no rule and the dead model was called again on every request.
        # An LLM7 selector is never retired — "unavailable" there means no free model is up right now: a short rest only.
        rest = 1800.0 if model.split("/", 1)[-1] in _llm7_selectors() and model.startswith("llm7/") else RETIRED_REST_S
        _health[model] = {"trips": 1, "until": time.monotonic() + rest,
                          "why": "no free LLM7 model is up" if rest < RETIRED_REST_S else "the provider retired this model"}
        log.warning("model_retired", model=model, rest_s=int(rest))
        return rest
    no_key_pool = provider_key(provider_of(model)) == KILO_FREE
    if no_key_pool and ("402" in e or "pro_access_required" in e or "funded account" in e or "paid_model_auth_required" in e):
        # one paid-only model in a no-key pool: rest that model. Before, the generic 402 rule marked the whole pool's "key"
        # as rejected, switching off every Kilo / LLM7 model for 30 minutes because of one paid model.
        _health[model] = {"trips": 1, "until": time.monotonic() + 6 * 3600, "why": "now needs a paid key"}
        log.warning("model_needs_key", model=model)
        return 6 * 3600.0
    if model.startswith("kilo/") and ("promotion_model_limit_reached" in e or "account_quota" in e):
        # the allowance is shared by every free Kilo model: trying the next one would only fail the same way
        hint = re.search(r"retry after (\d+)", e)
        rest = min(3600.0, max(60.0, float(hint.group(1)))) if hint else KILO_ALLOWANCE_REST_S
        _provider_rest["kilo" + _scope()] = time.monotonic() + rest
        log.warning("kilo_allowance_used", rest_s=int(rest))
        return rest
    if model.startswith("llm7/") and "429" in e:
        # the quota counts per client, not per model: rest every LLM7 model for as long as LLM7 says (capped at 6 h)
        m = _LLM7_QUOTA.search(e)
        if m:
            rest = min(6 * 3600.0, max(60.0, float(m.group(1))))
            _provider_rest["llm7" + _scope()] = time.monotonic() + rest
            log.warning("llm7_quota_used", rest_s=int(rest))
            return rest
    return None


_provider_rest: dict[str, float] = {}           # provider+scope -> until (a whole provider rate limited)
_nim_429s: dict[str, deque] = {}                 # scope -> recent (time, model) NIM 429s
NIM_ACCOUNT_REST_S = 45.0
KILO_ALLOWANCE_REST_S = 600.0      # Kilo does not say when the shared allowance returns: look again every 10 minutes


def _nim_account_limited(model: str) -> bool:
    """Three 429s from at least two different NIM models inside 60 s mean the key's limit, not one busy endpoint."""
    q = _nim_429s.setdefault(_scope(), deque(maxlen=20))
    now = time.monotonic()
    q.append((now, model))
    recent = [(t, m) for t, m in q if now - t <= 60]
    return len(recent) >= 3 and len({m for _, m in recent}) >= 2


def resting(model: str) -> Optional[str]:
    """Why this model is being skipped right now, e.g. 'resting 3 min after Google server errors'."""
    now = time.monotonic()
    sc = _scope()
    until = _provider_rest.get(provider_of(model) + sc, 0.0)
    if until > now:
        return f"resting {max(1, round((until - now) / 60))} min — " + ("Kilo's free allowance is used up" if model.startswith("kilo/")
                                                                               else "the provider is rate limiting this key")
    hits = [h for h in (_health.get(model), _health.get(model + sc) if sc else None) if h and h["until"] > now]
    if not hits:
        return None          # rest is over: try it again (trips are kept, so a new failure rests it longer)
    h = max(hits, key=lambda x: x["until"])
    return f"resting {max(1, round((h['until'] - now) / 60))} min after {h['why']}"
