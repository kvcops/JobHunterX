# JobHunterX screenshot tour

Every step from resume upload to tracked application, with real screenshots.

[← Back to the JobHunterX README](../README.md)

## The whole journey

Everything happens in this order. 👇

```mermaid
flowchart LR
    K(["🔑 Free AI key<br/><sub>first screen</sub>"]) --> A(["📄 Upload resume<br/><sub>once</sub>"])
    A --> B["🙋 Check what<br/>we understood"]
    B --> C["🎯 Your goals<br/><sub>titles · cities · remote · CTC</sub>"]
    C --> D["🔎 Search + watchlist<br/><sub>real live progress</sub>"]
    D --> E["⭐ Pick a job<br/><sub>see why it fits</sub>"]
    E --> F["📝 Documents<br/><sub>resume · letter · CV</sub>"]
    F --> G["🤖 Auto-apply<br/><sub>live in the app</sub>"]
    G -->|"CAPTCHA / login"| H["🙌 You take over"]
    H -->|"give back"| G
    G --> I(["🎉 Applied!<br/><sub>tracked for you</sub>"])

    classDef start fill:#EE6B33,stroke:#c4501d,color:#fff,stroke-width:2px;
    classDef step fill:#fff7f2,stroke:#EE6B33,color:#1f1f24,stroke-width:1.5px;
    classDef agent fill:#1f1f24,stroke:#1f1f24,color:#fff,stroke-width:2px;
    classDef you fill:#fde9b8,stroke:#c4860f,color:#1f1f24,stroke-width:1.5px;
    classDef done fill:#2f9a68,stroke:#21754f,color:#fff,stroke-width:2px;
    class K,A start; class B,C,D,E,F step; class G agent; class H you; class I done;
```

