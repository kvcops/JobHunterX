"""Growth features: proof-of-work coach, interview prep + practice, market insights. No network, fake AI router."""

import asyncio
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from jobhunterx import storage
from jobhunterx.domain.candidate import CandidateProfile
from jobhunterx.domain.common import Seniority
from jobhunterx.domain.job import JobPosting, Requirements, Salary
from jobhunterx.domain.match import MatchAssessment
from jobhunterx.intelligence import llm_structured
from jobhunterx.services import coach, interview, market
from jobhunterx.services import profile as profile_svc


def run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


PROFILE = {
    "name": "Asha Rao", "skills": ["Python", "Docker", "SQL"], "suggested_role": "Backend Engineer",
    "experience": [{"role": "Software Engineer", "company": "Acme Labs", "start": "Jan 2025", "end": "Present",
                    "bullets": ["Built Python REST APIs serving 3 internal teams", "Wrote SQL reports for finance"]}],
    "projects": [{"title": "Quiz bot", "description": "A Telegram quiz bot in Python", "technologies": ["Python"]}],
    "qa_memory": {"current_fixed_lpa": 6, "expected_ctc_lpa": 10},
    "preferences": {"target_roles": ["Backend Engineer"]},
}


def mkjob(jid, required, *, title="Backend Engineer", company="Nimbus", must=(), salary=None, exp_min=None,
          notice=None, desc="Build services.", posted_days=5, preferred=()):
    return JobPosting(id=jid, title=title, company=company, location_raw="Bengaluru", description=desc,
                      apply_url=f"https://jobs.example.com/{jid}", canonical_url=f"https://jobs.example.com/{jid}",
                      fingerprint=f"{company}|{title}|{jid}", salary=salary, seniority=Seniority.JUNIOR,
                      posted_at=datetime.now(timezone.utc) - timedelta(days=posted_days),
                      requirements=Requirements(method="llm", required_skills=list(required), must_have_skills=list(must),
                                                preferred_skills=list(preferred), experience_min=exp_min,
                                                notice_period_max_days=notice))


async def _setup(jobs, verdicts=None):
    pid = await storage.create_person("Asha")
    await storage.activate_person(pid)
    await profile_svc.save_profile(CandidateProfile.model_validate(PROFILE))
    for j in jobs:
        v = (verdicts or {}).get(j.id, "good")
        await storage.save_job(j, MatchAssessment(score=70, verdict=v), None)
    return pid


def coach_jobs():
    return [mkjob("j1", ["Python", "Kubernetes"]), mkjob("j2", ["Python", "Kubernetes", "AWS"]),
            mkjob("j3", ["Python", "AWS"]), mkjob("j4", ["Python", "Kubernetes"]),
            mkjob("j5", ["Python", "Docker"])]


# ---------------------------------------------------------------------------- coach: deterministic part

def test_coach_ranks_blocking_skills_and_counts_unlocks_exactly():
    async def go():
        await _setup(coach_jobs(), {"j4": "weak"})       # weak verdicts are not target jobs
        return await coach.analyse(await profile_svc.get_profile())
    a = run(go())
    assert a["jobs_analysed"] == 4 and a["jobs_blocked"] == 3
    rows = {r["skill"]: r for r in a["blocking_skills"]}
    k8s, aws = rows["Kubernetes"], rows["AWS"]
    assert (k8s["jobs_requiring"], k8s["jobs_missing"], k8s["jobs_unlocked"]) == (2, 2, 1)
    assert (aws["jobs_requiring"], aws["jobs_missing"], aws["jobs_unlocked"]) == (2, 2, 1)
    assert k8s["evidence"] == "missing" and k8s["unlocked_job_ids"] == ["j1"]
    assert sorted(a["best_pair"]["skills"]) == ["AWS", "Kubernetes"] and a["best_pair"]["jobs_unlocked"] == 3
    assert rows["Docker"]["evidence"] == "listed" and rows["Docker"]["jobs_unlocked"] == 0      # listed, never proved
    assert "Python" not in rows                                                                  # used at work: no gap
    assert a["blocking_skills"][0]["jobs_unlocked"] >= a["blocking_skills"][-1]["jobs_unlocked"]


