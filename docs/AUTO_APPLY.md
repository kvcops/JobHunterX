# How the AI auto-apply agent works

What the browser agent does, how to stop it or take over, and how it handles Indian application forms.

[← Back to the JobHunterX README](../README.md)

## Auto-apply — the browser agent

Press **Auto-apply** on any job and three things happen, in this order:

```mermaid
flowchart TD
    S(["▶️ Auto-apply"]) --> K{"📂 Check the kit"}
    K -->|"resume missing?"| R["✍️ Write a one-page resume"]
    K -->|"cover letter missing?"| L["✍️ Write a cover letter"]
    K -->|"CV missing?"| V["✍️ Write the CV"]
    K -->|"all ready"| O
    R --> O
    L --> O
    V --> O
    O["🌐 Open a private browser<br/><sub>streamed into the app</sub>"] --> F["⌨️ Fill the form<br/><sub>step by step</sub>"]
    F -->|"submitted"| A(["🎉 Applied"])
    F -->|"CAPTCHA · login · code"| N["🙌 Needs you"]
    F -->|"⏹ you press Stop"| X["⏸ Stopped — progress saved"]
    N -->|"take over, then Continue"| F
    X -->|"Continue"| F

    classDef go fill:#EE6B33,stroke:#c4501d,color:#fff;
    classDef kit fill:#fff7f2,stroke:#EE6B33,color:#1f1f24;
    classDef run fill:#1f1f24,stroke:#1f1f24,color:#fff;
    classDef wait fill:#fde9b8,stroke:#c4860f,color:#1f1f24;
    classDef ok fill:#2f9a68,stroke:#21754f,color:#fff;
    class S go; class K,R,L,V kit; class O,F run; class N,X wait; class A ok;
```

| Button | What it does |
|:--|:--|
| ⏹ **Stop now** | Stops **at once** (it does not wait for the current step). The browser stays open and every step is saved. |
| ✋ **Take over** | Pauses the agent. Your clicks, scrolling and typing go straight to the page in the live view. |
| ▶️ **Give back to agent** | The agent carries on from exactly where you left it. |
| ▶️ **Continue** | After a stop, a CAPTCHA or even an app restart: starts again **from the last page**, knowing what was already done. |
| ✅ **I submitted it** | You finished it yourself — the job is marked **Applied**. |
| ✖️ **Close browser** | Closes the private browser. Your steps stay saved. |

**Why it feels calm and clean** ✨

- 🪟 **No separate Chrome window.** The page is streamed with Chrome's own screencast into the Auto-apply tab. (Want a real window for debugging? Settings → Auto-apply → *Also show a separate Chrome window*.)
- 🧾 **Readable steps.** Each step shows the goal in plain words ("Fill in email and phone") with small chips for what was done ("Type … into Email", "Upload Asha_Rao_Resume.pdf"). Repeats are counted (×2) instead of listed again.
- 🧵 **One owner for the browser.** The agent, the live view and your clicks all run on one dedicated browser thread, so they never fight over the connection (this fixed the old *"navigation timed out"* and *"duplicate response"* errors).
- 💾 **Saved state.** Status, the kit, every step and the last page are stored in the database — reload the app, restart it, or switch tabs and pick up right where you were.
- 🐢 **Polite pacing.** A small pause between steps looks human and keeps you inside free AI limits (`BROWSER_STEP_DELAY_S`).

**Forms Indian applications actually have** 🇮🇳

- ☑️ **Checkboxes that really tick.** Many sites hide the real checkbox and draw a styled one, so it never appears in the
  agent's element list. The agent has two actions for this: `set_checkbox` (by element) and `set_checkbox_by_text`
  (by the words next to the box — finds hidden boxes, ARIA switches and same-site frames). Both read the box's real
  state before and after, so a second click never unticks a consent box by accident.
- 🎓 **College ≠ university.** Your profile keeps the college you attended and its affiliating university separately
  (e.g. *CVR College of Engineering*, affiliated to *JNTU Hyderabad*). A "College" field gets the college, a
  "University" field the university. In a dropdown the agent first searches for your exact college name (and one short
  variant), and only picks "Other" and types it when it is truly not listed.
- 📞 **Phone numbers without double codes.** The agent gets your number split into country code (+91) and the number.
  If the form has a separate country-code picker or a "+91" prefix, it types only the 10 digits; a single plain field
  gets the full international number — never "+91 +91…".

<details>
<summary><b>🛡️ Stealth & safety details</b></summary>
<br/>

- 🍪 Persistent private profile (`data/browser_profile`) so cookies build trust over time
- 🖥️ Normal desktop user-agent, automation flags hidden
- 🧹 Old/zombie Chrome processes and stale lock files are cleaned before each launch
- 🔐 Passwords and one-time codes are shown as `••••` in the step log
- 🔑 Optional email OTP reader for verification codes (`EMAIL_*` settings)

</details>
