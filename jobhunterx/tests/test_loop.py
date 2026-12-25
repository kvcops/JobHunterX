"""Daily loop: next action per job, Today queue, follow-ups, paste-an-email outcomes, referral CRM.
No network: the AI router is replaced by fakes (or made to fail) in every test that could reach it."""

import asyncio
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from jobhunterx.domain.job import JobPosting, Requirements, SourceRef
from jobhunterx.domain.match import (ConstraintResult, ExperienceFit, MatchAssessment, Reach, ReachSignal, ScamCheck,
                                     ScamFlag)
from jobhunterx.intelligence import next_action as na

NOW = datetime(2026, 12, 8, 12, 0, tzinfo=timezone.utc)


def _run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def posting(id="j1", hours=10, first_party=True, src="greenhouse", url="https://boards.greenhouse.io/acme/1", **kw):
    p = JobPosting(id=id, title=kw.pop("title", "AI Engineer"), company=kw.pop("company", "Acme"),
                   location_raw="Hyderabad", description=kw.pop("description", "Build LLM apps."),
                   posted_at=(NOW - timedelta(hours=hours)) if hours is not None else None, apply_url=url,
                   sources=[SourceRef(name=src, kind="ats_api", url=url, first_party=first_party)],
                   requirements=Requirements(method="llm", required_skills=["Python", "FastAPI", "Kubernetes"]), **kw)
    p.validation.status = "active"
    return p


def match(score=78, verdict="good", band="reachable", missing=(), reach_level="high", channel_points=15, **kw):
    return MatchAssessment(score=score, verdict=verdict, headline="h", missing_required=list(missing),
                           matched_required=["Python", "FastAPI"],
                           experience=ExperienceFit(required_min=kw.pop("req_min", 0), required_max=kw.pop("req_max", 2),
                                                    candidate_years=0.5, band=band, candidate_label="6 mo (incl. internships)"),
                           reach=Reach(score=70, level=reach_level, headline="Crowded board.",
                                       signals=[ReachSignal(key="channel", points=channel_points, detail="x")]), **kw)


# ---------------------------------------------------------------- next action (pure)
def test_apply_now_for_fresh_first_party_good_fit():
    a = na.decide(posting(hours=10), match(), None, None, NOW)
    assert a.kind == "apply_now" and a.urgency >= 80
    assert a.due_at == NOW - timedelta(hours=10) + timedelta(hours=72)
    assert "78/100" in a.reason and "own careers site" in a.reason
    older = na.decide(posting(hours=60), match(), None, None, NOW)
    assert older.kind == "apply_now" and older.urgency < a.urgency          # fresher first


def test_referral_first_when_crowded_stale_linkedin_or_experience_band():
    li = posting(src="linkedin", first_party=False, url="https://www.linkedin.com/jobs/view/1")
    a = na.decide(li, match(channel_points=-22, reach_level="low"), None, None, NOW)
    assert a.kind == "referral_first" and "LinkedIn" in a.reason
    stale = na.decide(posting(hours=24 * 9), match(), None, None, NOW)
    assert stale.kind == "referral_first" and "9 days ago" in stale.reason
    band = na.decide(posting(hours=5), match(band="direct", req_min=1, req_max=3), None, None, NOW)
    assert band.kind == "referral_first" and "1–3 years" in band.reason and "6 mo" in band.reason
    assert "within 72 hours" in band.reason                                   # fresh + own site: apply too
    stretch = na.decide(posting(hours=5), match(verdict="stretch", band="stretch", req_min=2, req_max=None), None, None, NOW)
    assert stretch.kind == "referral_first" and "2+ years" in stretch.reason


def test_build_proof_names_the_missing_skills():
    a = na.decide(posting(), match(score=55, verdict="stretch", missing=["Kubernetes"]), None, None, NOW)
    assert a.kind == "build_proof" and a.skills == ["Kubernetes"] and "Kubernetes" in a.reason and "55/100" in a.reason
    weak = na.decide(posting(), match(score=40, verdict="weak", missing=["Go", "Rust", "C++"]), None, None, NOW)
    assert weak.kind == "skip"


def test_skip_gives_the_one_blocking_reason():
    inc = match(score=20, verdict="incompatible", hard_constraints=[
        ConstraintResult(key="location", label="Location", status="fail", detail="Onsite in Berlin only")])
    a = na.decide(posting(), inc, None, None, NOW)
    assert a.kind == "skip" and a.reason == "Onsite in Berlin only" and a.urgency == 0
    scam = match(scam=ScamCheck(level="critical", flags=[ScamFlag(rule="fee", severity="critical", detail="Asks for a training fee")]))
    assert "training fee" in na.decide(posting(), scam, None, None, NOW).reason
    assert na.decide(posting(), None, None, None, NOW).kind == "skip"
    closed = posting()
    closed.validation.status = "closed"
    assert na.decide(closed, match(), None, None, NOW).kind == "skip"