| Step | What you do | What JobHunterX does |
|:--:|:--|:--|
| 0️⃣ | Paste one free AI key — or press **Start free** | The first screen links to Google AI Studio / NVIDIA / Groq / Mistral, tests the key and saves it. **Start free** uses Kilo's free models with no key |
| 1️⃣ | Upload your resume PDF | Reads it in the background (with live progress) and builds your profile |
| 2️⃣ | Check "how we see you" | Shows total experience, **with and without internships**, every role, contact and location |
| 3️⃣ | Add goals | Many job titles, many cities, remote / hybrid / relocation, current & expected CTC, notice period |
| 4️⃣ | Press **Search now** | Finds postings (web + your watchlist companies' own boards), checks they are real and open, reads each one, scores fit **and** chance to be seen — live |
| ⏱️ | Nothing — it runs by itself | Every 4 hours it checks the watchlist companies again; new matches appear in the **New** tab |
| 5️⃣ | Open a job | Explains the score (what fits, what's missing, what's unknown), the chance a person reads your application, and what the company is like |
| 5️⃣b | Open **Documents** | Pick a **style** (5 ATS-safe looks, instant preview, PDF in that style) and use **Edit with AI** to reword — the AI proposes small fact-checked edits you keep or undo |
| 6️⃣ | Press **Auto-apply** | Checks your documents → writes the missing ones → opens the browser agent **inside the app** |
| 7️⃣ | Watch (or take over) | The agent fills the form; you can stop, take over, continue or finish it yourself |
| 8️⃣ | Relax 😌 | The job moves to **Applied** in your tracker |
| 🔁 | Open **Today** each day | Follow-ups, referral asks and interview prep come to you in order; paste any recruiter reply to update the status |
| 🌱 | Use **Proof of work**, **Interview** and **Market** | Build the one project that unlocks the most jobs, practise for each interview, and see what pays |

## A tour, step by step

<div align="center">

#### 0 · First run: one free AI key
<img src="../assets/ui_setup_keys.png" alt="Free AI key setup" width="90%"/>
<br/><sub><i>No key yet? Press <b>Start free</b> to use Kilo's free models right away, or get a free key: the screen shows where, tests it with one call and saves it to <code>.env</code>. Placeholder values never count as a key.</i></sub>
<br/><br/>

#### 1 · Who's searching?
<img src="../assets/ui_picker.png" alt="Profile picker" width="90%"/>
<br/><sub><i>Several people (or personas) can use one install — each profile keeps its own resume, matches, tracker and documents.</i></sub>
<br/><br/>

#### 2 · Upload your resume — only once
<img src="../assets/ui_onboarding.png" alt="One-time onboarding" width="90%"/>
<br/><sub><i>A short 5-step setup: resume → about you → goals → pay & availability → first search. Reload any time; it remembers where you were.</i></sub>
<br/><br/>

#### 3 · "Here's how we see you"
<img src="../assets/ui_onboarding_review.png" alt="What we understood" width="90%"/>
<br/><sub><i>Experience is calculated from your dates — total, professional only, and internships — so the numbers are never guessed.</i></sub>
<br/><br/>

#### 4 · Search, live
<img src="../assets/ui_live_progress.png" alt="Live search" width="90%"/>
<br/><sub><i>Real progress only: the bar and the text move with real counts the server reports — "Web searches: 7 of 15", "Company job boards: 21 of 33", "Jobs analysed: 3 of 20 · reading 'AI Engineer' at …". Nothing is estimated from time.</i></sub>
<br/><br/>

#### 5 · Why this score?
<img src="../assets/ui_match.png" alt="Why this score" width="90%"/>
<br/><sub><i>Click a job and it opens beside the list: hard requirements, the weighted score, requirements, verification and the application kit.</i></sub>
<br/><br/>

#### 5b · Chance to be seen + what the company is like
<img src="../assets/ui_reach.png" alt="Chance to be seen" width="70%"/>
<br/><sub><i>Every signal is listed with its points: how fresh the post is, which channel it is on, applicant counts (only when the page shows one), email routes, notice period, competition — plus the researched company card.</i></sub>
<br/><br/>

#### 5c · Companies to watch
<img src="../assets/ui_companies.png" alt="Companies to watch" width="90%"/>
<br/><sub><i>The researched watchlist for your cities: verdict, competition, early-career hiring, ratings, red flags. "Check for new roles now" shows the check live, step by step.</i></sub>
<br/><br/>

#### 6 · Honest documents
<img src="../assets/ui_documents.png" alt="Documents" width="90%"/>
<br/><sub><i>Every AI edit is fact-checked against your profile. Click any text on the page to edit it — the toolbar adds bold, italic, links and lines, with undo — and it always stays one page. "What changed" shows each AI edit — accepted or rejected, and why.</i></sub>
<br/><br/>

#### 6b · Resume, CV and cover letter for any job
<img src="../assets/ui_custom_resume.png" alt="Documents for any job" width="90%"/>
<br/><sub><i>Found a job somewhere else? Paste its description or a link to the posting and pick what you need — resume, CV, cover letter, or all three, written at the same time. Only skills written in your own resume are used; skills the job asks for that you don't have are listed for you, never added.</i></sub>
<br/><br/>

#### 6c · One or two columns
<img src="../assets/ui_resume_two_column.png" alt="Two-column resume" width="90%"/>
<br/><sub><i>Switch layouts in one click: skills and education on the side, experience in the main column. The PDF matches what you see.</i></sub>
<br/><br/>

#### 7 · Auto-apply: documents first
<img src="../assets/ui_apply_kit.png" alt="Getting documents ready" width="90%"/>
<br/><sub><i>Before the browser opens, the kit is checked: resume (one page), cover letter and CV. Anything missing is written right then.</i></sub>
<br/><br/>

#### 8 · Auto-apply: watch it work, live
<img src="../assets/ui_browser.png" alt="Live browser agent" width="90%"/>
<br/><sub><i>No extra Chrome window — the browser is streamed into the app. Every step is listed in plain words, with what was clicked and typed.</i></sub>
<br/><br/>

#### 8b · Apply to any job link
<img src="../assets/ui_apply_link.png" alt="Apply to any job link" width="90%"/>
<br/><sub><i>Paste the link to a job on the company's site: it is added to your tracker, your documents are written for it, and the agent applies — watch it or take over. The cloud browser keeps its own saved profile and uses your country, so job sites see a returning visitor and ask for CAPTCHAs far less often.</i></sub>
<br/><br/>

#### 9 · When it needs you
<img src="../assets/ui_apply_help.png" alt="Needs you" width="90%"/>
<br/><sub><i>CAPTCHA or login? Take over, click and type right in the view, then press Continue. Progress is saved, so nothing starts over.</i></sub>
<br/><br/>

#### 10 · Track everything
<img src="../assets/ui_tracker.png" alt="Tracker" width="90%"/>
<br/><sub><i>The whole journey in one stage bar, one-click "next stage", and the job beside the list — no sideways scrolling.</i></sub>
<br/><br/>

#### 11 · Your profile, your settings
<img src="../assets/ui_profile.png" alt="Profile" width="90%"/>
<br/><br/>
<img src="../assets/ui_settings.png" alt="Settings — AI providers" width="90%"/>
<br/><br/>
<img src="../assets/ui_settings_apply.png" alt="Settings — Auto-apply" width="90%"/>
<br/><sub><i>Turn providers on/off, add keys (loaded from <code>.env</code>), pick a model per task, choose which documents Auto-apply attaches.</i></sub>
<br/><br/>

#### 12 · Dark mode & phones
<img src="../assets/ui_dark.png" alt="Dark theme" width="90%"/>
<br/><br/>
<img src="../assets/ui_mobile.png" alt="Mobile" width="280"/>
<br/><sub><i>One click for dark mode. On phones the sidebar becomes a floating bottom bar.</i></sub>

</div>
