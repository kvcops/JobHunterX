# Integrating the daily loop (frontend)

The backend is live as soon as this branch is merged (`api/routes_loop.py` is registered in `api/main.py`, and every job
payload from `GET /api/jobs` and `GET /api/jobs/{id}` now carries `next_action`). The frontend pieces are new files only;
these are the hooks to add to the files another change is refactoring
(`app.js`, `index.html`, `views/discover.js`, `views/jobdetail.js`).

New files:

| File | Exports |
|:--|:--|
| `web/js/lib/api_loop.js` | `loopApi`, `ASK_STATUSES`, `ASK_LABEL`, `RELATIONS`, `RELATION_LABEL`, `OUTCOME_KINDS`, `OUTCOME_LABEL`, `copyToClipboard` |
| `web/js/components/next_action.js` | `NextActionBadge({action})`, `NextActionPanel({job, onApply, onChanged})`, `ACTION_TONE`, `ACTION_ICON` |
| `web/js/views/today.js` | `TodayView` |
| `web/js/views/referrals.js` | `ReferralsView` |
| `web/css/loop.css` | styles for the above (uses the tokens from `styles.css`) |

The new modules import only `lib/preact.js`, `lib/api.js` (`request`), `lib/format.js` (`relTime`, `fmtDate`,
`safeUrl`) and `components/ui.js` (`Button`, `Badge`, `Icon`, `Notice`, `Spinner`, `PageHead`, `EmptyState`,
`ErrorBox`, `Skeleton`). If the refactor moves any of those, update the import lines at the top of the four files.

## 1. `web/index.html`

After the existing stylesheet line `<link rel="stylesheet" href="/styles.css" />` add:

```html
  <link rel="stylesheet" href="/css/loop.css" />
```

## 2. `web/js/app.js`

Imports (next to the other view imports):

```js
import { TodayView } from './views/today.js';
import { ReferralsView } from './views/referrals.js';
```

Sidebar — in `NAV_GROUPS`, `Workflow` group: put Today first (it is the daily home) and Referrals after Companies:

```js
    { page: 'today', label: 'Today', icon: 'bolt' },
    { page: 'profile', label: 'Profile', icon: 'user', step: 1 },
    { page: 'discover', label: 'Discover', icon: 'search', step: 2 },
    { page: 'companies', label: 'Companies', icon: 'layers' },
    { page: 'referrals', label: 'Referrals', icon: 'users' },
```

Routes — add to the `VIEWS` map (this makes `#/today` and `#/referrals` work; `state/store.js` `parseHash` already maps
`#/<page>` to `route.page`):

```js
  today: TodayView, referrals: ReferralsView,
```

Optional: make Today the landing page once a profile exists — wherever the app falls back to `'discover'`
(`parseHash`'s default page, the brand links `href="#/discover"`), use `'today'` instead.

## 3. `web/js/views/discover.js` — job cards

In `JobCardView`, import `NextActionBadge`:

```js
import { NextActionBadge } from '../components/next_action.js';
```

and put the chip first in the `<div class="job-facts">` row (before the verdict badge), so the card says what to do
before it says how well it fits:

```js
      <div class="job-facts">
        <${NextActionBadge} action=${job.next_action} />
        ${m ? html`<${Badge} tone=${VERDICT_TONE[m.verdict]}>…
```

The badge's tooltip is the reason; it shows the due time (e.g. "within 31 h") for fresh postings.

## 4. `web/js/views/jobdetail.js` — job detail

Import:

```js
import { NextActionPanel } from '../components/next_action.js';
```

In `JobDetail`, right after the `<div class="action-bar">…</div>` block (before the `needs_account` notice), add:

```js
      <${NextActionPanel} job=${job} onApply=${() => autoApply(jobId)}
        onChanged=${() => loadDetail(jobId, { silent: true })} />
```

`onApply` reuses the existing apply flow (`autoApply` from `actions.js`; for `needs_account` jobs pass
`() => window.open(job.apply_url, '_blank', 'noopener')` instead). `onChanged` reloads the job after a follow-up is
recorded. The panel's `build_proof` and `prep_interview` buttons link to `#/coach`; until a Coach page exists those links
fall back to Discover.

Live updates: recording a follow-up or a pasted-email outcome publishes the usual `job.updated` WebSocket event, so cards
already listening for it refresh on their own.

## Endpoints (for reference)

| Method | Path | What |
|:--|:--|:--|
| GET | `/api/today?limit=10` | ranked queue (`items`), `counters`, `fresh_apply_ids` |
| GET | `/api/applications/{job_id}/followup` | follow-up state (count, last_at, next_due_at, can_send) |
| POST | `/api/applications/{job_id}/followup/draft` | AI draft < 90 words, fact-checked, else template |
| POST | `/api/applications/{job_id}/followup` | record one (`{"force": true}` = already sent; never more than 2) |
| POST | `/api/inbox/classify` | `{text}` → kind, company, role, dates, candidate applications |
| POST | `/api/inbox/apply` | `{job_id, kind, interview_at?}` → records the outcome event |
| GET/POST | `/api/referrals/contacts` | list (q, company) / create |
| PATCH/DELETE | `/api/referrals/contacts/{contact_id}` | edit / delete (also deletes its asks) |
| POST | `/api/referrals/import` | multipart `file` = LinkedIn `Connections.csv` |
| GET/POST | `/api/referrals/asks` | list (status, job_id) / create (one per contact+job) |
| PATCH/DELETE | `/api/referrals/asks/{ask_id}` | `{status?, notes?, follow_up?}` (≤ 2 follow-ups) / delete |
| GET | `/api/referrals/paths/{job_id}?draft=saved|template|llm` | your contacts at that company + ask draft (connect.py) |
