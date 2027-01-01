# Job sources, Deep Search and verification

Where jobs come from, how each source is trusted, and how postings are checked as open.

[← Back to the JobHunterX README](../README.md)

## Job Sources & Verification

| Source | Trust | How it is used |
|--------|-------|----------------|
| **Employer ATS APIs** — Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable, **Workday** (most GCCs), **Oracle Recruiting** (JPMorgan and other large employers — filtered to India on the board itself), **Keka** (many Indian product companies) | First-party, **verified** | Structured postings; re-verified live by job id (a closed job disappears from the board / returns 404) |
| **ATS index** — a daily India copy of open postings on ~28,000 employers' own boards (open-source *job-board-aggregator* data, CC BY-NC 4.0) | First-party, **verified** live | Answers a search instantly, then each hit is re-checked on the employer's board; boards with Indian postings are remembered and polled directly |
| **LinkedIn** | **Never shown** | LinkedIn postings are left out: a job is kept only when it can be opened on the employer's own site (a merged duplicate opens that page instead). LinkedIn search results aren't read. The old public-feed source (`ENABLE_LINKEDIN_SOURCE`) is off by default and, even when on, is only used to find the same role on the employer's board |
| **Companies you watch yourself** (Company Scout) | Recipe from the company's real careers site | A browser agent learns once how to list one company's jobs; after that it is checked in seconds with no browser and no AI |
| **Company watchlist** — 130 researched Hyderabad / Bengaluru / remote-India employers | Researched, sources linked | Their boards are read on every search and every 4 hours in the background; the research card is shown on each of their jobs |
| **schema.org JobPosting** on a page | Verified when the hiring organisation's site is the page's site; otherwise inferred | Title, company, location, dates, `validThrough`, remote eligibility, salary |
| **Other pages** (job boards, aggregators) | Unverified | Text only; if the page links to a supported ATS posting, that posting is used instead |
| **Adzuna** — optional, off until you add `ADZUNA_API_KEY=app_id:app_key` | Aggregated, **inferred** | Each role is first looked up on the employer's own board (first-party wins); staffing agencies are dropped. Code: `discovery/job_apis.py` |
| **Hacker News** — optional, **off by default** (`ENABLE_HN_SOURCE=true`) | Community post, **inferred** | YC startups' job posts + monthly "Who is hiring?"; only India / your cities / India-friendly remote roles in your field are kept; the hiring email is passed to the Connector |
| **YC Work at a Startup** — **off by default** (`ENABLE_YC_SOURCE=true`; YC's terms forbid automated collection) | Job board, **verified** title and minimum experience | Public ycombinator.com/jobs pages for India, your city and remote; US-only remote roles and listings older than 120 days dropped; the job page adds the description, the hiring founder and the company site. Code: `discovery/community.py` |
| **r/developersIndia "Who's hiring?"** — on by default (`ENABLE_REDDIT_SOURCE`), no key | Community post, **inferred** | Top-level comments of the monthly megathread, read from their fixed template (company, link, location, role, experience, pay); questions and other countries skipped. Public JSON with RSS fallback; Reddit refuses some cloud addresses and rate-limits, so it may give nothing on a server |
| **Founder hiring posts** — on by default (`ENABLE_FOUNDER_POSTS`) | Search result, **inferred** | "We're hiring" posts on X found through your web search providers only. JobHunterX never opens or logs in to X; the post's date is read from its id and posts older than 60 days dropped. Free search engines rarely surface fresh posts, so expect few |
| **Funding news** — on by default (`ENABLE_FUNDING_SIGNALS`), no key | News headline | Inc42, Entrackr, YourStory and Google News RSS, refreshed at most every 6 hours, kept 6 months. Used to rank, not as job postings. Code: `discovery/funding.py` |
| **Web search** — TinyFish → Tavily → Exa → Brave → **Deep Search** (free) → DuckDuckGo | Leads only | Never shown as jobs until resolved by one of the above |

### Deep Search — good results without any search key

Paid search APIs like Tavily and Exa do three things one free scraper does not: they ask several indexes, they read the
pages, and they rank by meaning. **Deep Search** (`tools/deep_search.py`) does the same with free parts, then does what
a general search API cannot: it turns what it finds into open postings on the employer's own job board.

1. **Understand the query** — role words, places (Hyderabad, Bengaluru… with their other names) and modifiers like
   "fresher" or "2 years" are told apart.
2. **Ask many engines, three ways** — the query goes to Bing, Yandex, Google and Brave (through Mullvad's proxies),
   Yahoo and DuckDuckGo, plus two rewrites: one aimed at ATS job pages (Greenhouse, Lever, Ashby, Workday, Keka) and one
   at company careers pages. A failing engine rests for 10 minutes, and a slow one gets 3 seconds once most have answered.
3. **Merge and sort the junk out** — reciprocal-rank fusion combines the lists. Each result is classified as a single
   posting, an aggregator's single job, a careers page, a *list* of jobs ("3,000+ jobs in…"), a salary page, someone's
   portfolio or profile, or a blog / guide. Lists come after everything real; salary pages, profiles and guides are dropped.
4. **Check it is still open** — each ATS posting is checked against the employer's own API: closed jobs are removed,
   and the real location and posting date replace the search snippet's guess. Jobs outside the searched place sink.
5. **Find the company's own board** — company names are read from aggregator posts ("Acme hiring AI Engineer…") and
   careers sites, matched against the researched watchlist or probed on Greenhouse / Lever / Ashby, and matching roles in
   your city are pulled straight from that board. What it learns about each company's board is remembered for a week.
6. **Open the pages** — the best careers pages are mined for job links, and the page's own job data (`JobPosting`:
   date posted, valid through, location) is read; expired postings sink, fresh ones rise ("2 days ago" beats "3 months").
7. **Rank by meaning** — the AI scores the top 30 for "one open posting that matches the role and place". It drops
   clear misfits when enough good results remain, and is skipped after 12 s so a slow model never holds the search up.

On four India queries (AI Engineer Hyderabad, ML Engineer Bengaluru, DevOps Hyderabad, Data Analyst fresher Bengaluru),
the old version returned 7 single postings, none on an employer's own board, and 31 aggregator pages out of 57 results.
This version returns 28 single postings, 21 on employer boards, and 4 aggregator pages out of 60.

Search queries now run 3 at a time, so a full search finishes much faster than one by one.

### Smart search (the default)

Measured on the same India job queries (Oct 2026), Deep Search returned the most single job postings (16 of 30) and the
fewest job-board list pages; the keyed APIs mostly returned Naukri / LinkedIn / Indeed result pages (Exa: 19 of 30).
So **Smart** runs **Deep Search and one keyed provider together for every query** (keyed ones rotate so their free
credits are shared), merges the two lists, keeps at most 3 results per site, and lets the AI rank the combined list once.
With no keys it is simply Deep Search. *Fallback*, *Spread* and *Combine* are still in **Settings → Web search**.

After search, the pipeline keeps only what is worth your time:

1. **Skip job lists before reading them** — results titled "84 Linux jobs in Hyderabad" or "(426 open roles)" are lists,
   not jobs; results that name only a foreign place are skipped too.
2. **Location check for every posting** — web-search postings get the same "is this in your places (or remote from
   India)?" check as company-board jobs. "Remote · Belgium" means remote *in Belgium*.