def test_evidence_state_reads_profile_sources():
    from jobhunterx.domain.candidate import SkillEvidence as SE
    assert coach.evidence_state(SE(name="x", key="x", sources=["experience: A @ B", "skills list"])) == "work"
    assert coach.evidence_state(SE(name="x", key="x", sources=["project: P"])) == "project"
    assert coach.evidence_state(SE(name="x", key="x", sources=["skills list"])) == "listed"
    assert coach.evidence_state(None) == "missing"


# ---------------------------------------------------------------------------- fake AI router

PLAN = {
    "title": "Deployable job-queue service", "why": "Container orchestration keeps coming up.",
    "skills_proved": ["Kubernetes", "AWS", "React"],
    "scope": [{"days": "1-3", "goal": "Containerised API with a worker queue", "tasks": ["API", "worker"]},
              {"days": "4-8", "goal": "Kubernetes manifests and autoscaling", "tasks": ["Helm chart"]},
              {"days": "9-14", "goal": "Deploy to AWS free tier and load test", "tasks": ["EKS or k3s on EC2"]}],
    "deliverables": {"repo_readme": ["Architecture", "How to run"], "deployed_demo": "Public API URL",
                     "metrics_to_report": ["p95 latency", "jobs per second"]},
    "resume_bullet_template": "Cut latency by 40% using Kubernetes",
    "stretch_goals": ["Add tracing"],
    "good_first_issue_search_queries": ['label:"good first issue" is:open kubernetes', "https://github.com/issues"],
}


def pack_json(claims_text):
    tech = [{"question": f"Explain topic {i} in Python services", "skill": "Python", "why_likely": "core", "difficulty": "medium"}
            for i in range(8)]
    tech += [{"question": "How does a Kubernetes Deployment roll out?", "skill": "Kubernetes"},
             {"question": "What is a Rust borrow checker?", "skill": "Rust"}]          # not in the JD: dropped
    return {
        "technical_questions": tech,
        "resume_questions": [{"question": "How did you design those REST APIs?", "claim_id": "C1"},
                             {"question": "Tell me about the quiz bot", "claim_id": "c3"},
                             {"question": "You led a team of 20?", "claim_id": "C99"}],       # no such claim: dropped
        "behavioural_questions": [{"question": f"B{i}"} for i in range(3)],
        "questions_to_ask": ["Q1", "Q2", "Q3"],
        "prep_plan": [{"day": d, "focus": f"Day {d}", "tasks": ["x"]} for d in range(1, 6)],
    }


FEEDBACK = {"score": 2, "what_was_good": "Named Deployments", "what_missing": "Rolling update strategy",
            "model_answer_outline": ["ReplicaSets", "maxSurge"], "follow_up_question": "What is maxUnavailable?",
            "topic": "k8s"}


class _Mem(dict):
    def set(self, k, v, expire=None):
        self[k] = v


@pytest.fixture
def fake_ai(monkeypatch):
    calls = []

    async def router(chain, messages, **kw):
        system = messages[0]["content"]
        calls.append((chain, system[:60]))
        if "portfolio project" in system:
            body = PLAN
        elif "prepare an early-career" in system:
            body = pack_json(messages[1]["content"])
        else:
            body = FEEDBACK
        return {"content": json.dumps(body), "model": "fake-model"}

    monkeypatch.setattr(llm_structured, "call_llm_with_fallback", router)
    monkeypatch.setattr(llm_structured, "_get_cache", lambda: _Mem())
    return calls


# ---------------------------------------------------------------------------- coach: the plan

def test_plan_is_validated_against_blocking_skills_and_never_carries_numbers(fake_ai):
    async def go():
        await _setup(coach_jobs())
        rec = await coach.generate_plan(await profile_svc.get_profile())
        return rec, await storage.list_coach_plans()
    rec, plans = run(go())
    plan = rec["plan"]
    assert plan["skills_proved"] == ["Kubernetes", "AWS"]                    # React is not a blocking skill
    assert any("React" in n for n in rec["notes"])
    assert "40" not in plan["resume_bullet_template"] and "<metric>" in plan["resume_bullet_template"]
    assert plan["good_first_issue_search_queries"] == ['label:"good first issue" is:open kubernetes']
    assert "3 of your 5 target jobs ask for Kubernetes" in plan["why"]
    assert fake_ai[0][0] == "reasoning"
    assert plans and plans[0]["id"] == rec["id"] and plans[0]["status"] == "active"


