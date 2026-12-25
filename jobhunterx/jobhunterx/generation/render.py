"""Render document content to PDF (Jinja2 with autoescaping → xhtml2pdf)."""

from __future__ import annotations

import math
import re
from functools import lru_cache
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from jobhunterx.config.logging import get_logger
from jobhunterx.generation import richtext, styles
from jobhunterx.generation.content import SECTIONS
from jobhunterx.tools.pdf_render import SHRINK_PROFILES, _html_to_pdf

log = get_logger("render")

TEMPLATE_DIR = Path(__file__).resolve().parent.parent / "templates"

# What a full one-page resume drops, least useful first; each step adds to the ones before. Lists are ordered most
# relevant first, so the end of each goes. The two that depend on where the proof is are filled in by _trim_steps.
_TRIMS = [
    {"max_achievements": 2},
    {"max_projects": 4},
    "second",
    {"max_bullets_per_project": 2, "max_achievements": 1},
    "second",
    {"max_extras": 0, "max_certs": 3},
    {"max_projects": 3},
    {"max_projects": 2, "max_achievements": 0},
    {"max_bullets_per_exp": 2},
    # Beyond here the content really is more than a page: keep cutting the least important parts until it fits —
    # a resume never goes to a second page.
    {"max_bullets_per_exp": 1, "max_bullets_per_project": 1, "max_certs": 2},
    {"max_projects": 1, "max_certs": 0, "max_education": 2, "max_skill_groups": 5},
    {"max_education": 1, "max_skill_groups": 4, "max_experience": 3, "hide_summary": True},
    {"max_projects": 0, "max_skill_groups": 3, "max_experience": 2},
]


def _trim_steps(content: dict) -> list[dict]:
    order = content.get("section_order") or []
    projects_lead = "projects" in order and order.index("projects") < order.index("experience")
    second = iter([{"max_bullets_per_exp": 3}, {"max_bullets_per_exp": 2}] if projects_lead
                  else [{"max_projects": 3}, {"max_bullets_per_exp": 3}])
    steps, so_far = [], {}
    for t in _TRIMS:
        so_far = {**so_far, **(next(second) if t == "second" else t)}
        steps.append(so_far)
    return steps


# Every knob the templates read, at "show everything".
_ALL = {"max_bullets_per_exp": 99, "max_bullets_per_project": 99, "max_projects": 99, "max_education": 99, "max_achievements": 99, "max_certs": 99,
        "max_extras": 99, "max_skill_groups": 99, "max_experience": 99, "hide_summary": False}
# The knobs that hide content (reported to the app so the editor can show what the page left out).
_LIMITS = tuple(k for k in _ALL if k.startswith("max_")) + ("hide_summary",)

_CV_LAYOUT = {**SHRINK_PROFILES[1], "margin_x": "18mm", "margin_y": "16mm", "margin_section": "12px", "line_height": "1.35",
              "margin_exp": "6px", "margin_bullet": "1.5px"}


@lru_cache(maxsize=1)
def _env() -> Environment:
    env = Environment(loader=FileSystemLoader(str(TEMPLATE_DIR)), autoescape=select_autoescape(["html", "j2"]))
    env.filters["cap"] = lambda text, st: str(text).upper() if st.get("caps") else str(text)   # xhtml2pdf ignores text-transform
    env.filters["rich"] = richtext.to_html          # **bold**, *italic*, [label](url) inside any text
    return env


def _num(v: object, default: float) -> float:
    m = re.match(r"\s*([\d.]+)", str(v or ""))
    return float(m.group(1)) if m else default


def _geometry(ctx: dict) -> dict:
    """Frame positions (mm, A4) for the two-column layout, from the step's margins and type sizes."""
    mx, my = _num(ctx.get("margin_x"), 10), _num(ctx.get("margin_y"), 6)
    name_pt, small_pt = _num(ctx.get("font_size_name"), 18), _num(ctx.get("font_size_small"), 8)
    w = 210 - 2 * mx
    head = (ctx.get("doc") or {}).get("header") or {}
    # The header band has a fixed height, and text that does not fit in it is lost: count the lines the contact details
    # and the links wrap to (Helvetica is about half its size wide, 0.353 mm to a point).
    lines = sum(math.ceil(max(1, len(" · ".join(x for x in t if x))) * small_pt * 0.55 * 0.353 / w) for t in (
        [head.get(k) for k in ("email", "phone", "location")], [l.get("text") or l.get("label") for l in head.get("links") or []]))
    hh = round((name_pt + _num(ctx.get("font_size_section"), 10) + lines * small_pt) * 0.353 * _num(ctx.get("line_height"), 1.3) * 1.1 + 4, 1)
    sw = round(w * 0.29, 1)
    gap = 5
    top = round(my + hh + 1, 1)
    return {"mx": mx, "my": my, "w": w, "hh": hh, "sw": sw, "main_x": round(mx + sw + gap, 1),
            "mw": round(w - sw - gap, 1), "top": top, "h": round(297 - top - my, 1)}