def test_follow_up_timing_and_limit():
    rec = {"applied_at": (NOW - timedelta(days=3)).isoformat(), "events": []}
    early = na.decide(posting(), match(), None, rec, NOW, tracking_status="applied")
    assert early.kind == "follow_up" and early.urgency < 50 and early.due_at == NOW - timedelta(days=3) + timedelta(days=7)
    rec["applied_at"] = (NOW - timedelta(days=8)).isoformat()
    due = na.decide(posting(), match(), None, rec, NOW, tracking_status="applied")
    assert due.kind == "follow_up" and due.urgency >= 70 and "8 days" in due.reason
    rec["follow_ups"] = [{"at": (NOW - timedelta(days=2)).isoformat()}]
    assert na.decide(posting(), match(), None, rec, NOW, tracking_status="applied").urgency < 50     # spacing 5 days
    rec["follow_ups"].append({"at": (NOW - timedelta(days=1)).isoformat()})
    done = na.decide(posting(), match(), None, rec, NOW, tracking_status="applied")
    assert done.kind == "skip" and "2 follow-ups" in done.reason
    st = na.follow_up_state(rec, NOW)
    assert st["count"] == 2 and not st["can_send"] and st["next_due_at"] is None


def test_prep_interview_and_replies():
    rec = {"applied_at": (NOW - timedelta(days=10)).isoformat(), "events": [{"kind": "interview", "at": NOW.isoformat()}],
           "interview_at": (NOW + timedelta(days=1)).isoformat()}
    a = na.decide(posting(), match(), None, rec, NOW, tracking_status="interviewing")
    assert a.kind == "prep_interview" and a.urgency >= 90 and a.due_at == NOW + timedelta(days=1)
    rec2 = {"applied_at": (NOW - timedelta(days=10)).isoformat(), "events": [{"kind": "reply", "at": NOW.isoformat()}]}
    r = na.decide(posting(), match(), None, rec2, NOW, tracking_status="applied")
    assert r.kind == "follow_up" and "replied" in r.reason
    assert not na.follow_up_state(rec2, NOW)["can_send"]                    # they answered: no chasing


# ---------------------------------------------------------------- follow-up engine
def test_follow_up_add_rules():
    from jobhunterx.services import followups
    with pytest.raises(followups.FollowUpError):
        followups.add(None)
    rec = {"applied_at": (NOW - timedelta(days=2)).isoformat(), "events": []}
    with pytest.raises(followups.FollowUpError, match="Too soon"):
        followups.add(rec, now=NOW)
    rec = followups.add(rec, force=True, now=NOW)                            # "I already sent one"
    rec = followups.add(rec, force=True, now=NOW)
    with pytest.raises(followups.FollowUpError, match="already sent 2"):
        followups.add(rec, force=True, now=NOW)


def _profile():
    from jobhunterx.domain.candidate import CandidateProfile
    return CandidateProfile.model_validate({
        "name": "Asha Rao", "suggested_role": "AI Engineer", "skills": ["Python", "FastAPI", "SQL"],
        "experience": [{"role": "ML Intern", "company": "Nimbus", "bullets": ["Built FastAPI services in Python"]}],
        "projects": [{"title": "DocChat", "description": "RAG app in Python", "technologies": ["Python"]}]})


def _fake_llm(monkeypatch, content):
    from jobhunterx.intelligence import llm_structured

    class Mem(dict):
        def set(self, k, v, expire=None):
            self[k] = v

    calls = []

    async def fake(chain, messages, **kw):
        calls.append(chain)
        if isinstance(content, Exception):
            raise content
        return {"content": content if isinstance(content, str) else json.dumps(content), "model": "fake"}

    monkeypatch.setattr(llm_structured, "_get_cache", lambda: Mem())
    monkeypatch.setattr(llm_structured, "call_llm_with_fallback", fake)
    return calls


