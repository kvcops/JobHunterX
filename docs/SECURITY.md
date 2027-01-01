# JobHunterX security

What protects logins, API keys, uploads, AI calls and web fetching.

[← Back to the JobHunterX README](../README.md)

## Security

| Area | What protects it |
|:--|:--|
| Login (prod mode) | Everything — pages, API, WebSockets, docs — sits behind a login gate; salted password hashes, server-side sessions, logout clears the session; admin can block or delete users |
| Cross-site attacks | Same-origin CORS by default, CSRF/`Origin` guard on every write, WebSocket origin check, `HttpOnly` + `SameSite=strict` cookies |
| Secrets | Users' own API keys are saved **encrypted** (`SECRET_KEY`); keys are masked in every response; `.env` is git-ignored; keys accepted only as `[A-Za-z0-9_.:-]` |
| Untrusted web content | SSRF-safe fetching (public addresses only, checked on every redirect, size and time limits); AI prompts treat job pages and uploads as data, never instructions |
| AI endpoints | Input length caps, document size cap (300 KB), per-user **rate limits** (e.g. chat editor 10/min · 80/h, style PDFs 20/min) with `Retry-After`, strict JSON-schema output, whitelisted edit operations |
| Generated text | Fact-checked against your profile; chat edits cannot touch contact details, links, dates, companies or degrees |
| Uploads | PDF only, size-limited, parsed in the background |
| Free shared pools | Kilo / LLM7 are IP-limited, so in prod mode only the admin uses them; users bring their own keys and have their own rate-limit slots |
| Paid-API accidents | `STRICT_ZERO_SPEND_PROTECTION` blocks any search call that could cost money; the optional job APIs are off until you opt in |

Found a problem? Open an issue — please don't post keys or resumes in it.
