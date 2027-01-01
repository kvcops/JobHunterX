# ATS resumes, CVs and cover letters in JobHunterX

What each document is for, how facts are checked, the five styles and the AI editor.

[← Back to the JobHunterX README](../README.md)

## Resume vs CV vs cover letter

They are three different documents — JobHunterX makes all three, and Auto-apply checks for them before it starts.

| | 📄 **Resume** | 📚 **CV** | ✉️ **Cover letter** |
|---|---|---|---|
| For | One job | Your whole career | One job |
| Length | **One page** (text shrinks first, then the least relevant points are trimmed) | Kept to **one page when possible** (roomy layout first, then tighter) | Under 300 words |
| What's in it | The points that matter most for *this* job | Every role, project, education, certificates, achievements | Links your real experience to what the job asks for |
| Code | `generation/resume.py` | `generation/cv.py` | `generation/cover_letter.py` |

🔗 **Links stay where they belong:** when your resume PDF is read, every link is kept together with the text on it
("Code", "Live demo", "Verify") and the lines around it. So a project keeps its GitHub *and* demo links, a certificate
keeps its credential link, and blog / Kaggle-style profiles go to the header. In the resume and CV they show up as small
clickable labels next to the right project or entry — nothing extra, no long raw URLs. You can edit them in Profile.

✅ **Nothing invented:** every AI-written line is fact-checked (`generation/evidence.py`). A new number, tool, employer
or claim that isn't in your profile is rejected and your own words are kept.

🎨 Each document can be shown and downloaded in 5 ATS-safe styles, and reworded through a small chat — see
[Resume styles & the AI editor](#resume-styles--the-ai-editor).

## Resume styles & the AI editor

**Styles** change how a document looks, never what it says. Every style is **ATS-safe by construction**: one column, real
selectable text in a built-in font, standard section titles, no icons, images, tables-as-layout tricks or text on dark
backgrounds. Open any resume, CV or cover letter and pick one:

| Style | Look |
|:--|:--|
| **Classic** *(default)* | The original: black headings with a thin rule, name left, contact right |
| **Professional** | Navy name and capital section titles, centred header with a fine navy rule |
| **Harvard** | Serif type, all black, centred — the traditional academic / finance format |
| **Modern** | Left-aligned, one blue accent under the header and each section title |
| **Slate** | Quiet slate capitals over a hairline; calm and compact |

(Documents saved with the retired ids *elegant, minimal, bold, emerald, ats* open in the closest current style.)

* ⚡ **Instant:** the preview switches with CSS alone (≈ 50 ms, no server call). The server re-renders the saved PDF in the
  background a moment after you stop clicking, so the stored file (and Auto-apply's attachment) matches.
* ⬇️ **Download any style:** *Download PDF* gets the style you are looking at (`GET /api/documents/{id}/pdf?style=…`, rendered
  once and cached). Every style still fits the one-page rules; the same fact-checked content feeds all of them.
* 🧱 Code: `generation/styles.py` (the table; unknown ids fall back to Classic and can never reach a template path),
  `templates/_base.css.j2`, live preview rules `.paper[data-style=…]` in `web/styles.css`.

**Edit with AI** is a small chat docked beside the preview. Ask in your own words — *"make the summary shorter"*, *"put
FAISS first"*, *"remove the weakest project"*.

* 🧠 **Gemini 3.5 Flash Lite or Kilo's free models**, with thinking switched off (chain `editor`, `config/models.py`).
* 🩹 **It cannot break your document.** The model never rewrites it. It returns a few small named operations (rewrite a
  bullet, reorder a skill group, remove a project…). Each is checked against a whitelist and index ranges, **fact-checked**
  (no new numbers, tools, employers or links that appear nowhere in your profile, your document or your message), and applied
  to a *copy* that must still validate as a document. A failed operation is dropped and shown with the reason.
* 🔒 **Never touched by chat:** contact details, links, dates, company names, degrees — there is no operation for them.
* ✋ **You decide.** Nothing is saved by the chat. Accepted edits appear in the preview with a *snap* effect — the old text
  disintegrates, the new text assembles (turned off by *Reduced motion*). Then **Save changes** keeps them (normal validated
  save, PDF re-rendered) or **Undo last** takes them back.
* 🛡️ Protected like every AI endpoint: login in prod mode, CSRF/origin guard, input caps (600 characters, 300 KB documents),
  rate limits (10 a minute, 80 an hour per user), and untrusted-text rules in the prompt. Code: `generation/chat_edit.py`,
  `POST /api/documents/{id}/chat`, UI `web/js/views/docchat.js`.
