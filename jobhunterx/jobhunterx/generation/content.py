"""Renderer-agnostic document content shapes (see docs/API.md)."""

from __future__ import annotations

import re

from pydantic import BaseModel, Field, field_validator

from jobhunterx.domain.candidate import CandidateProfile
from jobhunterx.domain.candidate import Project


def short_url(url: str, limit: int = 42) -> str:
    """'https://www.github.com/asha/rag/' -> 'github.com/asha/rag' (what a reader can type from a printout)."""
    text = re.sub(r"^https?://(www\.)?", "", (url or "").strip(), flags=re.I)
    text = re.sub(r"[?#].*$", "", text).rstrip("/")      # tracking queries (?utm=…, ?originalSubdomain=in) are noise on paper
    return text if len(text) <= limit else text[: limit - 1] + "…"


def clean_label(text: str) -> str:
    """A link's button text without the icons a resume puts around it ("GitHub ↗", "🔗 Demo", "Live ") — the PDF
    font has no such glyphs and prints them as black boxes."""
    return re.sub(r"^[^\w+#]+|[^\w+#]+$", "", (text or "").strip()) if re.search(r"\w", text or "") else ""


def _host(url: str) -> str:
    return short_url(url, 200).split("/", 1)[0]


class Link(BaseModel):
    label: str = ""
    url: str
    text: str = ""          # what is printed: the short address (header) or the label (projects)


class Header(BaseModel):
    name: str = ""
    email: str = ""
    phone: str = ""
    location: str = ""
    links: list[Link] = Field(default_factory=list)


class SkillGroup(BaseModel):
    category: str
    items: list[str]


class ExperienceItem(BaseModel):
    role: str = ""
    company: str = ""
    location: str = ""
    start: str = ""
    end: str = ""
    bullets: list[str] = Field(default_factory=list)


class ProjectItem(BaseModel):
    title: str = ""
    description: str = ""          # the candidate's own words; printed only when there are no bullets
    bullets: list[str] = Field(default_factory=list)
    technologies: list[str] = Field(default_factory=list)
    url: str = ""
    links: list[Link] = Field(default_factory=list)


class EducationItem(BaseModel):
    degree: str = ""
    institution: str = ""
    university: str = ""
    start: str = ""
    end: str = ""
    grade: str = ""
    details: str = ""


#: Page layouts a resume / CV can use (the same content either way).
LAYOUTS = ("single", "two_column")
#: The sections whose place depends on the career stage, in the order older documents use. The rest always follow.
SECTIONS = ("summary", "skills", "experience", "projects", "education")


class ResumeContent(BaseModel):
    layout: str = "single"                 # "single" column, or "two_column" (side column: skills, education, credentials)
    section_order: list[str] = Field(default_factory=list)   # SECTIONS in reading order; empty = the default order
    header: Header = Field(default_factory=Header)
    headline: str = ""
    summary: str = ""
    skills: list[SkillGroup] = Field(default_factory=list)
    experience: list[ExperienceItem] = Field(default_factory=list)
    projects: list[ProjectItem] = Field(default_factory=list)
    education: list[EducationItem] = Field(default_factory=list)
    certifications: list[str] = Field(default_factory=list)
    achievements: list[str] = Field(default_factory=list)
    competitions: list[str] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=list)
    item_links: dict[str, list[Link]] = Field(default_factory=dict)   # certification / achievement text -> its links

    @field_validator("layout")
    @classmethod
    def _layout(cls, v: str) -> str:
        return v if v in LAYOUTS else "single"

    @field_validator("section_order")
    @classmethod
    def _order(cls, v: list[str]) -> list[str]:
        known = [k for k in dict.fromkeys(v) if k in SECTIONS]
        return known + [k for k in SECTIONS if k not in known] if known else []


class CoverLetterContent(BaseModel):
    greeting: str = ""
    paragraphs: list[str] = Field(default_factory=list)
    closing: str = ""
    signature: str = ""


def _web(url: str) -> bool:
    return bool(url) and url.lower().startswith(("http://", "https://"))


def header_for(p: CandidateProfile, max_links: int = 6) -> Header:
    """Contact line: LinkedIn, GitHub, portfolio, then other profiles — printed as full short addresses, clickable.
    Never cut with "…": a recruiter reading a printout must be able to type the address."""
    links: list[Link] = []
    seen: set[str] = set()
    named = [("LinkedIn", p.linkedin), ("GitHub", p.github), ("Portfolio", p.portfolio)]
    for label, url in named + [(l.label, l.url) for l in p.links]:
        key = short_url(url, 500).lower()
        if _web(url) and key not in seen:
            seen.add(key)
            links.append(Link(label=clean_label(label) or _host(url), url=url, text=short_url(url, 90)))
    return Header(name=p.name, email=p.email, phone=p.phone, location=p.location, links=links[:max_links])


def project_item(p: Project, max_links: int = 3) -> "ProjectItem":
    """A project with its links labelled the way the resume had them ("Code", "Live demo"), or by site."""
    links = [Link(label=clean_label(l.label) or _host(l.url), url=l.url, text=clean_label(l.label) or short_url(l.url, 34))
             for l in p.all_links() if _web(l.url)][:max_links]
    return ProjectItem(title=p.title, description=p.description, technologies=p.technologies,
                       url=links[0].url if links else "", links=links)


def item_links_for(p: CandidateProfile) -> dict[str, list[Link]]:
    out: dict[str, list[Link]] = {}
    for il in p.item_links:
        if _web(il.url) and il.item:
            out.setdefault(il.item, []).append(Link(label=clean_label(il.label) or _host(il.url), url=il.url,
                                                    text=clean_label(il.label) or short_url(il.url, 34)))
    return out


def profile_text(p: CandidateProfile) -> str:
    parts = [p.name, p.summary, p.suggested_role, p.location, ", ".join(p.skills), ", ".join(p.certifications),
             ", ".join(p.achievements), ", ".join(p.competitions), ", ".join(p.languages)]
    for e in p.experience:
        parts += [e.role, e.company, e.location, *e.bullets]
    for pr in p.projects:
        parts += [pr.title, pr.description, ", ".join(pr.technologies)]
    for ed in p.education:
        parts += [ed.degree, ed.institution, ed.university, ed.details, ed.grade, ed.start, ed.end]
    return "\n".join(x for x in parts if x)