def test_plan_with_no_valid_skills_is_refused():
    a = {"jobs_analysed": 3, "blocking_skills": [{"skill": "AWS", "key": "aws", "jobs_requiring": 2}]}
    p = coach.ProjectPlan(**{**PLAN, "skills_proved": ["React"]})
    with pytest.raises(coach.CoachError):
        coach.validate_plan(p, a)


def test_completing_a_plan_adds_a_real_project_to_the_profile(fake_ai):
    async def go():
        await _setup(coach_jobs())
        rec = await coach.generate_plan(await profile_svc.get_profile())
        done = await coach.complete_plan(rec["id"], "https://github.com/asha/jobq", "https://jobq.example.app",
                                         "p95 latency 120 ms at 50 rps")
        return done, await profile_svc.get_profile()
    done, prof = run(go())
    assert done["status"] == "completed"
    p = prof.projects[0]
    assert p.title == "Deployable job-queue service" and p.url == "https://github.com/asha/jobq"
    assert [l.label for l in p.links] == ["Code", "Live demo"] and p.technologies == ["Kubernetes", "AWS"]
    assert "p95 latency 120 ms at 50 rps" in p.description         # the person's own numbers, as they typed them
    assert prof.projects[1].title == "Quiz bot"                       # existing projects kept


def test_complete_rejects_non_http_links(fake_ai):
    async def go():
        await _setup(coach_jobs())
        rec = await coach.generate_plan(await profile_svc.get_profile())
        await coach.complete_plan(rec["id"], "javascript:alert(1)", "", "")
    with pytest.raises(ValueError):
        run(go())


# ---------------------------------------------------------------------------- interview

def test_company_format_comes_only_from_the_watchlist():
    from jobhunterx.discovery import watchlist
    known = watchlist.load()[0]
    f = interview.company_format(mkjob("x", ["Python"], company=known.name))
    assert f["source"] == "watchlist" and f["dsa_heavy_interviews"] == (known.dsa_heavy_interviews or "unknown")
    f = interview.company_format(mkjob("y", ["Python"], company="Totally Unknown Pvt Ltd"))
    assert f["source"] == "unknown" and f["dsa_heavy_interviews"] == "unknown"


def test_pack_ties_questions_to_jd_skills_and_own_claims_and_is_cached(fake_ai):
    async def go():
        await _setup([mkjob("j1", ["Python", "Kubernetes"])])
        prof = await profile_svc.get_profile()
        first = await interview.build_pack("j1", prof)
        n = len(fake_ai)
        second = await interview.build_pack("j1", prof)
        return first, second, n
    first, second, n = run(go())
    assert {q["skill"] for q in first["technical_questions"]} == {"Python", "Kubernetes"}
    assert len(first["technical_questions"]) == 9
    rq = first["resume_questions"]
    assert [q["claim_id"] for q in rq] == ["C1", "C3"]
    assert rq[0]["probes"] == "Built Python REST APIs serving 3 internal teams" and rq[0]["probes_source"] == "experience:0:0"
    assert rq[1]["probes_source"] == "project:0"
    assert first["company_format"]["source"] == "unknown"
    assert [d["day"] for d in first["prep_plan"]] == [1, 2, 3, 4, 5]
    assert fake_ai[0][0] == "tailoring"
    assert second["cached"] is True and len(fake_ai) == n                # no second AI call


def test_practice_answers_are_stored_and_weak_topics_ranked(fake_ai):
    async def go():
        await _setup([mkjob("j1", ["Python", "Kubernetes"])])
        prof = await profile_svc.get_profile()
        await interview.build_pack("j1", prof)
        a = await interview.answer("j1", "How does a Kubernetes Deployment roll out?", "It replaces pods.")
        b = await interview.answer("j1", "Some free question about caching", "Use Redis.")
        return a, b, await interview.history("j1", prof)
    a, b, h = run(go())
    assert a["score"] == 2 and a["topic"] == "Kubernetes"                 # topic from the pack, not the AI
    assert b["topic"] == "k8s"                                             # unknown question: the AI's topic
    assert len(h["attempts"]) == 2 and h["pack"] and not h["pack_outdated"]
    assert h["weakest_topics"][0]["avg_score"] == 2
    assert any(c[0] == "reasoning" for c in fake_ai)


