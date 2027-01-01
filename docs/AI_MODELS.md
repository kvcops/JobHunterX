# AI models, providers and free-tier limits

Which models run each task, in what order, and the free limits the router respects.

[← Back to the JobHunterX README](../README.md)

## LLM Models & Provider Architecture

One router (`config/llm_router.py`) sends every AI call through a **task chain**: the first usable model answers, and the
next one takes over if it is busy, rate limited, turned off, rejected by your key or not on your account. The model
catalog, chains and free-tier limits live in `config/models.py`.

```mermaid
graph LR
    subgraph Google["☁️ Google AI Studio"]
        G1["gemini-3.5-flash-lite"]
    end
    subgraph Kilo["🆓 Kilo Gateway (no key)"]
        K1["kilo-auto/free"]
        K2["nemotron-3-ultra-550b:free · nemotron-3.5-lightning:free"]
        K3["nemotron-3.5-super-vl · nemotron-3-nano-omni · muse-ember-1.1 (all :free)"]
    end
    subgraph NIM["🟩 NVIDIA NIM (free key)"]
        N1["mistral-large-4 · nemotron-3-ultra-550b"]
        N2["nemotron-3.5-super-vl · lightning · bolt · nano-omni · minimax-m3.1-flash"]
    end
    subgraph Groq["⚡ Groq"]
        GR1["gpt-oss-120b / 20b"]
        GR2["qwen3.8-27b (preview)"]
    end
    subgraph Mistral["🌀 Mistral"]
        M1["medium · small · large"]
    end
    subgraph LLM7["🆓 LLM7 (no key, last resort)"]
        L1["selectors: fast · default"]
    end
    G1 -->|fallback| N1 -->|fallback| K1 -->|fallback| GR1 -->|fallback| M1 -->|fallback| L1

    classDef google fill:#4285F4,stroke:#1a73e8,color:#fff,stroke-width:2px;
    classDef groq fill:#F55036,stroke:#c9302c,color:#fff,stroke-width:2px;
    classDef mistral fill:#FF7000,stroke:#cc5a00,color:#fff,stroke-width:2px;
    classDef kilo fill:#8B5CF6,stroke:#6d28d9,color:#fff,stroke-width:2px;
    classDef nim fill:#76B900,stroke:#5a8f00,color:#fff,stroke-width:2px;
    classDef llm7 fill:#64748b,stroke:#475569,color:#fff,stroke-width:2px;
    class K1,K2,K3 kilo; class N1,N2 nim; class G1 google; class GR1,GR2 groq; class M1 mistral; class L1 llm7;
```

> [!NOTE]
> **Gemma 4 is gone.** The free Gemma 4 31B endpoint on Google AI Studio kept answering `500 INTERNAL` / `503 high demand`
> or taking 12–120 s, so it was removed everywhere (catalog, chains, browser agent, settings, usage page).
> **Gemini 3.5 Flash Lite** replaces it and is the first choice for every task (≈ 1–5 s).

### Task chains

| Task (Settings label) | Chain | Model order (a model without a key / switched off / not on your account is skipped) |
|:--|:--|:--|
| Quick tasks | `fast` | Gemini 3.5 Flash Lite → **NIM** (Nemotron 3.5 Lightning, Nemotron 3.5 Super VL, Nemotron 3.5 Bolt, Nemotron 3 Nano Omni) → **Kilo** (Nemotron 3.5 Lightning, Nano Omni, Auto, Super VL, Muse Ember) → Groq Qwen3.8 27B → Groq GPT-OSS 20B → Mistral Small → LLM7 (`fast`, `default`) |
| Matching & analysis | `reasoning` | Gemini 3.5 Flash Lite → **NIM** (Mistral Large 4, Nemotron 3 Ultra 550B, Nemotron 3.5 Super VL, MiniMax M3.1 Flash, Nemotron 3.5 Lightning, Nemotron 3 Nano Omni) → **Kilo** (Ultra, Super VL, Auto, Muse Ember, Lightning, Nano Omni) → Groq Qwen3.8 27B → Groq GPT-OSS 120B → Mistral Medium → LLM7 |
| Resume & letter writing | `tailoring` | Gemini 3.5 Flash Lite → **NIM** (Mistral Large 4, Nemotron 3.5 Super VL, Nemotron 3.5 Lightning, then MiniMax M3.1 Flash) → **Kilo** (Super VL, Ultra, Auto, Muse Ember — all kept every fact in the rewrite test) → Groq (GPT-OSS 120B, Qwen3.8 27B) → Mistral Medium → LLM7 |
| Resume reading, job reading, Company Scout | `extraction` | Gemini 3.5 Flash Lite → **NIM** (Mistral Large 4, Nemotron 3.5 Super VL, Nemotron 3 Ultra 550B, MiniMax M3.1 Flash, Nemotron 3.5 Lightning, Nemotron 3 Nano Omni) → **Kilo** → Groq Qwen3.8 27B → Mistral Medium → Groq GPT-OSS 120B → LLM7 |
| **Resume chat editor** | `editor` | Gemini 3.5 Flash Lite → **Kilo** free models only — thinking off |
| Browser agent | `browser` | Gemini 3.5 Flash Lite → **NIM** (Nemotron 3.5 Super VL, Mistral Large 4, Nemotron 3 Ultra) → Kilo → Groq GPT-OSS 120B → Mistral Small → LLM7 |

