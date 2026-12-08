"""
Growth API: proof-of-work coach, interview prep + mock practice, market insights.

Same guards as api/routes.py: the login gate (middleware), the owner check on every id in the URL (_owner_guard),
and every read/write scoped to the open profile in storage. AI endpoints are rate limited like document writing.
"""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from jobhunterx import storage
from jobhunterx.api import ratelimit
from jobhunterx.api.routes import _owner_guard, _profile_or_400
from jobhunterx.config import auth_ctx
from jobhunterx.services import coach, interview, market
from jobhunterx.services import profile as profile_svc


async def _plan_guard(request: Request) -> None:
    """A plan id in the URL must be one of the signed-in user's own (prod mode); anything else answers 404."""
    pid = request.path_params.get("plan_id")
    if pid and auth_ctx.current() is not None and not await storage.owns("plan", pid):
        raise HTTPException(404, "Not found")


router = APIRouter(prefix="/api", dependencies=[Depends(_owner_guard), Depends(_plan_guard)])


# ---------------------------------------------------------------------------
# Coach
# ---------------------------------------------------------------------------

class PlanRequest(BaseModel):
    focus: list[str] = Field(default_factory=list, max_length=4)


class CompleteRequest(BaseModel):
    repo_url: str = Field(min_length=8, max_length=500)
    demo_url: str = Field("", max_length=500)
    metrics_text: str = Field("", max_length=1000)
    description: str = Field("", max_length=600)


@router.get("/coach")
async def get_coach():
    profile = await _profile_or_400()
    return {"analysis": await coach.analyse(profile), "plans": await storage.list_coach_plans()}


@router.post("/coach/plan")
async def create_plan(request: Request, body: Optional[PlanRequest] = None):
    ratelimit.check(request, "coach-plan", limit=10, per_s=600)
    profile = await _profile_or_400()
    try:
        plan = await coach.generate_plan(profile, (body or PlanRequest()).focus)
    except coach.CoachError as exc:
        raise HTTPException(exc.status, str(exc))
    return {"plan": plan}


@router.post("/coach/plan/{plan_id}/complete")
async def complete_plan(plan_id: str, body: CompleteRequest):
    try:
        record = await coach.complete_plan(plan_id, body.repo_url, body.demo_url, body.metrics_text, body.description)
    except LookupError:
        raise HTTPException(404, "Plan not found")
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return {"plan": record}


# ---------------------------------------------------------------------------
# Interview prep
# ---------------------------------------------------------------------------

class AnswerRequest(BaseModel):
    question: str = Field(min_length=5, max_length=1500)
    answer: str = Field(min_length=1, max_length=6000)


@router.post("/interview/{job_id}/pack")
async def interview_pack(job_id: str, request: Request, refresh: bool = Query(False)):
    profile = await _profile_or_400()
    if refresh or not await storage.get_interview_pack(job_id, profile.content_hash()):
        ratelimit.check(request, "interview-pack", limit=12, per_s=600)
    try:
        pack = await interview.build_pack(job_id, profile, refresh=refresh)
    except LookupError:
        raise HTTPException(404, "Job not found")
    except interview.InterviewError as exc:
        raise HTTPException(exc.status, str(exc))
    return {"pack": pack}


@router.post("/interview/{job_id}/answer")
async def interview_answer(job_id: str, body: AnswerRequest, request: Request):
    ratelimit.check(request, "interview-answer-min", limit=10, per_s=60)
    ratelimit.check(request, "interview-answer-hour", limit=80, per_s=3600)
    try:
        attempt = await interview.answer(job_id, body.question.strip(), body.answer.strip())
    except LookupError:
        raise HTTPException(404, "Job not found")
    except interview.InterviewError as exc:
        raise HTTPException(exc.status, str(exc))
    return {"attempt": attempt}


@router.get("/interview/{job_id}")
async def interview_history(job_id: str):
    try:
        return await interview.history(job_id, await profile_svc.get_profile())
    except LookupError:
        raise HTTPException(404, "Job not found")


# ---------------------------------------------------------------------------
# Market insights
# ---------------------------------------------------------------------------

@router.get("/market")
async def get_market():
    return await market.market(await profile_svc.get_profile())
