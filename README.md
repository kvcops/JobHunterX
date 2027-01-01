<div align="center">

<a href="https://kvcops.github.io/JobHunterX/"><img src="assets/banner.png" alt="JobHunterX, a free open-source AI job search app that finds roles that genuinely fit you" width="100%"/></a>

# JobHunterX: free, open-source AI job search and auto-apply app

**Finds real openings on company job boards, explains how well each one fits, writes an honest ATS-friendly resume,
and applies while you watch. Built first for job seekers in India.**

[![Latest release](https://img.shields.io/github/v/release/kvcops/JobHunterX?style=flat-square&color=EE6B33&label=release)](https://github.com/kvcops/JobHunterX/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/kvcops/JobHunterX/total?style=flat-square&color=2f9a68)](https://github.com/kvcops/JobHunterX/releases)
[![Stars](https://img.shields.io/github/stars/kvcops/JobHunterX?style=flat-square&color=f5b301)](https://github.com/kvcops/JobHunterX/stargazers)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey?style=flat-square)](LICENSE.md)
![Windows, macOS, Linux](https://img.shields.io/badge/runs_on-Windows_·_macOS_·_Linux-1f1f24?style=flat-square)

[**⬇️ Download**](#download) · [**⚡ Run from source**](#run-from-source) · [**🌐 Website**](https://kvcops.github.io/JobHunterX/) · [**📸 Screenshots**](docs/TOUR.md) · [**❓ FAQ**](#faq)

<img src="assets/ui_match.png" alt="JobHunterX job list with an AI Engineer role in Hyderabad, its match score and the reasons behind the score" width="92%"/>

</div>

## What is JobHunterX?

JobHunterX is a free, MIT-licensed desktop app that runs your whole job search with AI. You upload your resume once. It
searches employers' own job boards (Greenhouse, Lever, Ashby, Workday, Keka and more), checks that each posting is real
and still open, and scores it twice: **how well it fits you**, and **how likely a person is to read your application**.
For the jobs you choose, it writes a one-page resume, a cover letter and a CV, then a browser agent fills in and
submits the form while you watch. You can stop it or take over at any moment.

It runs on your own computer, and it works with free AI plans or with no API key at all.

| | |
|:--|:--|
| **Price** | Free. No subscription, no JobHunterX account |
| **Platforms** | Windows 10/11, macOS 11+ (Apple Silicon), Linux x86-64, or from source with Python 3.11 |
| **Best for** | Freshers and people with 0–3 years of experience in India, mostly tech, data and AI roles |
| **Places covered best** | Hyderabad, Bengaluru and remote India |
| **AI providers** | Google Gemini, NVIDIA NIM, Groq, Mistral, and Kilo's free models (no key) |
| **Your data** | Stored in a local database. Resume and job text go to the AI provider you pick |
| **Licence** | MIT |

## What it does

| | Feature | What you get |
|:--:|:--|:--|
| 🔎 | **Search company job boards** | Reads Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable, Workday, Oracle Recruiting and Keka directly, plus web search. Every posting is checked as open |
| 🎯 | **Job matching that explains itself** | A 0–100 fit score with what matches, what is missing and why a job was rejected. Extra keywords can't lift a job that fails a hard check |
| 📡 | **Chance-to-be-seen score** | Uses posting age, channel, applicant count and notice period, so you know which applications are worth your time |
| 📝 | **ATS resume, CV and cover letter** | One-page tailored resume, letter under 300 words, full CV. Every AI-written line is checked against your profile |
| 🤖 | **Auto-apply with a live browser agent** | Fills and submits forms inside the app, one plain step at a time. You handle CAPTCHAs and logins, then hand it back |
| 🏢 | **Company watchlist** | 130 researched employers in Hyderabad, Bengaluru and remote India, checked every 4 hours while the app is open |
| ⚡ | **Today page** | One short list for the day: interviews to prepare, follow-ups due, people to message, fresh jobs to apply to |
| 🤝 | **Referrals** | Import your LinkedIn connections file and see who you know at each company |
| 🎤 | **Interview practice** | Likely questions from the job and your resume, with scored mock answers |
| ✨ | **Proof-of-work coach** | Finds the skills blocking the most jobs and plans a 2-week project around them |
| 📊 | **Tracker and results** | Six stages, plus interviews per 10 applications for each route you use |
| 🛡️ | **Scam filter** | Flags fees, UPI requests, WhatsApp-only contact and weeks-old websites |

## Built for job seekers in India

- **Freshers are not filtered out.** "1–3 years" roles are shown as *within reach*, *apply with a referral*, *stretch* or
  *out of range*. They are not hidden behind a hard experience cap.
- **Indian pay and notice periods are understood:** LPA, lakh, crore, current and expected CTC, "immediate joiners only".
- **Indian forms work:** college and university as separate fields, and phone numbers without a doubled +91.
- **Fresher programmes have their own tab.** Large IT-services drives stay out of your main list but are easy to find.
- **Jobs outside India are dropped** before scoring. Remote roles stay if they are open to India.

More: [how JobHunterX works for Indian job seekers](docs/INDIA_AND_FRESHERS.md) ·
[research on how freshers get shortlisted](jobhunterx/docs/research/freshers-getting-shortlisted.md)

## Download

These links always give the newest version, and the app offers its own updates.

| System | Download | First launch |
|:--|:--|:--|
| **Windows 10 / 11** | [**Installer (.exe)**](https://github.com/kvcops/JobHunterX/releases/latest/download/JobHunterX_windows_x64-setup.exe) · [.msi](https://github.com/kvcops/JobHunterX/releases/latest/download/JobHunterX_windows_x64.msi) | No admin rights needed. The app isn't code-signed yet, so Windows may warn you: **More info → Run anyway** |
| **macOS 11+ (Apple Silicon)** | [**Disk image (.dmg)**](https://github.com/kvcops/JobHunterX/releases/latest/download/JobHunterX_darwin_aarch64.dmg) | Drag to Applications, then right-click → **Open** (not notarized yet) |
| **Linux x86-64** | [**AppImage**](https://github.com/kvcops/JobHunterX/releases/latest/download/JobHunterX_linux_amd64.AppImage) · [.deb](https://github.com/kvcops/JobHunterX/releases/latest/download/JobHunterX_linux_amd64.deb) · [.rpm](https://github.com/kvcops/JobHunterX/releases/latest/download/JobHunterX_linux_x86_64.rpm) | AppImage: `chmod +x` it and run |

[All versions and release notes](https://github.com/kvcops/JobHunterX/releases?q=desktop&expanded=true). Only use the
"Run anyway" and "Open" steps for files from this repository's releases.

## Run from source

```bash
git clone https://github.com/kvcops/JobHunterX.git
cd JobHunterX
```

| Your computer | Start it |
|:--|:--|
| **Windows** | `powershell -ExecutionPolicy Bypass -File start.ps1`, or double-click `start.bat` |
| **macOS / Linux** | `bash start.sh` |

The script installs everything, including Python 3.11 if you don't have it, and opens the app at
`http://127.0.0.1:9000`. Auto-apply also needs Google Chrome.

On the first screen, paste one free AI key ([Google AI Studio](https://aistudio.google.com/apikey) is the easiest) or press
**Start free** to use Kilo's free models without a key. Manual steps, settings, troubleshooting and multi-user hosting are
in the [setup guide](docs/SETUP.md).

> [!WARNING]
> Kilo's free models may train on your prompts, and those prompts include your resume text. For more privacy, add any other
> free key and turn Kilo and LLM7 off in **Settings → AI providers**.

## How it works

```mermaid
flowchart LR
    A(["📄 Upload resume<br/><sub>once</sub>"]) --> B["🎯 Set goals<br/><sub>titles · cities · pay</sub>"]
    B --> C["🔎 Search<br/><sub>company boards + web</sub>"]
    C --> D["⭐ Pick a job<br/><sub>fit + chance to be seen</sub>"]
    D --> E["📝 Documents<br/><sub>resume · letter · CV</sub>"]
    E --> F["🤖 Auto-apply<br/><sub>live in the app</sub>"]
    F -->|"CAPTCHA / login"| G["🙌 You take over"]
    G -->|"give back"| F
    F --> H(["🎉 Applied<br/><sub>tracked for you</sub>"])

    classDef start fill:#EE6B33,stroke:#c4501d,color:#fff,stroke-width:2px;
    classDef step fill:#fff7f2,stroke:#EE6B33,color:#1f1f24,stroke-width:1.5px;
    classDef agent fill:#1f1f24,stroke:#1f1f24,color:#fff,stroke-width:2px;
    classDef you fill:#fde9b8,stroke:#c4860f,color:#1f1f24,stroke-width:1.5px;
    classDef done fill:#2f9a68,stroke:#21754f,color:#fff,stroke-width:2px;
    class A start; class B,C,D,E step; class F agent; class G you; class H done;
```

| Live search with real counts | Chance to be seen |
|:--:|:--:|
| <img src="assets/ui_live_progress.png" alt="AI job search running live across company job boards, with real progress counts" width="100%"/> | <img src="assets/ui_reach.png" alt="Chance-to-be-seen score with each signal and its reason" width="62%"/> |
| **Tailored one-page resume** | **Auto-apply you can take over** |
| <img src="assets/ui_documents.png" alt="ATS-friendly one-page resume in the JobHunterX document editor" width="100%"/> | <img src="assets/ui_browser.png" alt="AI browser agent filling a job application live inside JobHunterX" width="100%"/> |

[See the full screenshot tour](docs/TOUR.md)

## How it compares

| | Job alerts | Form-filling extension | Mass auto-apply bot | **JobHunterX** |
|:--|:--:|:--:|:--:|:--:|
| Finds jobs for you | ✅ | Sometimes | ✅ | ✅ |
| Checks the posting is still open | Rarely | ❌ | Rarely | ✅ |
| Explains why a job fits or doesn't | ❌ | Sometimes | Sometimes | ✅ |
| Estimates your chance of being read | ❌ | ❌ | ❌ | ✅ |
| Fills the application form | ❌ | ✅ | ✅ | ✅ |
| You choose each job you apply to | ✅ | ✅ | Often not | ✅ |
| Aims for | Awareness | Faster typing | Volume | **Fewer, better applications** |

This describes typical tools of each kind; individual products differ. For named alternatives, including when another
tool suits you better, see [AI job application tools compared](https://kvcops.github.io/JobHunterX/guides/ai-job-application-tools/).

**JobHunterX is probably not for you** if you want hundreds of applications sent unattended, if you are looking for work
outside India, or if you only need a resume template.

## FAQ

**Is JobHunterX really free?**
Yes. The app and its code are free under the MIT licence. It uses the free tiers of AI providers, which have their own
limits and can change.

**Can AI apply to jobs for me?**
Yes, for jobs you choose. Press **Auto-apply** and the agent fills and submits the form while you watch. Stop it first if
you want to check the answers yourself. You step in for CAPTCHAs,
logins and anything you want to answer yourself. It does not apply to jobs in bulk without you.

**Does it work for freshers in India?**
Yes, they are who it is built for. It reads experience ranges the way a recruiter would, keeps a separate tab for large
fresher programmes, and ranks immediate-joiner roles higher when you have no notice period.

**Will the resume pass an ATS?**
Every style uses real selectable text and standard section titles, with no images or icons, so applicant tracking systems
can read it. Keep the default single-column layout for the safest parsing. No tool can promise a shortlist.

**Does the AI invent skills or experience?**
It is built not to. A new number, tool or employer that isn't in your profile is rejected and your own words are kept.
Skills you lack are listed for you and never added. Still read every document before you send it.

**Does it scrape or automate LinkedIn or Naukri?**
Searching never logs in to either one. LinkedIn postings are never shown; the app looks for the same job on the employer's own
site. Web search can surface other job-board pages as leads, and those are marked unverified.

**Do I need an API key?**
No. **Start free** works without one. A free Google AI Studio, NVIDIA, Groq or Mistral key is more private, and two keys
make searches faster.

**Where is my data stored?**
In a local database on your computer. Resume and job text are sent to the AI provider you choose, web searches go to
search engines, and application details go to the employer's form.

**Does it guarantee interviews?**
No. It helps you apply earlier, to jobs that fit, with honest documents.

## Documentation

| Use it | Understand it | Build on it |
|:--|:--|:--|
| [Setup and settings](docs/SETUP.md) | [How matching works](docs/MATCHING.md) | [Architecture, API and tests](docs/ARCHITECTURE.md) |
| [Screenshot tour](docs/TOUR.md) | [Job sources and verification](docs/JOB_SOURCES.md) | [Full API contract](jobhunterx/docs/API.md) |
| [Auto-apply](docs/AUTO_APPLY.md) | [AI models and free limits](docs/AI_MODELS.md) | [Security](docs/SECURITY.md) |
| [Resumes, CVs and letters](docs/DOCUMENTS.md) | [India and freshers](docs/INDIA_AND_FRESHERS.md) | [What's new](docs/WHATS_NEW.md) |

**Guides:** [AI job search in India](https://kvcops.github.io/JobHunterX/guides/ai-job-search-india/) ·
[getting shortlisted as a fresher](https://kvcops.github.io/JobHunterX/guides/fresher-job-search-india/) ·
[how AI auto-apply works](https://kvcops.github.io/JobHunterX/guides/ai-auto-apply-jobs/) ·
[ATS-friendly resumes](https://kvcops.github.io/JobHunterX/guides/ats-friendly-resume/)

**Built with** Python, FastAPI, [browser-use](https://github.com/browser-use/browser-use), SQLite and Preact.

## Contributing

Bug reports, fixes and new ideas are welcome. [Open an issue](https://github.com/kvcops/JobHunterX/issues) or send a pull
request; the [architecture page](docs/ARCHITECTURE.md) shows where things live and how to run the tests. Good first
contributions: researched companies for Chennai, Kochi, Coimbatore or Vizag, in
[`companies.json`](jobhunterx/jobhunterx/watchlist/companies.json). Please never post API keys or resumes in an issue.

If JobHunterX helps your search, [star the repository](https://github.com/kvcops/JobHunterX) so other job seekers can find
it.

## License

[MIT](LICENSE.md). Third-party job data keeps its own terms; the ATS index uses *job-board-aggregator* data under CC BY-NC 4.0.
