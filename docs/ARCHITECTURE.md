# JobHunterX architecture, API and tests

Code layout, endpoint groups, test commands and the interface design.

[← Back to the JobHunterX README](../README.md)

## Architecture

```
jobhunterx/jobhunterx/
├── domain/          # 📦 Data contracts: profile, snapshot, job posting, match, document
├── intelligence/    # 🧠 Understanding + judgement (candidate, job, matching, reach, connect, skill links, policy)
├── discovery/       # 🔎 Search, ATS adapters (Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable, Workday,
│                    #    Oracle, Keka), ATS index, LinkedIn feed, Adzuna / Hacker News (job_apis.py), YC / Reddit / founder posts (community.py), funding.py, watchlist, recipes,
│                    #    page parsing, dedupe, validation, SSRF-safe fetch
├── tools/           # 🛠️ Deep Search, search providers + router, zero-spend guard, usage ledger, PDF rendering
├── watchlist/       # 🏢 companies.json — the researched company watchlist (Hyderabad, Bengaluru, remote India)
├── generation/      # 📝 Resume / CV / cover letter, fact-checking, styles.py, chat_edit.py (AI editor), PDF rendering
├── templates/       # 🧾 Jinja2 + xhtml2pdf templates shared by every style
├── services/        # 🧩 Orchestration: search runs, watchlist watcher, company monitors, jobs, documents, profiles,
│                    #    auto-apply kit, agents office, today, followups, inbox, referrals, coach, interview, market
├── agents/
│   ├── browser_agent.py   # 🤖 Auto-apply session: steps, stop / take over / continue / close
│   ├── browser_worker.py  # 🧵 One long-lived thread that owns the browser
│   ├── career_scout.py    # 🔭 Learns how to list one company's jobs from its real careers site
│   └── live_view.py       # 📺 Chrome screencast → the app, your clicks → the page
├── storage.py       # 💾 SQLite: jobs, documents, people, search runs, apply sessions (+ migrations)
├── db_health.py     # 🩺 Check, repair and back up the database on every start
├── auth.py          # 🔐 Login, sign-up, sessions, per-user encrypted keys (prod mode)
├── api/             # 🔌 FastAPI routes, WebSockets (/ws events, /ws/browser live view), rate limiting
├── config/          # ⚙️ Settings, model catalog & limits, LLM router, OpenAI-compatible client, app state
└── web/             # 🎨 Preact + htm UI, no build step: js/{actions,components/ui,views/{discover,world3d,other},lib,state}/,
                     #    styles/ (split CSS), css/loop.css + css/growth.css (new pages), lib/vendor.js (library loader)
```

* 🚀 **One command to run it:** `start.ps1` / `start.bat` (Windows) and `start.sh` (macOS / Linux) set up uv, the venv and packages, check that everything loads, start the app, and open the browser only once it answers.
* 🔁 **One search at a time**; every event carries its run id, so old results never leak into a new search. Background watchlist checks never interrupt a search you started.
* 📶 **Real progress only:** progress is streamed as real counts (`search.progress` events), never estimated from time.
* 💸 **Low AI cost:** profile understanding and job reading are cached, role-fit is batched, out-of-country jobs are dropped before any AI call, watchlist checks read only new postings (20 per check), and a provider whose key is rejected is skipped instead of retried.
* 🔒 **Secure by default:** same-origin CORS, CSRF guard, WebSocket origin checks, SSRF-safe fetching, upload limits, autoescaped templates.

## API Reference

The full contract (REST + WebSocket) is in [`jobhunterx/docs/API.md`](../jobhunterx/docs/API.md).