def test_follow_up_draft_rejects_invented_facts(monkeypatch):
    from jobhunterx.services import followups
    p, m = posting(), match(missing=["Kubernetes"])
    rec = {"applied_at": (NOW - timedelta(days=8)).isoformat()}
    _fake_llm(monkeypatch, {"subject": "Following up", "message": "Hi, I applied on 30 November and led a team of 12 "
                                                                  "engineers using Kubernetes. Any update? Thanks, Asha"})
    d = _run(followups.draft(p, m, _profile(), rec))
    assert d["method"] == "template" and "12" not in d["message"] and "Kubernetes" not in d["message"]
    assert "AI Engineer" in d["message"] and len(d["message"].split()) < 90
    good = (f"Hi, I applied for the AI Engineer role at Acme on {d['facts']['applied_on']} and wanted to check in. "
            "My Python and FastAPI work fits the role. Is it still open? Thank you, Asha")
    _fake_llm(monkeypatch, {"subject": "Following up on my application", "message": good})
    d2 = _run(followups.draft(p, m, _profile(), rec))
    assert d2["method"] == "llm" and d2["message"] == good
    _fake_llm(monkeypatch, {"subject": "x", "message": "word " * 120})     # too long → template
    assert _run(followups.draft(p, m, _profile(), rec))["method"] == "template"


# ---------------------------------------------------------------- paste-an-email
EMAILS = {
    "offer": "Hi Asha, we are pleased to extend an offer for the AI Engineer role at Acme. Your offer letter is attached.",
    "rejected": "Thank you for interviewing with us. Unfortunately we have decided to move forward with other candidates.",
    "interview": "Hi Asha, we'd like to schedule a technical round for the Backend Engineer position on 12 Dec at 3 pm.",
    "screen": "Hello, you have been shortlisted. Please complete the HackerRank online assessment by Friday.",
    "reply": "Thanks for applying. Could you share your notice period and current CTC?",
    "other": "Top 10 jobs for you this week! Click here to see more.",
}


@pytest.mark.parametrize("kind", list(EMAILS))
def test_keyword_prepass_classifies_without_ai(kind):
    from jobhunterx.services import inbox
    assert inbox.keyword_read(EMAILS[kind]).kind == kind


def test_keyword_prepass_extracts_role_company_and_dates():
    from jobhunterx.services import inbox
    r = inbox.keyword_read("Hi, we'd like to schedule an interview for the Data Analyst position at Zeta Labs. "
                           "Are you free on 12 Dec 2026 at 3 pm or Tuesday?")
    assert r.kind == "interview" and r.role == "Data Analyst" and r.company == "Zeta Labs"
    assert any("12 Dec 2026" in d for d in r.dates) and any("Tuesday" in d for d in r.dates)


def _seed(ids_titles, status="applied"):
    from jobhunterx import storage
    from jobhunterx.services import outcomes

    async def go():
        await storage.ensure_active_person("Tester")
        for jid, title, company, hours in ids_titles:
            p = posting(id=jid, title=title, company=company, hours=hours,
                        url=f"https://boards.greenhouse.io/{company.lower()}/{jid}")
            p.posted_at = datetime.now(timezone.utc) - timedelta(hours=hours)      # the endpoints use the real clock
            m = match()
            await storage.save_job(p, m, None)
            if status:
                await storage.set_tracking(jid, status)
                await outcomes.record_status(jid, status, p, m, None)
    _run(go())


def test_classify_with_fake_ai_matches_the_application(monkeypatch):
    from jobhunterx.services import inbox
    _seed([("a1", "AI Engineer", "Acme Technologies", 5), ("a2", "Data Analyst", "Zeta", 5)])
    _fake_llm(monkeypatch, {"kind": "interview", "company": "Acme", "role": "AI Engineer", "dates": ["Mon 3pm"],
                            "interview_at": "2026-12-14T15:00:00+05:30", "summary": "Interview invite"})
    out = _run(inbox.classify("Hello from the Acme hiring team: can we set up a chat on Mon 3pm?"))
    assert out["method"] == "llm" and out["kind"] == "interview"
    assert out["candidates"][0]["job_id"] == "a1" and out["candidates"][0]["match_score"] >= 0.8
    assert all(c["job_id"] != "a2" or c["match_score"] < out["candidates"][0]["match_score"] for c in out["candidates"])
    # AI down → the keyword reading still answers
    _fake_llm(monkeypatch, RuntimeError("all providers down"))
    out = _run(inbox.classify(EMAILS["rejected"] + " — Zeta Talent Team"))
    assert out["method"] == "keywords" and out["kind"] == "rejected" and out["candidates"][0]["job_id"] == "a2"


# ---------------------------------------------------------------- referral CRM
CSV = ("Notes:\n\"When exporting your connection data, you may notice that some of the email addresses are missing.\"\n\n"
       "First Name,Last Name,URL,Email Address,Company,Position,Connected On\n"
       "Ravi,Kumar,https://www.linkedin.com/in/ravi,,Acme Technologies Pvt Ltd,SDE 2,01 Jan 2026\n"
       "Meena,S,https://www.linkedin.com/in/meena,meena@x.com,Zeta,Recruiter,02 Feb 2026\n"
       ",,,,,,\n")