def test_weakest_topics_sorted_by_average():
    rows = interview.weakest_topics([{"topic": "A", "score": 5}, {"topic": "B", "score": 1}, {"topic": "B", "score": 3}])
    assert [r["topic"] for r in rows] == ["B", "A"] and rows[0]["avg_score"] == 2


# ---------------------------------------------------------------------------- market

def _rows(jobs):
    return [{"id": j.id, "posting_json": j.model_dump_json(), "created_at": datetime.now(timezone.utc).isoformat()} for j in jobs]


def market_jobs():
    inr = lambda lo, hi: Salary(min=lo * 100000, max=hi * 100000, currency="INR")
    jobs = [
        mkjob("m1", ["Python", "AWS"], salary=inr(8, 12), exp_min=1, notice=0),
        mkjob("m2", ["Python", "AWS"], title="Senior Backend Engineer", salary=inr(14, 18), exp_min=1, notice=15),
        mkjob("m3", ["Python", "AWS"], title="Backend Engineer II", salary=inr(12, 16), exp_min=2, notice=30),
        mkjob("m4", ["Python"], salary=inr(5, 7), exp_min=0, desc="Immediate joiners preferred."),
        mkjob("m5", ["Python"], salary=inr(6, 8), exp_min=1),
        mkjob("m6", ["Python"], salary=inr(4, 6), exp_min=1, posted_days=60),
        mkjob("m7", ["Java"], title="Data Analyst", salary=inr(5, 6), exp_min=0),          # 1 analyst: hidden group
        mkjob("m8", ["Python"], salary=Salary(min=90000, max=120000, currency="USD")),        # not rupees: ignored
        mkjob("m9", ["Python"], exp_min=6, company="Bigco", posted_days=2),                  # above the person's level
    ]
    return jobs


def test_market_bands_hide_small_groups_and_show_sample_sizes():
    prof = CandidateProfile.model_validate(PROFILE)
    m = market.compute(_rows(market_jobs()), prof, snap_years=1.0)
    assert m["jobs_total"] == 9 and m["jobs_with_salary"] == 7
    groups = {g["group"]: g for g in m["salary_by_title"]["groups"]}
    assert set(groups) == {"backend engineer"} and groups["backend engineer"]["n"] == 6
    assert m["salary_by_title"]["hidden_groups"] == 1
    be = groups["backend engineer"]
    assert be["p50"] == 8.5 and be["p25"] <= be["p50"] <= be["p75"]
    exp = {g["group"]: g["n"] for g in m["salary_by_experience"]["groups"]}
    assert exp == {"1-3 yrs": 5}                                          # 0-1 yrs has only 2 salaried postings


def test_market_pay_skill_needs_three_on_each_side():
    prof = CandidateProfile.model_validate(PROFILE)
    m = market.compute(_rows(market_jobs()), prof, snap_years=1.0)
    rows = {r["skill"]: r for r in m["pay_skills"]["skills"]}
    assert "AWS" in rows and rows["AWS"]["n_with"] == 3 and rows["AWS"]["n_without"] == 3
    assert rows["AWS"]["median_with"] == 14 and rows["AWS"]["difference"] > 0
    assert "Python" not in rows                                           # every posting has it: no comparison


