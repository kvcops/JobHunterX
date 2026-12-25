"""
CV generation — comprehensive, career-level, NOT tailored to one job.

Differences from the resume (by design, not by filename):
  * includes every experience with all of its bullets, every project with technologies and links, all education,
    certifications, achievements, competitions and languages;
  * bullets are the candidate's own text (clarity polish only) and each project's whole description is set as bullets:
    every line fact-checked like resume rewrites, and any sentence the bullets left out is put back as written;
  * the summary describes the whole career and direction (optionally with a focus track), not one job's keywords;
  * no page limit (multi-page template), completeness over brevity.
"""

from __future__ import annotations

import asyncio

from pydantic import BaseModel, Field

from jobhunterx.domain.candidate import CandidateProfile, CandidateSnapshot
from jobhunterx.domain.documents import GeneratedDocument, Provenance
from jobhunterx.generation.content import (
    EducationItem,
    ExperienceItem,
    item_links_for,
    project_item,
    ResumeContent,
    header_for,
    profile_text,
)
from jobhunterx.generation.repair import settle
from jobhunterx.generation.resume import (
    LINE_RULES,
    ProjectBullets,
    about,
    line_drafts,
    project_source,
    rejected_note,
    role_line,
    restore_lost,
    section_order,
    settled_projects,
    summary_draft,
    warn_old_years,
)
from jobhunterx.generation.skills import group_skills
from jobhunterx.intelligence.llm_structured import call_structured

VERSION = "cv-v5"
MAX_PROJECT_BULLETS = 6


class _Line(BaseModel):
    id: str
    text: str


class _CvOut(BaseModel):
    summary: str = Field("", description="3-5 sentence career summary covering the whole profile")
    polished: list[_Line] = Field(default_factory=list, description="polished bullets, same ids")
    projects: list[ProjectBullets] = Field(default_factory=list, description="every project as bullets, same ids, most substantial first")


_SYSTEM = f"""You prepare a comprehensive academic/professional CV from ONE candidate's own material. A fact checker compares each line with
its source text and rejects anything new, so use only facts present in it.
summary (3-5 sentences, no pronouns): who they are by title and experience, the areas they have worked in, the one or two
most substantial pieces of work with their numbers, and the career direction only if one is given (otherwise say nothing
about it). Call the candidate only by job titles they actually held. Do not list every project or skill. No salary, no
filler words (passionate, hard-working, results-driven, dynamic, leveraged, synergy).
polished: for every bullet id given, return the same id with the bullet polished for clarity:
- keep every detail; a CV is the complete record; do not add or change facts, numbers, tools, scope or outcomes;
- a weak opening becomes the action itself ("Responsible for building X" -> "Built X"); fix grammar; past tense for finished work;
- copy names, degrees, titles and numbers exactly as written. If a bullet needs no change, return it unchanged. Return every id.
projects: for every project id given, set its WHOLE description as bullets, one per fact or feature group (a one-line
description is one bullet). Leave nothing out: features, numbers, users, methods. Use only that project's own description and
technologies. Return every id; put the most substantial project first.
{LINE_RULES}"""


async def generate_cv(profile: CandidateProfile, snapshot: CandidateSnapshot, *, focus: str = "",
                      use_llm: bool = True) -> GeneratedDocument:
    prov = Provenance(used_experience=list(range(len(profile.experience))),
                      used_projects=list(range(len(profile.projects))))
    out = None
    grouping = asyncio.ensure_future(group_skills(profile, snapshot, use_llm=use_llm))   # alongside the writing
    if use_llm:
        lines = [x for i, e in enumerate(profile.experience)
                 for x in (f"[{role_line(e)}]", *(f"e{i}b{k}: {b}" for k, b in enumerate(e.bullets)))]
        user = (f"Focus (optional): {focus or 'none — cover the whole career'}\n"
                + (f"Career direction: {profile.preferences.career_direction}\n" if profile.preferences.career_direction else "") + "\n"
                f"CANDIDATE\n{about(profile, snapshot)}\n\n"
                "BULLETS TO POLISH (id: text)\n" + ("\n".join(lines) or "(none)")
                + "\n\nPROJECTS TO SET AS BULLETS (id: description)"
                + f" — answer for all of: {', '.join(f'p{i}' for i in range(len(profile.projects)))}\n"
                + ("\n".join(f"p{i}: {project_source(p)}" for i, p in enumerate(profile.projects)) or "(none)"))
        out, model = await call_structured(task="cv", version=VERSION, model=_CvOut, system=_SYSTEM, user=user,
                                           chain="tailoring", max_tokens=6000,
                                           cache_parts=(profile.content_hash(), focus, user))
        if out:
            prov.llm_model, prov.llm_calls = model, 1
        else:
            prov.warnings.append("AI writing unavailable — your original text was used.")

    settled, project_bullets, order = {}, {}, list(range(len(profile.projects)))
    if out:
        drafts = (summary_draft(out.summary, profile, snapshot)
                  + line_drafts(profile, {l.id: l.text for l in out.polished},
                                {p.id: p.bullets[:MAX_PROJECT_BULLETS] for p in out.projects}, profile.skills))
        settled = await settle(drafts, prov, task="cv")
        project_bullets = settled_projects(settled, drafts, MAX_PROJECT_BULLETS)
        first = [p.id for p in out.projects]
        order.sort(key=lambda i: first.index(f"p{i}") if f"p{i}" in first else len(first))
        rejected_note(prov)

    groups, gmodel = await grouping
    if gmodel:
        prov.llm_calls += 1
    # A CV is read as a record: skills come after the work and projects that show them, except for a new graduate.
    sections = section_order(profile, snapshot)
    if sections[1] == "skills":
        sections = ["summary", "experience", "projects", "skills", "education"]
    warn_old_years(settled.get("summary", profile.summary), profile, snapshot, prov)
    content = ResumeContent(
        section_order=sections,
        header=header_for(profile),
        # The candidate's own title: the focus can be a job they have never held.
        headline=profile.suggested_role or (profile.experience[0].role if profile.experience else ""),
        summary=settled.get("summary", profile.summary),
        skills=groups,
        experience=[ExperienceItem(role=e.role, company=e.company, location=e.location, start=e.start, end=e.end,
                                   bullets=[settled.get(f"e{i}b{k}", b) for k, b in enumerate(e.bullets)])
                    for i, e in enumerate(profile.experience)],
        projects=[project_item(profile.projects[i]).model_copy(update={
            "bullets": restore_lost(profile.projects[i], project_bullets[i]) if i in project_bullets else []}) for i in order],
        education=[EducationItem(**e.model_dump()) for e in profile.education],
        certifications=profile.certifications,
        achievements=profile.achievements,
        competitions=profile.competitions,
        languages=profile.languages,
        item_links=item_links_for(profile),
    )
    return GeneratedDocument(kind="cv", title=f"Curriculum Vitae{' — ' + focus if focus else ''}", focus=focus,
                             profile_hash=profile.content_hash(), content=content.model_dump(mode="json"),
                             provenance=prov)