def test_linkedin_csv_with_preamble():
    from jobhunterx.services import referrals
    rows = referrals.parse_linkedin_csv(("﻿" + CSV).encode())
    assert [r["name"] for r in rows] == ["Ravi Kumar", "Meena S"]
    assert rows[0]["company"] == "Acme Technologies Pvt Ltd" and rows[1]["email"] == "meena@x.com"
    with pytest.raises(ValueError):
        referrals.parse_linkedin_csv(b"name,company\nx,y\n")
    assert referrals.company_key("Acme Technologies Pvt. Ltd.") == "acme"


def test_import_warm_paths_and_ask_limits():
    from jobhunterx.services import referrals
    _seed([("w1", "AI Engineer", "Acme", 5)], status=None)

    async def go():
        first = await referrals.import_linkedin(CSV.encode())
        again = await referrals.import_linkedin(CSV.encode())
        p = posting(id="w1", company="ACME")
        paths = await referrals.warm_paths(p)
        ask = await referrals.create_ask(paths[0]["id"], "w1")
        same = await referrals.create_ask(paths[0]["id"], "w1")
        a = await referrals.update_ask(ask["id"], status="asked")
        a = await referrals.update_ask(ask["id"], follow_up=True)
        a = await referrals.update_ask(ask["id"], follow_up=True)
        with pytest.raises(ValueError):
            await referrals.update_ask(ask["id"], follow_up=True)
        return first, again, paths, ask, same, a
    first, again, paths, ask, same, a = _run(go())
    assert first["added"] == 2 and again["added"] == 0 and again["skipped"] == 2
    assert [c["name"] for c in paths] == ["Ravi Kumar"]
    assert same["id"] == ask["id"] and a["follow_ups"] == 2 and a["asked_at"]


def test_warm_paths_use_watchlist_aliases(monkeypatch):
    from jobhunterx.discovery import watchlist
    from jobhunterx.services import referrals
    wc = watchlist.WatchCompany(name="Flipkart", aliases=["Flipkart Internet"])
    monkeypatch.setattr(watchlist, "find", lambda job: wc)
    keys = referrals.company_keys(posting(company="Flipkart India Pvt Ltd"))
    assert "flipkart" in keys and "flipkartinternet" in keys


# ---------------------------------------------------------------- Today queue
def test_today_queue_ranks_fresh_first_and_counts():
    from jobhunterx import storage
    from jobhunterx.services import today

    async def go():
        await storage.ensure_active_person("Tester")
        for jid, hours in (("t_old", 60), ("t_new", 3), ("t_mid", 30)):
            await storage.save_job(posting(id=jid, hours=hours, url=f"https://boards.greenhouse.io/acme/{jid}"), match(), None)
        p = posting(id="t_app", hours=24 * 12, url="https://boards.greenhouse.io/acme/app")
        await storage.save_job(p, match(), None)
        await storage.set_tracking("t_app", "applied")
        await storage.set_outcome("t_app", {"applied_at": (NOW - timedelta(days=9)).isoformat(),
                                            "events": [], "channel": "own_site"})
        return await today.build(now=NOW)          # the test's own clock: postings are dated from NOW
    out = _run(go())
    kinds = [(i["type"], i["job"]["id"]) for i in out["items"]]
    apply_ids = [j for k, j in kinds if k == "apply_now"]
    assert apply_ids == ["t_new", "t_mid", "t_old"]
    assert ("follow_up", "t_app") in kinds
    assert out["fresh_apply_ids"] == apply_ids and len(out["items"]) <= 10
    assert out["counters"]["applied_total"] == 1 and out["counters"]["applied_this_week"] == 0


# ---------------------------------------------------------------- API smoke (TestClient, temp DB)
@pytest.fixture
def client(monkeypatch):
    from jobhunterx.api import main
    from jobhunterx.config import database as db
    path = db._db_path
    monkeypatch.setattr(main, "set_db_path", lambda p: db.set_db_path(path))
    _fake_llm(monkeypatch, RuntimeError("no network in tests"))
    with TestClient(main.app, raise_server_exceptions=False) as c:
        yield c