def _render(template: str, **ctx) -> str:
    ctx = {**_ALL, **ctx}
    ctx.setdefault("margin_project", f"{_num(ctx.get('margin_exp'), 2) + 3:g}px")   # room between projects
    ctx.setdefault("order", (ctx.get("doc") or {}).get("section_order") or SECTIONS)
    return _env().get_template(template).render(g=_geometry(ctx), **ctx)


def _fit_one_page(template: str, content: dict, steps: list[dict], kind: str,
                  style: str = styles.DEFAULT_STYLE) -> tuple[bytes, int, dict]:
    """The first (roomiest) step that fits on one page, found by halving: every step is tighter than the one before,
    so a full page takes 4-5 renders instead of up to 17. Returns (pdf, pages, the content limits that step applied —
    empty when nothing was hidden)."""
    def attempt(i: int) -> tuple[bytes, int, dict]:
        sp = {**_ALL, **steps[i]}
        pdf, pages = _html_to_pdf(_render(template, doc=content, s=styles.get(style), **sp))
        return pdf, pages, {k: sp[k] for k in _LIMITS if sp[k] != _ALL[k]}

    best = attempt(0)
    if best[1] == 1:
        return best
    lo, hi, best = 1, len(steps) - 1, None
    while lo < hi:
        mid = (lo + hi) // 2
        got = attempt(mid)
        if got[1] == 1:
            hi, best = mid, got
        else:
            lo = mid + 1
    best = best or attempt(hi)
    if best[1] > 1:
        log.warning(f"{kind}_multi_page", pages=best[1])
    return best


def _resume_steps(content: dict) -> list[dict]:
    return [*SHRINK_PROFILES, *({**SHRINK_PROFILES[-1], **t} for t in _trim_steps(content))]


def render_resume_fit(content: dict, style: str = styles.DEFAULT_STYLE) -> tuple[bytes, int, dict]:
    """One page, always: shrink typography first, then hide the lowest-relevance items. The third value says what was
    hidden ({"max_bullets_per_exp": 2, ...}) so the editor can show it."""
    return _fit_one_page("resume.html", content, _resume_steps(content), "resume", style)


def render_resume(content: dict, style: str = styles.DEFAULT_STYLE) -> tuple[bytes, int]:
    pdf, pages, _ = render_resume_fit(content, style)
    return pdf, pages


def render_cv(content: dict, style: str = styles.DEFAULT_STYLE) -> tuple[bytes, int]:
    """A CV keeps everything and may run to more pages. It gets the roomy layout; only when it is just over one page
    are two slightly tighter layouts tried to bring it onto one. Content is never cut, and type never gets small."""
    st = styles.get(style)
    roomy = {**_ALL, **_CV_LAYOUT}
    pdf, pages = _html_to_pdf(_render("cv.html", doc=content, s=st, **roomy))
    if pages == 2:
        for sp in SHRINK_PROFILES[1:3]:
            tight, n = _html_to_pdf(_render("cv.html", doc=content, s=st, **{**_ALL, **sp}))
            if n == 1:
                return tight, 1
    return pdf, pages


def render_cover_letter(content: dict, header: dict, style: str = styles.DEFAULT_STYLE) -> tuple[bytes, int]:
    return _html_to_pdf(_render("cover_letter.html", doc=content, header=header, s=styles.get(style), **{**_ALL, **_CV_LAYOUT}))


def render_document(kind: str, content: dict, header: dict, style: str) -> tuple[bytes, int]:
    """Any document kind in any style (the style id is checked against the table, never used as a path)."""
    if kind == "resume":
        return render_resume(content, style)
    if kind == "cv":
        return render_cv(content, style)
    return render_cover_letter(content, header, style)