3. **AI shortlist** — one quick AI call scores every posting 0–3 for *is this the candidate's field and level?* (not
   shared words like "Engineer"), so the deep analysis is spent on the right 60 jobs.
4. **Fair skill check** — skills named in your experience text count, everyday tools implied by a broader skill count as
   related (Linux → SSH, sudo, systemd, Ubuntu…), and a long "mandatory" tool list only rules a job out when most of it
   is missing. A short, explicit must-have still does.
5. **Skills under other names, and new ones** — for every job skill that doesn't match by name, the AI decides whether
   you already have it under another name (*same*: "Generative AI" for someone doing LLM / RAG work, "Vector databases"
   for FAISS) or have real related experience (*related*: CrewAI or Google ADK for LangGraph, A2A for MCP), and names
   the skill of yours behind it. If the model finds no link — often because a tool is newer than the model — the app
   reads a short description of it on the web and asks again. Every answer is remembered on disk
   (`intelligence/skill_links.py`), so a relationship is learned once and reused for every job and later search.

On a 12-year Linux / HPC infrastructure profile in Hyderabad this took a search from **5 to 22 recommended jobs**, all in
India (JPMorgan, Notion, Freshworks, HighRadius, S&P Global…), where before most web results were in the US or Europe.

Search providers are tried in priority order (primary first, DuckDuckGo last) with zero-spend protection
(`tools/zero_spend.py`) and a usage ledger. All fetching of untrusted URLs goes through an SSRF-safe client
(`discovery/net.py`: public addresses only, checked on every redirect, size and time limits).
