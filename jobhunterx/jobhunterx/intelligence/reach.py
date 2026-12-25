"""
Reach — the chance that a real person actually reads this application.

Fit answers "am I right for this job?". Reach answers "will anyone see me?".
In the Indian market a public LinkedIn / Naukri / Indeed post gets hundreds
to thousands of applicants within days, so a perfectly fitting early-career
candidate is usually filtered out unread. Reach rewards the opposite
situations: a fresh post on the employer's own board, a small or
lesser-known company, a direct email route, a company known to hire
1–3 year engineers.

Every signal carries plain-language evidence. Nothing is guessed: an
applicant count is used only when the page itself shows one.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse

from jobhunterx.discovery import watchlist
from jobhunterx.domain.candidate import CandidateSnapshot
from jobhunterx.domain.job import JobPosting
from jobhunterx.domain.match import Reach, ReachSignal, ScamCheck

# Public boards where one post collects a crowd. Seeing a job here is fine for
# discovery; applying here is usually a lottery.
CROWDED_BOARDS = {
    "linkedin.com": "LinkedIn", "naukri.com": "Naukri", "indeed.com": "Indeed", "indeed.co.in": "Indeed",
    "glassdoor.co.in": "Glassdoor", "glassdoor.com": "Glassdoor", "foundit.in": "Foundit", "monsterindia.com": "Foundit",
    "shine.com": "Shine", "timesjobs.com": "TimesJobs", "apna.co": "Apna", "freshersworld.com": "Freshersworld",
    "internshala.com": "Internshala", "hirist.tech": "Hirist", "hirist.com": "Hirist",
}
# Platforms where recruiters shortlist from a smaller pool — better than mass boards.
CURATED_BOARDS = {
    "instahyre.com": "Instahyre", "cutshort.io": "Cutshort", "wellfound.com": "Wellfound", "angel.co": "Wellfound",
    "workatastartup.com": "YC Work at a Startup", "ycombinator.com": "YC Work at a Startup",
}

_APPLICANTS = re.compile(r"(?:over\s+)?(\d[\d,]*)\+?\s+(?:applicants|applications|people\s+(?:have\s+)?applied)", re.I)
_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_EMAIL_CONTEXT = re.compile(r"send|email|e-mail|mail|share|forward|resume|cv|apply|application|reach", re.I)
_EMAIL_SKIP = re.compile(r"^(no-?reply|privacy|legal|support|help|info|press|media|abuse|security|accommodations?)@", re.I)
_IMMEDIATE = re.compile(r"immediate\s+joiners?|join\s+immediately|joining\s+immediately|immediate\s+joining"
                        r"|(?:join|joining|notice(?:\s+period)?)\s+(?:of\s+|within\s+|upto\s+|up\s+to\s+|less\s+than\s+|<\s*)?(\d{1,2})\s*days", re.I)


def _host(url: str) -> str:
    h = (urlparse(url or "").hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def _board_of(job: JobPosting, table: dict[str, str]) -> Optional[str]:
    for s in job.sources or []:
        h = _host(s.url)
        for dom, name in table.items():
            if h == dom or h.endswith("." + dom):
                return name
    h = _host(job.apply_url or job.canonical_url)
    for dom, name in table.items():
        if h == dom or h.endswith("." + dom):
            return name
    return None


def application_email(job: JobPosting) -> Optional[str]:
    """An email the posting itself asks applications to be sent to (never guessed)."""
    text = job.description or ""
    for m in _EMAIL.finditer(text):
        addr = m.group(0).rstrip(".")
        if _EMAIL_SKIP.match(addr):
            continue
        window = text[max(0, m.start() - 120): m.start()]
        if _EMAIL_CONTEXT.search(window):
            return addr
    return None


def _early(snapshot: Optional[CandidateSnapshot]) -> bool:
    if snapshot is None:
        return False
    from jobhunterx.intelligence.matching import early_career
    return early_career(snapshot)


def assess_reach(job: JobPosting, snapshot: Optional[CandidateSnapshot] = None,
                 now: Optional[datetime] = None, *, scam: Optional[ScamCheck] = None, floor: bool = False) -> Reach:
    now = now or datetime.now(timezone.utc)
    signals: list[ReachSignal] = []

    def add(key: str, points: int, text: str) -> None:
        signals.append(ReachSignal(key=key, points=points, detail=text))

    # 1. Freshness — the first few days decide who gets read.
    posted = job.posted_at
    if posted:
        hours = max(0.0, (now - posted).total_seconds() / 3600)
        days = hours / 24
        if hours <= 36:
            add("fresh", 30, "Posted in the last day or so — you can be among the first applicants.")
        elif days <= 3:
            add("fresh", 22, f"Posted {days:.0f} days ago — still early.")
        elif days <= 7:
            add("fresh", 10, f"Posted {days:.0f} days ago — the crowd is arriving.")
        elif days <= 14:
            add("fresh", 0, f"Posted {days:.0f} days ago.")
        elif days <= 30:
            add("fresh", -10, f"Posted {days:.0f} days ago — most shortlists are already made.")
        else:
            add("fresh", -20, f"Posted {days:.0f} days ago — very likely already shortlisted or filled.")
    else:
        add("fresh", -3, "Posting date not shown — cannot tell how early you are.")

    # 2. Channel — where the application lands.
    crowded = _board_of(job, CROWDED_BOARDS)
    curated = _board_of(job, CURATED_BOARDS)
    first_party = bool(job.primary_source and job.primary_source.first_party)
    if first_party:
        add("channel", 15, "On the employer's own careers board — applications go straight to their recruiters.")
    elif curated:
        add("channel", 6, f"On {curated} — recruiters shortlist from a smaller pool there.")
    elif crowded:
        add("channel", -22, f"Public {crowded} listing — these usually collect hundreds to thousands of applicants. "
                            "Find the same role on the company's careers page or get a referral.")
    else:
        add("channel", 0, "Company or third-party page — crowd size unknown.")

    # 3. Visible applicant count (only when the page shows one).
    m = _APPLICANTS.search(job.description or "")
    if m:
        n = int(m.group(1).replace(",", ""))
        if n >= 200:
            add("applicants", -20, f"The page shows {n}+ applicants already.")
        elif n >= 50:
            add("applicants", -10, f"The page shows {n} applicants already.")
        else:
            add("applicants", 8, f"The page shows only {n} applicants so far.")

    # 4. Direct email route.
    email = application_email(job)
    if email:
        add("email", 12, f"The posting asks for applications at {email} — a person reads that inbox.")

    # 5. Notice period: Indian startups often want immediate joiners.
    notice = snapshot.notice_period_days if snapshot else None
    im = _IMMEDIATE.search(job.description or "")
    early_candidate = _early(snapshot)
    risky = bool(scam and scam.level in ("high", "critical"))
    if im and notice:
        limit = int(im.group(1)) if im.group(1) else 0
        if limit < notice:
            want = "immediate joiners" if not im.group(1) else f"joining within {limit} days"
            add("notice", -15, f"Asks for {want}; your notice is {notice} days — likely filtered on this.")
    elif im and not notice and early_candidate and not risky:
        # About 27% of Indian postings want people within 15 days, but only ~14% of candidates can join that fast
        # (foundit Hiring Urgency Index, 2026). A fresher with no notice period is in the scarce group.
        add("notice", 12, "Wants someone who can join soon — you can join immediately, and most applicants can't. "
                          "Say so in the first line of your application.")

    # 6. Company — researched watchlist data, or a mass recruiter.
    company = watchlist.find(job)
    mass = job.employer_kind == "it_services_bulk"          # as the AI read the posting
    if floor:
        add("company", 0, f"Safety net: {job.company} hires freshers in volume through national tests and off-campus "
                          "drives — the official hiring portal and test dates matter more than this posting.")
    elif mass:
        add("company", -25, f"{job.company} is a mass-recruitment IT services firm — huge applicant volume, little product AI work.")
    elif company:
        comp = {"low": 12, "medium": 4, "high": -6, "very_high": -14}.get(company.competition, 0)
        crowd = {"low": "a lesser-known company — fewer people apply",
                 "medium": "moderate competition", "high": "a well-known name — many apply",
                 "very_high": "a famous brand — very heavy competition"}.get(company.competition, "")
        if crowd:
            add("company", comp, f"{company.name}: {crowd}.")
        early = {"yes": 8, "some": 3, "rare": -8}.get(company.hires_early_career)
        if early is not None:
            add("early_career", early, {"yes": "Known to hire engineers with 1–3 years.",
                                        "some": "Sometimes hires engineers with 1–3 years.",
                                        "rare": "Rarely hires engineers under 3 years."}[company.hires_early_career])
        if company.verdict == "caution" and company.red_flags:
            add("company_flags", -4, "Watch out: " + "; ".join(company.red_flags[:2]))
    if early_candidate and not mass and not (company and company.hires_early_career):
        # Not researched by hand: read the employer's own recent postings instead (the daily India copy of employer boards).
        from jobhunterx.discovery import ats_index
        stats = ats_index.fresher_reachability(job.company or "")
        if stats:
            entry, total = stats
            if entry >= 3:
                add("early_career", 8, f"{job.company} posted {entry} entry-level openings in India in the last 90 days — "
                                       "it does hire early-career people.")
            elif entry:
                add("early_career", 3, f"{job.company} posted {entry} entry-level opening(s) in India in the last 90 days.")
            elif total >= 10:
                add("early_career", -6, f"None of {job.company}'s {total} recent Indian postings were entry-level.")
    if early_candidate and not mass and not floor and job.company:
        from jobhunterx.discovery import ats_index
        openings = ats_index.heavy_recruiter(job.company)
        if openings:
            add("volume", -12, f"{job.company} has more open jobs in India than almost any other employer ({openings} in 90 days) — "
                               "look for a referral before applying cold.")
    if not mass and job.company:
        from jobhunterx.discovery import funding
        raised = funding.lookup(job.company)
        if raised:
            add("funded", 6, f"{job.company} raised {raised['amount']} (news of {raised['date']}) — newly funded teams hire, "
                             "often before posting on the big boards.")
    if risky:
        add("scam", -30, "Scam signals in this posting — see the warning before you share anything.")

    score = max(0, min(100, 50 + sum(s.points for s in signals)))
    if mass and not floor:
        score = min(score, 25)          # a fresh post doesn't change who reads a bulk-hiring pipeline
    level = "high" if score >= 70 else "medium" if score >= 45 else "low"
    best = sorted([s for s in signals if s.points > 0], key=lambda s: -s.points)
    worst = sorted([s for s in signals if s.points < 0], key=lambda s: s.points)
    headline = (worst[0].detail if level == "low" and worst else best[0].detail if best else
                worst[0].detail if worst else "Not enough information to judge how crowded this is.")
    return Reach(score=score, level=level, headline=headline[:220], signals=signals,
                 application_email=email or "", watchlist_company=company.name if company else "",
                 company_verdict=company.verdict if company else "")