def test_market_ctc_hiring_and_notice():
    prof = CandidateProfile.model_validate(PROFILE)
    m = market.compute(_rows(market_jobs()), prof, snap_years=1.0)
    ctc = m["ctc"]
    assert ctc["status"] == "ok" and ctc["current_lpa"] == 6 and ctc["expected_lpa"] == 10
    assert ctc["market"]["n"] >= 3 and 0 <= ctc["current"]["percentile"] <= 100
    hc30 = {c["company"]: c["postings"] for c in m["hiring_companies"]["last_30_days"]}
    assert "Bigco" not in hc30 and hc30["Nimbus"] >= 1
    assert sum(hc30.values()) < sum(c["postings"] for c in m["hiring_companies"]["last_90_days"])
    nb = {b["bucket"]: b["jobs"] for b in m["notice_period"]["buckets"]}
    assert nb["immediate (≤15 days)"] == 3 and m["notice_period"]["n"] == 9


def test_market_without_data_says_so():
    m = market.compute([], CandidateProfile.model_validate(PROFILE))
    assert m["status"] == "no_jobs" and m["ctc"]["status"] == "not_enough_data"
    assert m["top_skills"]["status"] == "not_enough_data" and m["pay_skills"]["status"] == "not_enough_data"


def test_title_family_and_salary_parsing():
    assert market.title_family("Senior Software Engineer II - Payments (Bengaluru)") == "software engineer"
    assert market.title_family("SDE 2") == "sde"
    assert market.salary_lpa(mkjob("s", [], salary=Salary(min=50000, max=70000, currency="INR", period="month"))) == 7.2
    assert market.salary_lpa(mkjob("s", [], salary=Salary(min=8, max=10, currency="", raw="8-10 LPA"))) == 9
    assert market.salary_lpa(mkjob("s", [], salary=Salary(min=8, max=10, currency=""))) is None


# ---------------------------------------------------------------------------- API smoke

@pytest.fixture
def client():
    from jobhunterx.api.main import app
    return TestClient(app, raise_server_exceptions=False)               # no lifespan: the DB is set by conftest


def test_api_endpoints_end_to_end(client, fake_ai):
    run(_setup([*coach_jobs(), *market_jobs()]))
    r = client.get("/api/coach")
    assert r.status_code == 200 and r.json()["analysis"]["jobs_analysed"] >= 4
    r = client.post("/api/coach/plan", json={"focus": []})
    assert r.status_code == 200, r.text
    pid = r.json()["plan"]["id"]
    r = client.post(f"/api/coach/plan/{pid}/complete", json={"repo_url": "ftp://nope", "demo_url": "", "metrics_text": ""})
    assert r.status_code == 422
    r = client.post(f"/api/coach/plan/{pid}/complete",
                    json={"repo_url": "https://github.com/asha/jobq", "demo_url": "", "metrics_text": ""})
    assert r.status_code == 200 and r.json()["plan"]["status"] == "completed"
    assert client.get("/api/profile").json()["profile"]["projects"][0]["url"] == "https://github.com/asha/jobq"
    assert client.post("/api/coach/plan/nope/complete", json={"repo_url": "https://github.com/a/b"}).status_code == 404

    r = client.post("/api/interview/j1/pack")
    assert r.status_code == 200 and r.json()["pack"]["technical_questions"]
    r = client.post("/api/interview/j1/answer", json={"question": "How does a Kubernetes Deployment roll out?",
                                                      "answer": "Pods get replaced."})
    assert r.status_code == 200 and r.json()["attempt"]["score"] == 2
    h = client.get("/api/interview/j1").json()
    assert len(h["attempts"]) == 1 and h["weakest_topics"][0]["topic"] == "Kubernetes"
    assert client.post("/api/interview/missing-job/pack").status_code == 404
    assert client.get("/api/interview/missing-job").status_code == 404

    m = client.get("/api/market")
    assert m.status_code == 200 and m.json()["jobs_with_salary"] == 7 and m.json()["min_n"] == 3


def test_another_profiles_job_answers_404(client, fake_ai):
    async def go():
        await _setup([mkjob("j1", ["Python", "Kubernetes"])])
        other = await storage.create_person("Other")
        await storage.activate_person(other)
        await profile_svc.save_profile(CandidateProfile.model_validate({**PROFILE, "name": "Other"}))
    run(go())
    assert client.post("/api/interview/j1/pack").status_code == 404
    assert client.get("/api/interview/j1").status_code == 404
    assert client.get("/api/coach").json()["analysis"]["jobs_analysed"] == 0
    assert client.get("/api/market").json()["jobs_total"] == 0
