# Integrating the growth views (coach, interview prep, market)

The backend is fully wired (`api/routes_growth.py`, registered in `api/main.py`). The frontend views are new,
self-contained files that were deliberately **not** hooked into the shell, because `app.js`, `index.html`,
`jobdetail.js` and `state/store.js` are being refactored elsewhere. Apply the steps below once that lands.
All paths are relative to `jobhunterx/jobhunterx/web/`.

## New files

| File | Exports |
|---|---|
| `js/lib/api_growth.js` | `growthApi`, `lpa`, `pct`, `jobIdFromHash`, `readProgress`, `saveProgress` |
| `js/views/coach.js` | `CoachView` |
| `js/views/interview.js` | `InterviewView`, `InterviewPrepButton` |
| `js/views/market.js` | `MarketView` |
| `css/growth.css` | styles for all three (uses the tokens from `styles.css`) |

The views import `Button, Badge, PageHead, EmptyState, ErrorBox, Notice, Skeleton` from `js/components/ui.js`
and `html, useEffect, useState` from `js/lib/preact.js`. If the ui.js refactor renames or moves any of those,
update the three import lines.

## 1. `index.html` — stylesheet

After the existing `<link rel="stylesheet" href="/styles.css" />`:

```html
<link rel="stylesheet" href="/css/growth.css" />
```

## 2. `js/app.js` — imports

```js
import { CoachView } from './views/coach.js';
import { InterviewView } from './views/interview.js';
import { MarketView } from './views/market.js';
```

## 3. `js/app.js` — routes (`VIEWS`)

```js
const VIEWS = {
  /* …existing… */
  coach: CoachView, interview: InterviewView, market: MarketView,
};
```

Routes: `#/coach`, `#/market`, `#/interview/:jobId`.

`InterviewView` takes an optional `jobId` prop and otherwise reads it from the hash (`#/interview/<id>`), so it works
without router changes. To pass it from the store instead, add to `parseHash` in `js/state/store.js`:

```js
if (page === 'interview' && parts[1]) route.jobId = parts[1];
```

and render it as `<${View} key=${page + (route.jobId || '')} jobId=${route.jobId} />` (the key makes switching jobs
remount the view).

## 4. `js/app.js` — sidebar (`NAV_GROUPS`)

Add a group after "Workflow" (icons that exist in `ui.js`: `spark`, `chart`):

```js
{ label: 'Grow', items: [
  { page: 'coach', label: 'Proof of work', icon: 'spark' },
  { page: 'market', label: 'Market', icon: 'chart' },
] },
```

Interview prep has no sidebar entry: it is reached per job (step 5).

## 5. `js/views/jobdetail.js` — the "Prepare for the interview" button

```js
import { InterviewPrepButton } from './interview.js';
```

In the job header's `<div class="action-bar">`, after the `Re-score` button:

```js
<${InterviewPrepButton} jobId=${jobId} />
```

It renders a plain link to `#/interview/<jobId>` (nothing when `jobId` is empty).

## API (for reference)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/coach` | `{analysis, plans}` — deterministic, no AI call |
| POST | `/api/coach/plan` | body `{focus?: string[]}`; AI chain `reasoning`; 409 when there are no gaps, 502 when the AI fails |
| POST | `/api/coach/plan/{plan_id}/complete` | body `{repo_url, demo_url?, metrics_text?, description?}`; adds a project to the profile |
| POST | `/api/interview/{job_id}/pack?refresh=` | AI chain `tailoring`; cached per (job, profile version) |
| POST | `/api/interview/{job_id}/answer` | body `{question, answer}`; AI chain `reasoning`; stored |
| GET | `/api/interview/{job_id}` | `{job, company_format, pack, pack_outdated, attempts, weakest_topics}` |
| GET | `/api/market` | deterministic; sample sizes everywhere; groups with n < 3 hidden |
