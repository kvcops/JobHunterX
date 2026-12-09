"""Router health rules for errors seen live: NIM models a free key can't call, unpaid providers, silent timeouts."""

from jobhunterx.config import models as M


def setup_function():
    M._health.clear()
    M._bad_keys.clear()


def test_not_found_for_account_rests_only_that_model():
    rest = M.mark_failure("nim/nvidia/nemotron-3-super-120b-a12b", "404 {\"detail\":\"Function 'ac74': Not found for account 'gtv'\"}")
    assert rest == 12 * 3600 and "not available on this account" in M.resting("nim/nvidia/nemotron-3-super-120b-a12b")
    assert M.resting("nim/nvidia/nemotron-3.5-lightning-30b-a3b") is None and not M.key_rejected("nvidia")


def test_402_usage_credits_rests_the_provider(monkeypatch):
    monkeypatch.setattr(M, "provider_key", lambda p: "k" * 20)
    M.mark_failure("nim/nvidia/nemotron-3.5-lightning-30b-a3b", '402 {"error":{"message":"Add usage credits"}}')
    assert M.key_rejected("nvidia")


def test_a_timeout_without_message_still_rests_the_model():
    assert M.mark_failure("nim/nvidia/nemotron-3-ultra-550b-a55b", "ReadTimeout") == 120
    assert M.resting("nim/nvidia/nemotron-3-ultra-550b-a55b")


def test_nim_catalog_has_only_models_a_free_key_can_call():
    nim = {m["id"] for m in M.CATALOG if m["provider"] == "nvidia"}
    assert "nim/nvidia/nemotron-3-ultra-550b-a55b" in nim
    assert not nim & {"nim/nvidia/nemotron-3-super-120b-a12b", "nim/nvidia/nemotron-nano-3-30b-a3b", "nim/z-ai/glm-5.3-flash",
                      "nim/openai/gpt-oss-20b", "nim/meta/muse-glimmer-30b", "nim/google/diffusiongemma-26b-a4b-it"}   # 410 Gone
    assert all(m in M.BY_ID for chain in M.CHAINS.values() for m in chain)
    assert not any(m.startswith("nim/") for m in M.CHAINS["editor"])          # the chat editor stays Gemini / Kilo


def test_busy_endpoint_gets_a_short_flat_rest():
    for _ in range(3):
        rest = M.mark_failure("nim/poolside/laguna-xs-2.1", '503 {"error":{"message":"ResourceExhausted: Worker local total request limit reached (16/16)"}}')
    assert rest == 60 and "busy" in M.resting("nim/poolside/laguna-xs-2.1")


def test_retry_after_is_honoured():
    assert M.mark_failure("nim/nvidia/nemotron-3.5-bolt-e4b", '429 {"status":429,"title":"Too Many Requests"} retry after 90') == 90


def test_several_nim_models_429ing_rest_the_whole_provider():
    M._provider_rest.clear(); M._nim_429s.clear()
    M.mark_failure("nim/a/one", "429 Too Many Requests")
    M.mark_failure("nim/b/two", "429 Too Many Requests")
    assert M.resting("nim/c/three") is None                     # two 429s: still just those endpoints
    M.mark_failure("nim/a/one", "429 Too Many Requests")
    assert "rate limiting this key" in M.resting("nim/c/three")   # three from two models: the key is limited
    assert M.resting("kilo/kilo-auto/free") is None
    M._provider_rest.clear(); M._nim_429s.clear()


def test_one_busy_nim_model_does_not_rest_the_others():
    M._provider_rest.clear(); M._nim_429s.clear()
    for _ in range(3):
        M.mark_failure("nim/minimaxai/minimax-m3.1-flash", "429 Too Many Requests")
    assert M.resting("nim/nvidia/nemotron-3.5-bolt-e4b") is None
    M._provider_rest.clear(); M._nim_429s.clear()


def test_nim_account_limiter_keeps_headroom():
    assert M.limits(M.NIM_ACCOUNT)["rpm"] == 36


