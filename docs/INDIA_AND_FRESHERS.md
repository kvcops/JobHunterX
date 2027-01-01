# How JobHunterX works for Indian job seekers and freshers

Watchlist, experience bands, LPA salaries, notice periods, scam checks and the fresher safety net.

[← Back to the JobHunterX README](../README.md)

## Built for Indian job seekers

JobHunterX is made for people like this: **1–3 years of experience, living in South India
(Hyderabad / Bengaluru first), who can't move North or abroad for a job.**

**The real problem it solves:** a public LinkedIn / Naukri / Indeed post now gets hundreds to thousands
of applicants within days. Recruiters read the first few dozen and filter on years, current company and
notice period. With 1–2 years of experience you are filtered out unread — your skills never reach a human.
So "apply to more jobs" does not work. **Being seen early, on the right channel, does.**

| What it does | Why it helps |
|:--|:--|
| 🏢 **Company watchlist** — 130 researched companies in Hyderabad, Bengaluru and remote-India (AI startups, product companies, GCCs) | Each one has: what real AI work happens there, whether it hires 1–3 year engineers, AmbitionBox / Glassdoor ratings, what employees say, red flags (layoffs, bad reviews), how crowded applying is |
| ⏱️ **Checks their own job boards every 4 hours** while the app is open | New roles land in the **New** tab within hours — you apply among the first, not as applicant #1,500 |
| 📡 **Chance-to-be-seen score** next to every fit score | A fresh post on the company's site = good chance. A 3-week-old LinkedIn post with 300 applicants = low chance. You see this before you spend time |
| 🚫 **Mass IT-services recruiters are excluded** (TCS, Infosys, Wipro, HCL, Cognizant, Accenture…) | Bulk hiring, huge crowds, little real product AI work — marked "Not a fit" with the reason |
| 💰 **Indian salaries understood** — "12–18 LPA", "₹12L", "1.2 Cr", per month | Your minimum CTC is checked properly (type `14` in the salary box and it means 14 LPA) |
| ⏳ **Notice period aware** | "Immediate joiners only" posts are flagged when your notice is 45+ days |
| 🌍 **India only** | Jobs outside your country are dropped before scoring, so they never push out Indian roles |

### Made for 0–2 years: reachable jobs, a safety net, honest results

Recruiters' résumé databases (Naukri Resdex, LinkedIn Recruiter) filter by years, so a fresher is rarely *found* — but a
person reading a direct application or a referral treats "1–3 years" as a preference. JobHunterX reads postings that way
(details and sources: [`docs/research/freshers-getting-shortlisted.md`](../jobhunterx/docs/research/freshers-getting-shortlisted.md)):

| What changed | Why |
|:--|:--|
| **Experience bands instead of a hard cap** (under ~3 years): *within reach* · *apply directly or with a referral* · *stretch, referral preferred* · *out of range*. Experience is counted the way recruiters' systems count it (dated internships included) and shown to you | "1–3 years" roles used to be marked "Not a fit" for freshers |
| **Safety-net tab**: large IT-services fresher programmes (national tests, off-campus drives) in their own tab, not mixed into your main list. Switch in Settings → Search tuning | They run the biggest fresher intake; hiding them helped nobody |
| **Immediate-joiner boost**: with no notice period, "immediate joiner" posts rank up | ~27% of postings want joining within 15 days, only ~14% of candidates can |
| **Employer reachability from data**: an employer's own entry-level postings in the last 90 days (daily India copy of employer boards) raise or lower the chance to be seen | No hand-made "fresher-friendly" company list |
| **Scam filter**: fees / UPI, per-task payouts, WhatsApp-only contact, ID or OTP requests, "no interview" offers… critical hits are never recommended | Fake jobs target freshers hardest |
| **Referral pack** in the Connector: the job link and ID, three lines the referrer can paste, one proof link from your profile | Referral portals work per job ID |
| **Results**: log how you applied (own site, referral, note to the team…) and what happened; Tracker → Results shows interviews per 10 applications per route, next to the Indian base rate, and suggests a review after about 60 silent, well-matched applications | Learn what works *for you* |
| **Honest forms**: the browser agent never rounds experience up on knockout questions | An inflated answer gets caught at interview |
| **Startup and community sources** (no key): YC Work at a Startup (off by default; each role shows its own minimum experience — many say "new grads ok" — and the founder hiring), the r/developersIndia monthly "Who's hiring?" thread, and founders' "we're hiring" posts on X / LinkedIn found through your search providers | Small teams hire early-career people and often post nowhere else |
| **Recently funded**: startup funding headlines (Inc42, Entrackr, YourStory, Google News). Their openings in the employer-boards copy go first in a search, their jobs get a small "newly funded" reach signal, and Companies → Recently funded lists them with a Watch button | Teams that just raised hire next, before posting on the big boards |
| **Website age check**: the apply site's registration date from the public domain registry (RDAP). Under 30 days → warning, under 180 → caution, a new site plus another scam signal → never recommended | Fake job sites are usually weeks old |

Jobs scored before an update are re-scored automatically (no AI calls) the next time you open the job list.

> [!NOTE]
> The watchlist covers **Hyderabad, Bengaluru and remote-India** today. More South Indian cities (Chennai, Kochi,
> Coimbatore, Vizag…) come next. The research lives in `jobhunterx/jobhunterx/watchlist/companies.json`.
