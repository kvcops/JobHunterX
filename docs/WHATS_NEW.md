# What's new in JobHunterX

Recent features: the daily plan, referrals, interview practice and market insights.

[← Back to the JobHunterX README](../README.md)

## What's new

The app used to stop at "here are jobs, go apply". For a fresher or a 2-year developer that is not the hard part —
**getting replies and passing interviews is**. So JobHunterX is now a daily coach: one place that tells you what to do
today, who can refer you, what to build so recruiters reply, and how to prepare for the interview. Everything below is
**free and needs no new account or service** (no Telegram, no email bot, no paid API).

### The daily loop

| Feature | Where | What it does for you |
|:--|:--|:--|
| ⚡ **Today** (new home page) | `#/today` | One ranked list of what to do now: interviews to prep, follow-ups that are due, people to message, fresh roles to apply to. The plan for a day is up to 3 good applications and 1 message to a person, not a volume goal. A 5-step checklist gets a first-timer to the first application. Your numbers stand next to the honest base rate: in the best Indian test (2021-22), 1.7% of cold applications led to an interview call. |
| 🙋 **Who do you know here?** | Today | Up to 5 companies with a job that could fit you. *I know someone* saves the contact, the ask and a draft message in one step; *Nobody* gives you a search for your college's alumni and is not asked again. A saved contact shows up by itself when their company has a new fitting job. |
| 🔎 **A named person** | job drawer → *Reach a real person* | Reads the company's own about / team page (when its robots.txt allows it) and shows a name only with the exact words on that page. Nobody named there = it says so. No guessed emails or profile links. |
| 🧭 **Next step on every job** | Discover cards + job drawer | Each job gets one clear action: *Apply now*, *Get a referral first*, *Build proof first*, *Follow up*, *Prep interview* or *Skip*. Postings 45+ days old (not re-verified as live on the employer's own board) are marked **Skip — probably filled**. |
| 📬 **Paste a reply** | Today → "Got a reply?" | Paste a recruiter email or message. It is read **in the app**, matched to your application, and the status (rejected / interview / offer…) is updated. Nothing is sent anywhere. |
| ⏰ **Follow-ups** | Today + job drawer | The first follow-up is due 7 days after applying, a second one at least 5 days later, never a third. A short, honest draft is written for you to copy. |
| 🤝 **Referrals** | `#/referrals` | Keep alumni, ex-colleagues and friends; **import your LinkedIn `Connections.csv`** (LinkedIn → Settings → Data privacy → Get a copy of your data; newer files may leave out company, role and email). For each job it shows who you know at that company and tracks each ask: *to ask → asked → referred → interview*. |

### Grow

| Feature | Where | What it does for you |
|:--|:--|:--|
| ✨ **Proof of work coach** | `#/coach` | Reads **your own** target jobs and finds the missing skills that block the most of them ("prove AWS + Kubernetes → 7 more jobs fit"). Writes a 2-week project plan with a checklist; when done, the project goes into your profile with its link. |
| 🎤 **Interview prep** | job drawer → *Prepare for the interview* | A pack per job: likely technical questions from the job's own skills, "defend your resume" questions tied to your real claims, behavioural questions, questions to ask them, and a 5-day plan. Shows how that company interviews (DSA-heavy or not) when it is in the researched watchlist. |
| 🎯 **Mock practice** | Interview page | Type an answer, get a 1–5 score, what was good, what was missing and an outline of a strong answer. Your weakest topics are ranked so you know what to revise. |
| 📊 **Market insights** | `#/market` | Salary bands by title and experience, skills asked in jobs like yours, which skills pay more, who is hiring at your level (30 / 90 days), notice-period demand — counted from the postings your searches found, **with sample sizes everywhere** and nothing shown below 3 postings. |

### Fixes and upgrades

* 🔎 **Discover keeps your results.** Before, pressing *Search now* again switched the list to "this search only", so
  earlier results seemed to vanish. Now every job a search sees is remembered (a new `job_runs` table), the list stays
  on **All**, and jobs from the latest search get a **New this search** tag.
* 🌐 **Free CDN only for the 3D office, no keys.** Preact and htm always come from the app itself. three.js, which is much
  bigger, loads on a server from **jsDelivr**, then **esm.sh** (Cloudflare's network), then the app's own copy. On your
  own computer the local copy is used. `ASSET_CDN=off` turns CDNs off (strict CSP).
* 🎯 **Gemini Decision 2** runs on the same Google key as the other Gemini models, with its own free limits. It makes quick
  choices such as shortlisting; when it is not available, the usual AI models decide.
* 🗓️ **Older jobs step aside.** Fitting jobs older than 60 days (30 for early-career profiles) leave the recommended
  lists; they stay under **All**. The menu puts the everyday pages first and the occasional ones under **More**.
* 🤖 **AI models refreshed** (Gemini untouched): Kilo's free models are now `nemotron-3.5-lightning:free`,
  `nemotron-3-ultra-550b-a55b:free` and `meta/muse-ember-1.1:free`; LLM7 uses its `fast` / `default` selectors instead
  of fixed model names; NVIDIA and Groq models that were switched off (HTTP 410) are gone. A model that answers
  "end of life" is rested for 12 h instead of being retried, and LLM7's "retry in N seconds" is respected.
* 💬 **Better prompts** for every agent: clearer rules, no made-up numbers in resumes, answers checked against your
  real profile.
* 🧩 **Smaller, cleaner front end:** the big files (`world3d.js`, `actions.js`, `ui.js`, `discover.js`, `styles.css`)
  are split into folders (`views/world3d/`, `actions/`, `components/ui/`, `views/discover/`, `styles/`); the old file
  names still work as barrels.
* 📱 **Phones:** a bottom tab bar (Today · Discover · Documents · Tracker · More), labelled card layouts for wide tables,
  pages open at the top when you switch tabs, and better colour contrast (WCAG AA).

> ⚠️ **Updating a server:** restart the app after pulling (the **Deploy to VPS** workflow does this for you). If only the
> files change and the old process keeps running, the login page loses its styles (`/styles/*.css` is answered with the
> login page).