def test_call_plan_gives_reasoning_room_and_size_based_waits():
    budget, wait, skip = M.call_plan("nim/mistralai/mistral-large-4-1t-a52b", 2000)
    assert budget == 5000 and skip is None                   # 2.5x: its reasoning can't be switched off
    assert M.call_plan("nim/nvidia/nemotron-3.5-lightning-30b-a3b", 400)[1] == M.MIN_CALL_TIMEOUT_S
    short, long = M.call_plan("nim/minimaxai/minimax-m3.1-flash", 400)[1], M.call_plan("nim/minimaxai/minimax-m3.1-flash", 2000)[1]
    assert short < long <= M.MAX_CALL_TIMEOUT_S              # the wait grows with the answer asked for
    assert M.call_plan("nim/nvidia/nemotron-3-ultra-550b-a55b", 2500)[2]  # too slow for a CV: skipped for that call
    assert M.call_plan("nim/nvidia/nemotron-3-ultra-550b-a55b", 300)[2] is None
    assert M.call_plan("kilo/kilo-auto/free", 2500) == (2500, None, None)   # no measurements: provider defaults


def test_skipping_a_slow_model_does_not_rest_it():
    assert M.mark_failure("nim/nvidia/nemotron-3-ultra-550b-a55b", "nim/nvidia/nemotron-3-ultra-550b-a55b skipped: too slow for an answer this long (~136 s at 12 tokens/s)") is None
    assert M.resting("nim/nvidia/nemotron-3-ultra-550b-a55b") is None


def test_writing_chain_leads_with_models_that_never_invented_tools():
    write = [m for m in M.CHAINS["tailoring"] if m.startswith("nim/")]
    assert write[:2] == ["nim/mistralai/mistral-large-4-1t-a52b", "nim/nvidia/nemotron-3.5-super-vl-120b-a12b"]
    assert "nim/nvidia/nemotron-3-ultra-550b-a55b" not in write
    assert write[-1] == "nim/minimaxai/minimax-m3.1-flash"


# --- 8 Dec 2026 provider audit: retired models, paid models in no-key pools, LLM7 selectors and quota --------------------

def test_a_retired_model_rests_for_hours_instead_of_being_called_every_time():
    # live NIM answer for an end-of-life model; before, 410 matched no rule and the dead model was retried on every call
    err = "410 {\"type\":\"about:blank\",\"title\":\"Gone\",\"status\":410,\"detail\":\"The model 'openai/gpt-oss-20b' has reached its end of life\"}"
    assert M.mark_failure("nim/openai/gpt-oss-20b", err) == M.RETIRED_REST_S
    assert "retired" in M.resting("nim/openai/gpt-oss-20b")
    assert M.resting("nim/nvidia/nemotron-3.5-lightning-30b-a3b") is None and not M.key_rejected("nvidia")
    kilo = "404 {\"error\":\"The requested model 'poolside/laguna-s-2.1:free' does not exist. Please use an exact model id\"}"
    assert M.mark_failure("kilo/poolside/laguna-s-2.1:free", kilo) == M.RETIRED_REST_S
    assert M.resting("kilo/kilo-auto/free") is None


def test_a_number_containing_410_is_not_read_as_gone():
    assert M.mark_failure("nim/nvidia/nemotron-3.5-bolt-e4b", "500 internal error after 4100 tokens") == 120


def test_one_paid_model_in_a_no_key_pool_does_not_switch_off_the_pool():
    err = '402 {"error":{"message":"This model requires a funded account","code":"pro_access_required"}}'
    assert M.mark_failure("llm7/minimax-m3", err) == 6 * 3600
    assert not M.key_rejected("llm7") and M.resting("llm7/fast") is None
    assert M.mark_failure("kilo/meta/muse-ember-1.1", '401 {"error":{"code":"PAID_MODEL_AUTH_REQUIRED"}}') == 6 * 3600
    assert not M.key_rejected("kilo") and M.resting("kilo/kilo-auto/free") is None


