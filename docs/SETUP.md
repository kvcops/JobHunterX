# Install, configure and host JobHunterX

One-command setup, manual steps, troubleshooting, multi-user hosting and settings.

[← Back to the JobHunterX README](../README.md)

## Quickstart

### One command (recommended)

Get the code, then run **one** command. It does everything for you:
installs `uv`, makes the virtual environment, installs all packages (~30 seconds),
creates the settings file, starts the app and opens it in your browser.

```bash
git clone https://github.com/kvcops/jobhunterx.git
cd jobhunterx
```

| Your computer | Run this |
|:--|:--|
| **Windows** | `powershell -ExecutionPolicy Bypass -File start.ps1` &nbsp;— or just **double-click `start.bat`** |
| **macOS / Linux** | `bash start.sh` |

The first screen asks for a **free AI key** and shows where to get it. That's it. 🎉

**Next time:** run the same command (or double-click `start.bat` again). It skips the setup and just starts the app.
**Stop the app:** press `Ctrl + C` in that window.

### What you need

- 🌐 **Internet** for the first setup
- 🌐 **Google Chrome**, used by Auto-apply
- 🔑 **One free AI key** — Google AI Studio is the easiest ([get it here](https://aistudio.google.com/apikey))

You don't need to install Python yourself — `uv` downloads Python 3.11 if it's missing.

<details>
<summary><b>Prefer doing it by hand? Step-by-step commands</b></summary>
<br/>

#### ① Get the code

```bash
git clone https://github.com/kvcops/jobhunterx.git
cd jobhunterx
```

#### ② Install `uv` (a fast installer)

`uv` installs everything in about 30 seconds. Plain `pip` can take a very long time here.

**Windows (PowerShell):**

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

**macOS / Linux:**

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Close the terminal and open a new one, then check it works: `uv --version`

> Can't run the installer? `pip install uv` works too.

#### ③ Make a virtual environment (venv)

A venv is a private folder for this project's packages, so they don't mix with other projects.

```bash
uv venv --python 3.11
```

This creates a `.venv` folder. If Python 3.11 is missing, `uv` downloads it.

Now **turn the venv on** (do this every time you open a new terminal):

| System | Command |
|:--|:--|
| Windows (PowerShell) | `.venv\Scripts\Activate.ps1` |
| Windows (Command Prompt) | `.venv\Scripts\activate.bat` |
| macOS / Linux | `source .venv/bin/activate` |

You will see `(.venv)` at the start of the line when it is on.

> PowerShell says "running scripts is disabled"? Run this once, then try again:
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

#### ④ Install the packages

```bash
uv pip install -r requirements.txt
```

All versions are fixed on purpose, so this finishes in seconds instead of hours.

#### ⑤ Add your AI key

**Easy way:** skip this step. When you start the app, the first screen asks for your keys,
shows where to get each one for free, tests it, and saves it for you. Or press **Start free** to use
Kilo's free models with no key at all (they may use your prompts for training — see the privacy note above).

**Or do it by hand:** copy the example file and paste your key after the `=` sign.

```bash
# Windows
copy jobhunterx\.env.example jobhunterx\.env
# macOS / Linux
cp jobhunterx/.env.example jobhunterx/.env
```

```env
GOOGLE_API_KEY=paste-your-key-here     # free — start with this one
NVIDIA_API_KEY=                        # optional — 40 requests/min, fast small models
GROQ_API_KEY=                          # optional — makes it faster
MISTRAL_API_KEY=                       # optional — backup
```

> [!TIP]
> **Free keys:** [Google AI Studio](https://aistudio.google.com/apikey) · [NVIDIA NIM](https://build.nvidia.com/settings/api-keys) · [Groq](https://console.groq.com/keys) · [Mistral](https://console.mistral.ai/api-keys). No key at all? Kilo's free models work out of the box.
> One key is enough. Two or three make searches much faster, because each free plan allows only a few calls per minute.

#### ⑥ Start

```bash
cd jobhunterx
python -m jobhunterx.api.main
```

<div align="center">

### Open **[http://127.0.0.1:9000](http://127.0.0.1:9000)** and start hunting.

</div>

**Next time**, you only need: open a terminal in the project folder → turn the venv on (step ③) → `cd jobhunterx` → `python -m jobhunterx.api.main`.

> **Stop the app:** press `Ctrl + C` in the terminal.

</details>

### If something goes wrong

| Problem | Fix |
|:--|:--|
| Resume upload keeps loading | No real AI key. Restart the app — the first screen asks for one. Keys like `your_gemini_api_key` don't count. |
| `pip install` takes forever | Use `uv pip install -r requirements.txt` (step ④). |
| `uv` not found | Close and reopen the terminal after installing it, or use `pip install uv`. |
| `No module named jobhunterx` | Run the start command from inside the inner `jobhunterx` folder (`cd jobhunterx`), with the venv on. |
| Port 9000 is busy | Set `PORT=9001` in `jobhunterx/.env` and open `http://127.0.0.1:9001`. |
| Auto-apply can't open a browser | Install [Google Chrome](https://www.google.com/chrome/). |
| Searches are slow | Add a second free AI key (Groq). Free plans allow only a few calls per minute each. |

### Running it on a server for several people (`APP_ENV=prod`)

Leave `APP_ENV` empty and the app works as it always did: one person, no login. Set these in `jobhunterx/.env` to turn on logins:

```env
APP_ENV=prod
HOST=0.0.0.0
ADMIN_USERNAME=admin
ADMIN_PASSWORD=a-long-password
SECRET_KEY=a-long-random-text      # encrypts users' saved keys; keep it the same
# CORS_ORIGINS=https://your-site.example   # only if the UI is served from another address
```

* Everything (pages, API, live updates) needs a login first. The API docs (`/docs`) are switched off.
* The admin adds people on the **Users** page (reset a password, block sign-in, delete a user and their data).
* Every user sees only their own profiles, jobs and documents, and adds their own free AI keys. The free shared
  models (Kilo, LLM7) stay with the admin, because their limits count per server address.
* Logging out ends the session on the server and clears what the browser kept for the app.
* How many searches run at once follows the free memory and CPUs (also inside a 512 MB container). The rest wait in a queue.
* `GET /healthz` answers without a login, for the host's health check.
* People can create their own account on `/signup` (`ALLOW_SIGNUP`); they bring their own AI keys, and Auto-apply runs only in their own Browser Use cloud browser.
* Cookies are `HttpOnly`, `SameSite=strict`, `Secure` over https; HTTPS redirect + HSTS are on by default; `CORS_ORIGINS` is closed unless set.

### Handy settings (`.env` or Settings page)

| Setting | Default | What it means |
|:--|:--|:--|
| `ASSET_CDN` | `auto` | Load three.js (the 3D office) from free CDNs (jsDelivr → esm.sh) on a server, local copy as fallback. Preact and htm are always local. `off` = local only |
| `APPLY_WITH_COVER_LETTER` | `true` | Write and attach a cover letter when applying |
| `APPLY_WITH_CV` | `true` | Write and attach your CV when a form asks for one |
| `BROWSER_MAX_STEPS` | `40` | Most steps per Auto-apply run |
| `BROWSER_STEP_DELAY_S` | `3` | Pause between agent steps (seconds) |
| `BROWSER_SHOW_WINDOW` | `false` | Also open a real Chrome window (debugging only) |
| `MAX_JOBS_PER_SEARCH` | see `.env.example` | How many jobs one search analyses |
| `MODEL_LIMITS_JSON` | — | Override any model's free-tier limits |
| `ADZUNA_API_KEY` | — | Optional Adzuna jobs, `app_id:app_key` |
| `ENABLE_HN_SOURCE` | `false` | Optional Hacker News jobs |
| `ENABLE_YC_SOURCE` · `ENABLE_REDDIT_SOURCE` · `ENABLE_FOUNDER_POSTS` | `false` · `true` · `true` | YC startup jobs, r/developersIndia hiring thread, founder hiring posts |
| `ENABLE_FUNDING_SIGNALS` · `ENABLE_DOMAIN_AGE_CHECK` | `true` | Funding news (ranking + Recently funded) and the website-age scam check |
| `ENABLE_LINKEDIN_SOURCE` | `false` | LinkedIn public feed (only to find roles on employer boards; LinkedIn postings are never shown) |