**With a key, NVIDIA NIM leads right after Gemini.** Its free tier allows about 40 requests/minute for the whole account (≈ 2,400 an
hour — against Kilo's 200 an hour *per model*), which is what a search with many AI reads needs. Without a NIM key those entries are skipped
and Kilo answers. Kilo's free models are "thinking" models; the app turns
their thinking off (`reasoning: {enabled: false}`) — in tests that made them answer in about 1–3 s. If a model still
returns an empty answer, it gets one retry with more room and is never "rested" for it. Rejected keys are skipped for the
whole provider (and retried when you paste a new one); a model that fails with server errors rests 2 → 4 → 8 → … 30 min.

> [!WARNING]
> **Privacy:** Kilo's free models are marked *may train on your prompts* (LLM7 publishes no privacy terms). Your resume text
> and job posts are sent in those prompts. If that matters to you, add any free key (Google, NVIDIA, Groq or Mistral) and turn
> Kilo and LLM7 off in **Settings → AI providers**. In prod mode users never share the free pools: they bring their own keys.

Llama models are deliberately not used. In **Settings → AI providers** you can turn any provider off, add or replace its key,
pick the first model for each task, and press **Check available models** — the app asks each provider's `/models`
endpoint with your key and skips models your account cannot call.

### NVIDIA NIM (free key)

`https://integrate.api.nvidia.com/v1`, OpenAI-compatible, key from [build.nvidia.com](https://build.nvidia.com/settings/api-keys).
A free key **lists 84 models but can call only some of them** — the rest answer `404 Function …: Not found for account`. The
models below were picked from a live test with a free key (29 Oct 2026: a JSON extraction and a fact-keeping resume rewrite,
thinking off, run through the app's own router):

| Model | Seen in the tests (4 tasks × 2 runs: extraction, job-fit judgment, fact-keeping rewrite, cover-letter paragraph) | Used for |
|:--|:--|:--|
| **Mistral Large 4** | 8/8, 1–6 s; the only model that kept the "2,000" figure **and** invented nothing in the rewrite | 1st for matching, reading and writing |
| **Nemotron 3 Ultra 550B** | 1–8 s, clean JSON, invented nothing | matching, reading, writing, browser agent |
| **Nemotron 3.5 Super VL 120B** | 8/8, 0.8–2.3 s — the fastest of the strong models (dropped the figure, invented nothing) | quick tasks, matching, reading, browser agent |
| **Nemotron 3.5 Lightning 30B** · **Nemotron 3.5 Bolt** | ~1 s, clean JSON | quick tasks |
| **MiniMax M3.1 Flash** | 1–13 s with reasoning effort *low* (5–30 s without); the most thorough job-fit judgments, good prose, **but added the job's tools to a resume bullet** (fact-checker rejects those lines); shared endpoint often 429 | 2nd–4th for matching / reading, last for writing |
| Nemotron 3 Nano Omni | 1.4 s when free, often "16/16 requests" busy | backup |

**Retired by NVIDIA (8 Dec 2026, `410 Gone`):** GPT-OSS 20B (end of life 18 Nov 2026), Muse Glimmer 30B (24 Nov) and
DiffusionGemma 26B (12 Nov) were removed. The router now rests any model that answers `410` / "end of life" for 12 h instead of
calling it on every request.

Not used: Nemotron 3 Super, Nemotron Nano 3 and Kimi K2.6 (listed, but not callable on a free key); DeepSeek V4.1 Flash, GLM 5.3
Flash and Step 5 (time out on every try, 45–150 s); Laguna XS 2.1 ("busy" on every call); Llama models (never used here). **Measured speed** (streaming, ~500-token answers, free key, 29 Oct 2026):

| Model | First token | Generation | Note |
|:--|:--|:--|:--|
| Mistral Large 4 | 0.6 s | 187 tok/s | its reasoning can't be switched off (`none` / `minimal` are refused; at `low` ~58 % of output is reasoning) |
| Nemotron 3.5 Lightning · Super VL | 0.5–0.6 s | 85–86 tok/s | |
| Nemotron 3 Nano Omni | 0.6 s | 43 tok/s | |
| Nemotron 3 Ultra 550B | 2.5 s | 16–40 tok/s | fine for short JSON (1–8 s); stalled on 2,000-token prose, so not used for writing |
| MiniMax M3.1 Flash | 1.8 s | 18 tok/s | |

NVIDIA publishes no tokens-per-minute limit for the free endpoints — only the ~40 requests/minute.

**Sized to each call** (`call_plan` in `config/models.py`): every NIM call gets an output budget with room for that model's
reasoning (Mistral Large 4 × 2.5, MiniMax × 1.3 — so answers are never cut off), a timeout that grows with the
answer it is asked for (30 s for a short verdict, up to 150 s for a long CV), and a model that clearly can't finish an answer
that long in ~2 minutes is skipped for that call only (e.g. Nemotron 3 Ultra for a CV) without being rested.

**Rate limits, handled gracefully** (tested with a burst of 60 parallel calls: 0 failed, NIM took what its budget allowed and the
rest spilled to Kilo in 11 s):

* Calls are paced to **36/min** — 10 % under NVIDIA's 40 — as one budget for every NIM model, so retries stay inside it.
* A call that would queue more than 6 s for NIM goes straight to the next provider instead of waiting.
* `429` from one model = that endpoint is busy: only that model rests (60 s, or as long as `Retry-After` says).
* `429`s from several NIM models within a minute = the key itself is limited: all of NIM rests 45 s and Kilo / Groq answer.
* `503 ResourceExhausted … request limit reached` = endpoint full: a flat 60 s rest, no growing back-off.
* A timeout (30 s), "not found for account" (12 h) and a rejected key (30 min) each rest the right thing, and the chain moves on.

A model that times out is rested, and rests a model "not found for account" for 12 hours, so a busy endpoint never
holds a search up. NIM serves every agent that goes through a task chain — profile and job reading, matching, shortlisting, the
Connector, resume / CV / letter writing, the Company Scout and the agents office — and drives the browser agent too. The ~40
requests/minute is what NVIDIA's free tier is widely reported to allow per account (not an official number), so the router spaces
calls to it as one shared budget.

### Free-tier limits the router respects

Each model gets its own limiter: requests are spaced to its **RPM**, a rolling one-minute window keeps it under **TPM**, and
daily **RPD / TPD** counters stop using it for the day once spent (the chain moves on). A 429 also puts the provider in a
short cooldown, and the provider's own "retry after" hint is honoured. Override any number with `MODEL_LIMITS_JSON` in `.env`,
e.g. `MODEL_LIMITS_JSON={"gemini/gemini-3.5-flash-lite": {"rpm": 30, "rpd": 1000}}` — limits differ per account and change often.

| Provider | Model | RPM | Per day | TPM | Notes |
|:--|:--|:--|:--|:--|:--|
| Google AI Studio | `gemini-3.5-flash-lite` | 15 | 500 req | 250K | Fast; first choice everywhere; thinking kept at "minimal" |
| Groq | `openai/gpt-oss-120b` | 30 | 1K req · 200K tok | 8K | Reasoning effort set to low |
| Groq | `qwen/qwen3.8-27b` | 30 | 1K req | — | Reasoning off. Groq *preview* model: may be withdrawn at short notice |
| Groq | `openai/gpt-oss-20b` | 30 | 1K req · 200K tok | 8K | Light and fast |
| Mistral | `mistral-medium-latest` | 50 | — | 25K | Free plan limits are per account (Admin console → Limits) |
| Mistral | `mistral-small-latest` | 50 | — | 50K | |
| Mistral | `mistral-large-latest` | 4 | — | 250K | Very low request rate on the free plan |
| Kilo Gateway | `kilo-auto/free` · `nvidia/nemotron-3.5-lightning:free` · `nvidia/nemotron-3-ultra-550b-a55b:free` · `nvidia/nemotron-3.5-super-vl:free` · `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` · `meta/muse-ember-1.1:free` | — | **200 req / hour per model** | — | No key. Checked 8 Dec 2026: Lightning / Nano Omni 1–2 s; Ultra / Super VL usually 1–10 s but cold starts up to ~45 s. Muse Ember always reasons (its thinking switch is not sent). May train on prompts |
| LLM7 | selectors `fast` · `default` (LLM7 picks a free model) | ~5 per minute (spaced) | small per-client token quota | — | No key, one call at a time: last resort. LLM7 is phasing out fixed model IDs; only tier "turbo" models are free (a "pro" model answers 402 even when `usage_based_only` is false) |
| NVIDIA NIM | `mistralai/mistral-large-4-1t-a52b` · `nvidia/nemotron-3.5-super-vl-120b-a12b` · `nvidia/nemotron-3.5-lightning-30b-a3b` · `nvidia/nemotron-3.5-bolt-e4b` · `nvidia/nemotron-3-ultra-550b-a55b` · `minimaxai/minimax-m3.1-flash` · `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | **40 per account** (paced at 36) | — | not published | Free key at build.nvidia.com; one shared budget for all NIM models. Thinking off (`enable_thinking: false`) or lowest (`reasoning_effort: low` for MiniMax and Mistral Large 4); output budget and timeout sized to each call |

> [!NOTE]
> Resume upload runs in the background with live progress, so a slow free-tier call never times out the page.
