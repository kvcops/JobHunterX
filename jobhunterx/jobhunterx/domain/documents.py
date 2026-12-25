"""
Generated application documents.

Resume, CV and cover letter are distinct document kinds with independent
generation logic (see jobhunterx/generation/). Every document records:
  * which profile version it was generated from (stale detection),
  * which job it targets (resumes / cover letters only),
  * provenance — the profile items it used and every rewritten line with
    its original, plus fact-check warnings.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

from jobhunterx.domain.job import utcnow

DocumentKind = Literal["resume", "cv", "cover_letter"]


class RewriteRecord(BaseModel):
    section: str               # e.g. "experience[0]" or "summary"
    original: str
    rewritten: str
    accepted: bool             # False → fact check failed, original kept
    reason: str = ""


class CoverageItem(BaseModel):
    """One skill the job names, and where the reader of this document stands with it."""
    name: str                              # as the job writes it
    required: bool = True                  # False = nice to have
    status: Literal["page", "profile", "missing"] = "missing"   # on the page | in the profile only | in neither
    forms: list[str] = Field(default_factory=list)   # other names that prove the same skill (what the text is searched for)
    near: str = ""                         # a related (not equal) skill the candidate has


class Provenance(BaseModel):
    used_experience: list[int] = Field(default_factory=list)
    used_projects: list[int] = Field(default_factory=list)
    omitted_experience: list[int] = Field(default_factory=list)
    omitted_projects: list[int] = Field(default_factory=list)
    rewrites: list[RewriteRecord] = Field(default_factory=list)
    coverage: list[CoverageItem] = Field(default_factory=list)   # resumes for a job (generation/coverage.py)
    warnings: list[str] = Field(default_factory=list)
    llm_model: str = ""
    llm_calls: int = 0


class GeneratedDocument(BaseModel):
    id: str = ""
    kind: DocumentKind
    job_id: Optional[str] = None
    title: str = ""
    focus: str = ""                       # e.g. target role family for CVs
    profile_hash: str = ""
    content: dict[str, Any] = Field(default_factory=dict)   # structured, renderer-agnostic
    provenance: Provenance = Field(default_factory=Provenance)
    page_count: int = 0
    has_pdf: bool = False
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
    manually_edited: bool = False
    style: str = "classic"                # visual style id (generation/styles.py); content is the same in every style
    # What the one-page fitter hid in the stored PDF (e.g. {"max_bullets_per_exp": 2}); empty = everything shows.
    fit: dict[str, Any] = Field(default_factory=dict)
    # A resume made for a job description the user brought (pasted text or a link), not a saved job:
    # {"title", "company", "url"} (older ones also carry "keywords" and "matched", now provenance.coverage).
    target: dict[str, Any] = Field(default_factory=dict)