def test_llm7_used_up_quota_rests_all_of_llm7_for_as_long_as_it_says():
    M._provider_rest.clear()
    err = '429 {"error":{"message":"Your free token allowance has been reached. Please retry in 3600 seconds."}}'
    assert M.mark_failure("llm7/fast", err) == 3600
    assert "rate limiting" in M.resting("llm7/default") and M.resting("kilo/kilo-auto/free") is None
    M._provider_rest.clear()


def test_an_unavailable_llm7_selector_rests_briefly_not_for_hours():
    assert M.mark_failure("llm7/fast", '400 {"error":{"message":"Model \'fast\' is currently unavailable.","code":"model_unavailable"}}') == 1800


def test_gemini_error_handling_is_unchanged():
    # Gemini never goes through the new rules: a 410-looking or "does not exist" text keeps its old (generic) handling
    assert M.mark_failure("gemini/gemini-3.5-flash-lite", "404 model does not exist") is None
    assert M.mark_failure("gemini/gemini-3.5-flash-lite", "429 RESOURCE_EXHAUSTED Please retry in 33s") == 60


def test_llm7_free_filter_uses_tier_not_only_usage_based_only():
    live = [  # shapes from LLM7's /v1/models on 8 Dec 2026
        {"id": "gpt-oss:20b", "model_type": "chat", "tier": "turbo", "usage_based_only": False},
        {"id": "mistral-Nemo-Instruct-2407", "model_type": "chat", "tier": "turbo", "usage_based_only": False},
        {"id": "minimax-m3", "model_type": "chat", "tier": "pro", "usage_based_only": False},      # 402 live
        {"id": "gpt-oss:120b", "model_type": "chat", "tier": "pro", "usage_based_only": False},    # 402 live
        {"id": "glm-5.3-flash", "model_type": "chat", "tier": "pro", "usage_based_only": True},
        {"id": "whisper-large-v3", "model_type": "audio_to_text", "tier": "turbo", "usage_based_only": False},
    ]
    assert [m["id"] for m in live if M.llm7_is_free(m)] == ["gpt-oss:20b", "mistral-Nemo-Instruct-2407"]


def test_llm7_selectors_count_as_listed(monkeypatch):
    import asyncio
    from jobhunterx.config import openai_compat as oc

    async def fake_list(base, key=None):
        return [{"id": "gpt-oss:20b", "model_type": "chat", "tier": "turbo"}]
    monkeypatch.setattr(oc, "list_models", fake_list)
    ids = asyncio.run(M._list_provider("llm7", M.KILO_FREE))
    assert {"llm7/fast", "llm7/default", "llm7/gpt-oss:20b"} <= set(ids) and "llm7/pro" not in ids


def test_chains_use_llm7_selectors_and_no_retired_ids():
    gone = {"kilo/nvidia/nemotron-3-super-120b-a12b:free", "kilo/poolside/laguna-s-2.1:free", "kilo/dots-studio/dots-3-note-preview:free",
            "kilo/cohere/north-mini-code:free", "kilo/xingchen-agi/xing4.0-29b-a4b:free", "llm7/GLM-5.3-Flash",
            "llm7/DeepSeek-V4-Flash-0731", "groq/moonshotai/kimi-k2-instruct-0905", "groq/moonshotai/kimi-k2-instruct"}
    used = {m for chain in M.CHAINS.values() for m in chain}
    assert not used & gone and not set(M.BY_ID) & gone
    assert all(m in ("llm7/fast", "llm7/default") for m in used if m.startswith("llm7/"))
    assert all(chain[0] == "gemini/gemini-3.5-flash-lite" for chain in M.CHAINS.values())   # Gemini untouched, still first


def test_reasoning_required_kilo_model_gets_no_thinking_switch():
    from jobhunterx.config import openai_compat as oc
    assert oc.kilo_extra("meta/muse-ember-1.1:free") == {}
    assert oc.kilo_extra("nvidia/nemotron-3.5-lightning:free") == oc.KILO_EXTRA