| Group | Endpoints |
|-------|-----------|
| 👤 Profile | `GET/PUT /api/profile`, `POST /api/profile/upload`, people: `GET/POST /api/people`, `POST /api/people/{id}/activate` |
| 🔑 Setup | `GET /api/setup` (which keys are set), `POST /api/setup/test-key` (one free call to check a key) |
| 🔎 Searches | `POST /api/searches`, `GET /api/searches/current`, `GET /api/searches/{id}`, `POST /api/searches/{id}/cancel` |
| 🏢 Watchlist | `GET /api/watchlist?scope=mine` or `scope=all`, `POST /api/watchlist/check` |
| 💼 Jobs | `GET /api/jobs` (each job carries `next_action` and `first_seen_at`; views incl. `fresh`, `safety_net`; sorts `chance` · `score` · `reach` · `recent`), `GET /api/jobs/{id}`, `PUT/DELETE /api/jobs/{id}/saved`, `PATCH /api/jobs/{id}`, `POST /api/jobs/{id}/verify`, `POST /api/jobs/{id}/rescore` |
| 📝 Documents | `POST /api/jobs/{id}/documents`, `POST /api/documents/cv`, `GET /api/documents`, `GET/PATCH /api/documents/{id}`, `GET /api/documents/{id}/pdf[?style=]` |
| 📈 Results | `PATCH /api/jobs/{id}` with `channel`, `human_path`, `event` · `GET /api/outcomes` (interviews per 10, per route, diagnosis) |
| 🎨 Styles & AI editor | `GET /api/document-styles`, `PATCH /api/documents/{id}/style`, `POST /api/documents/{id}/chat` (returns a proposal; nothing is saved) |
| 🤖 Auto-apply | `POST /api/jobs/{id}/apply`, `GET /api/apply/current`, `POST /api/apply/{job_id}/stop · take-over · release · continue · close · done`, `WS /ws/browser` |
| ⚡ Daily loop | `GET /api/today`, `GET/POST /api/applications/{id}/followup`, `POST /api/applications/{id}/followup/draft`, `POST /api/inbox/classify`, `POST /api/inbox/apply` |
| 🤝 Referrals | `GET/POST /api/referrals/contacts`, `PATCH/DELETE /api/referrals/contacts/{id}`, `POST /api/referrals/import` (LinkedIn CSV), `GET/POST /api/referrals/asks`, `PATCH/DELETE /api/referrals/asks/{id}`, `GET /api/referrals/paths/{job_id}` |
| 🌱 Grow | `GET /api/coach`, `POST /api/coach/plan`, `POST /api/coach/plan/{id}/complete`, `GET /api/interview/{job_id}`, `POST /api/interview/{job_id}/pack`, `POST /api/interview/{job_id}/answer`, `GET /api/market` |
| ⚙️ System | settings, providers, models, usage, database health / repair / backup, interventions, reset |
| 📡 Live events (`WS /ws`) | `search.run`, `search.progress` (real done / total per stage), `search.activity`, `search.job`, `watch.status`, `watch.done`, `job.updated`, `document.status`, `profile.upload`, `apply.session` |

## Testing

```bash
# with the venv on (see Quickstart)
cd jobhunterx
python -m pytest -q --ignore=tests/frontend      # fast: API, pipeline scenarios, parsers

uv pip install playwright                        # only needed for the browser UI tests
python -m pytest -q tests/frontend
```

* `tests/test_scenarios.py` — the full pipeline on a realistic candidate (fake network + fake AI, including made-up claims that must be rejected)
* `tests/test_api_v2.py` — API contract, errors, cancellation, CSRF / WebSocket / SSRF guards
* `tests/test_doc_styles_chat.py` — every style renders every document kind to a real PDF; the AI editor's checks (invented facts, links, bad indexes, reorder-only skills); style, download, size-limit and rate-limit endpoints
* `tests/test_job_apis.py` — Adzuna and Hacker News parsers and the merge (fake network)
* `tests/test_sources.py` — YC, r/developersIndia (real megathread sample), founder posts, funding headlines, website age (fake network)
* `tests/test_security.py`, `tests/test_zero_spend.py`, `tests/test_search_providers.py` — guards, search cost and providers
* `tests/frontend/test_ui.py` — Playwright against the real app

<br/>

## Design: fonts & themes

| | |
|:--|:--|
| 🔤 **Fonts** | **Geist** for text, **Instrument Serif** for the warm accent word in each heading, **Geist Mono** for links and numbers — all bundled, no CDN |
| 🎨 **Colours** | Warm off-white canvas with a soft pastel wash, white cards, black pill buttons, one orange accent |
| 🌙 **Themes** | Light and dark, one click in the sidebar (or Settings → Appearance) |
| 🎞️ **Motion** | Orbit loader, resume "scan" beam, springy tabs, count-up numbers, self-drawing score rings, live step log. Settings → Appearance → Motion: *Full · Reduced · Follow system* |
| 🧭 **No long scrolling** | Every screen fits the window: list ⇄ detail, library ⇄ preview, nav ⇄ settings — panes scroll on their own |
| ♿ **Accessible** | Keyboard friendly, focus-trapped dialogs, live regions for progress and toasts |