def test_loop_endpoints_smoke(client):
    from jobhunterx.services import profile as profile_svc
    _seed([("s1", "AI Engineer", "Acme", 4)], status=None)
    _run(profile_svc.save_profile(_profile()))
    jobs = client.get("/api/jobs", params={"view": "all"}).json()["jobs"]
    assert jobs[0]["next_action"]["kind"] == "apply_now"
    assert client.get("/api/jobs/s1").json()["job"]["next_action"]["kind"] == "apply_now"

    t = client.get("/api/today").json()
    assert t["items"][0]["job"]["id"] == "s1" and "counters" in t

    assert client.post("/api/applications/s1/followup").status_code == 409          # not applied yet
    client.patch("/api/jobs/s1", json={"tracking_status": "applied"})
    r = client.post("/api/applications/s1/followup", json={"force": True})
    assert r.status_code == 200 and r.json()["state"]["count"] == 1
    d = client.post("/api/applications/s1/followup/draft").json()
    assert d["method"] == "template" and "AI Engineer" in d["message"]
    assert client.post("/api/applications/nope/followup").status_code == 404

    c = client.post("/api/inbox/classify", json={"text": "We'd like to schedule an interview for the AI Engineer role at Acme."}).json()
    assert c["kind"] == "interview" and c["candidates"][0]["job_id"] == "s1"
    r = client.post("/api/inbox/apply", json={"job_id": "s1", "kind": "interview", "interview_at": "2026-12-14T10:00:00Z"})
    assert r.status_code == 200 and r.json()["status"] == "interviewing"
    assert r.json()["job"]["next_action"]["kind"] == "prep_interview"
    assert client.post("/api/inbox/apply", json={"job_id": "s1", "kind": "other"}).status_code == 422

    r = client.post("/api/referrals/import", files={"file": ("Connections.csv", CSV.encode(), "text/csv")})
    assert r.status_code == 200 and r.json()["added"] == 2
    assert client.post("/api/referrals/import", files={"file": ("x.csv", b"a,b\n1,2", "text/csv")}).status_code == 422
    ct = client.post("/api/referrals/contacts", json={"name": "Priya", "company": "Acme", "relation": "alumni"})
    assert ct.status_code == 201
    cid = ct.json()["contact"]["id"]
    assert client.patch(f"/api/referrals/contacts/{cid}", json={"notes": "Same college"}).json()["contact"]["notes"] == "Same college"
    paths = client.get("/api/referrals/paths/s1").json()
    assert {c["name"] for c in paths["contacts"]} == {"Priya", "Ravi Kumar"} and paths["contacts"][0]["name"] == "Priya"
    assert paths["draft"]["message"] and paths["draft"]["referral"]["blurb"]
    a = client.post("/api/referrals/asks", json={"contact_id": cid, "job_id": "s1"})
    assert a.status_code == 201
    aid = a.json()["ask"]["id"]
    assert client.patch(f"/api/referrals/asks/{aid}", json={"status": "asked"}).json()["ask"]["status"] == "asked"
    assert client.patch(f"/api/referrals/asks/{aid}", json={"status": "bogus"}).status_code == 422
    assert [x["id"] for x in client.get("/api/referrals/asks").json()["asks"]] == [aid]
    assert client.post("/api/referrals/asks", json={"contact_id": cid, "job_id": "missing"}).status_code == 404
    assert client.delete(f"/api/referrals/asks/{aid}").json()["deleted"]
    assert client.delete(f"/api/referrals/contacts/{cid}").json()["deleted"]
    assert client.delete(f"/api/referrals/contacts/{cid}").status_code == 404


def test_loop_data_is_scoped_to_the_open_profile(client):
    from jobhunterx import storage
    _seed([("p1", "AI Engineer", "Acme", 4)], status=None)
    cid = client.post("/api/referrals/contacts", json={"name": "Ravi", "company": "Acme"}).json()["contact"]["id"]
    before = storage.active_person()
    assert client.post("/api/people", json={"name": "Other"}).status_code == 201      # creating one opens it
    assert storage.active_person() != before
    assert client.get("/api/referrals/contacts").json()["total"] == 0
    assert client.patch(f"/api/referrals/contacts/{cid}", json={"notes": "x"}).status_code == 404
    assert client.get("/api/referrals/paths/p1").status_code == 404
    assert client.post("/api/applications/p1/followup").status_code == 404
    assert client.post("/api/inbox/apply", json={"job_id": "p1", "kind": "reply"}).status_code == 404
    assert client.get("/api/today").json()["items"] == []



def test_a_months_old_posting_is_skipped_unless_the_employer_site_confirms_it_open():
    old = posting(hours=24 * 200, src="linkedin", first_party=False, url="https://www.linkedin.com/jobs/view/9")
    a = na.decide(old, match(), None, None, NOW)
    assert a.kind == "skip" and "probably filled" in a.label and "200 days" in a.reason
    still_open = posting(hours=24 * 200)                          # employer's own board, checked active
    assert na.decide(still_open, match(), None, None, NOW).kind == "referral_first"
