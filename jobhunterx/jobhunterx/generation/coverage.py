"""
Which of the job's named skills a resume proves: on the page, only in the profile, or in neither.

Facts for the person to act on ("you have it, but the page doesn't say so"), never a score: no employer publishes one.
"""

from __future__ import annotations

from jobhunterx.domain.candidate import CandidateSnapshot, norm_term
from jobhunterx.domain.documents import CoverageItem, GeneratedDocument
from jobhunterx.domain.job import JobPosting
from jobhunterx.generation.richtext import plain
from jobhunterx.intelligence import decisions
from jobhunterx.intelligence.text import any_term_in_text

MAX_ITEMS = 30


async def requirements(job: JobPosting, snapshot: CandidateSnapshot, ptext: str, *, use_llm: bool = True) -> list[CoverageItem]:
    """The job's skills with every name the candidate's text may use for them. Where they stand is set by `refresh`."""
    req = job.requirements
    index = snapshot.skill_index()
    items = []
    for name in list(dict.fromkeys([*req.required_skills, *req.preferred_skills]))[:MAX_ITEMS]:
        forms = [name, *req.skill_aliases.get(name, [])]
        link = req.skill_links.get(name) or {}
        if link.get("relation") == "basic":      # Git, teamwork: nothing to prove on the page
            continue
        ev = next((index[norm_term(f)] for f in forms if norm_term(f) in index), None)
        if link.get("relation") == "same":
            ev = ev or index.get(norm_term(link.get("via", "")))
        if ev:
            forms += [ev.name, *ev.aliases]
        items.append(CoverageItem(name=name, required=name in req.required_skills, forms=list(dict.fromkeys(forms)),
                                  near=link.get("via", "") if link.get("relation") == "related" else ""))
    # A skill can be there under another name ("Vector databases" / FAISS). Ask before telling someone they lack it.
    open_items = [i for i in items if not i.near and not any_term_in_text(i.forms, ptext)]
    skills = {f"s{n}": s.name for n, s in enumerate(snapshot.skills[:40])}
    if use_llm and open_items and skills:
        ans = await decisions.decide(
            "requirement_match", "A job's requirements (R0, R1, …) and one candidate's skills.",
            "\n".join(f"R{n}: {i.name}" for n, i in enumerate(open_items)),
            {f"r{n}": decisions.pick(
                f"Which one of the candidate's skills is a direct example of requirement R{n}, or the same thing under another "
                "name, so that having the skill means having the requirement? A skill that is only used in the same field "
                "does not count.", {**skills, "none": "no skill in the list satisfies it"}) for n in range(len(open_items))}) or {}
        for n, i in enumerate(open_items):
            a = ans.get(f"r{n}") or {}
            if a.get("choice") in skills and a.get("confidence", 0) >= 0.6:
                i.forms.append(skills[a["choice"]])
    return items


def page_text(content: dict, fit: dict) -> str:
    """The words the one-page PDF really prints: what the fitter hid, and a project's own text behind its bullets, are out."""
    def cut(seq, key):
        return (seq or [])[:fit.get(key, 99)]

    out = [content.get("headline", ""), "" if fit.get("hide_summary") else content.get("summary", "")]
    for g in cut(content.get("skills"), "max_skill_groups"):
        out += [g.get("category", ""), *g.get("items", [])]
    for e in cut(content.get("experience"), "max_experience"):
        out += [e.get("role", ""), *cut(e.get("bullets"), "max_bullets_per_exp")]
    for p in cut(content.get("projects"), "max_projects"):
        out += [p.get("title", ""), *p.get("technologies", []),
                *(cut(p.get("bullets"), "max_bullets_per_project") or [p.get("description", "")])]
    for e in cut(content.get("education"), "max_education"):
        out += [e.get("degree", "")]
    for key, limit in (("certifications", "max_certs"), ("achievements", "max_achievements"),
                       ("competitions", "max_extras"), ("languages", "max_extras")):
        out += cut(content.get(key), limit)
    return plain("\n".join(x for x in out if x))


def refresh(doc: GeneratedDocument, ptext: str) -> None:
    """Set where each requirement stands, from the text now on the page (after generation and after every edit)."""
    prov, old = doc.provenance, doc.target
    if not prov.coverage and old.get("keywords"):            # a resume saved before the coverage report existed
        prov.coverage = [CoverageItem(name=k, forms=[k, *(old.get("aliases") or {}).get(k, [])]) for k in old["keywords"]]
    page = page_text(doc.content, doc.fit) if prov.coverage else ""
    for i in prov.coverage:
        i.status = "page" if any_term_in_text(i.forms, page) else "profile" if any_term_in_text(i.forms, ptext) else "missing"
