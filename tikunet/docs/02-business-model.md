# Stages 2–3: Business model and architecture

## Offer

**תיקונט (Tikunet): from a website address to a repair quote the client can approve.** For Israeli web freelancers and small studios.

| | Free scan | Paid project |
|---|---|---|
| Pages | 1 | Up to 10 |
| Findings | Score, counts, 3 in full | All, with fix guidance and code |
| Branded client report | No | Yes, no Tikunet branding |
| Itemised quote with online approval | No | Yes |
| Accessibility statement draft | No | Yes |
| Re-scans, before/after | No | 5 within 90 days |

## Prices (one-time, no subscription)

| Pack | Price | Per site |
|---|---|---|
| 1 project | ₪119 | ₪119 |
| 5 projects | ₪449 | ₪90 |
| 15 projects | ₪990 | ₪66 |

Reasoning: just above the ₪99 owner report because it includes the quote workflow, and well under one hour-and-a-half of repair work. Prices live in `src/catalog.ts`.

**Path to ₪5,000:** 12 five-packs (₪5,388), or 6 five-packs + 2 fifteen-packs + 4 singles (₪5,150). This is arithmetic, not a forecast.

## Costs

Hosting, database and email start on free tiers, so fixed cost can be ₪0. Payment processing is about 1% plus a possible monthly fee (Grow is reported at ₪29–69/month). A domain, if bought, is a separate approval. AI is optional.

## Architecture

One Node 22 / TypeScript service, server-rendered so pages are fast and accessible.

```
Browser ─► Express 5 (public site, customer area, admin)
              ├─ Postgres (Neon) — or embedded PGlite for local use and tests
              ├─ Scan worker: Chromium + axe-core, one at a time
              │     └─ all traffic through an egress proxy that blocks private networks
              ├─ Operator: scheduled reports, reminders, drafts, clean-up
              └─ Optional: Claude or Gemini, Brevo email, signed payment webhook
GitHub Actions ─► /cron/tick (keeps the free host working) and nightly encrypted backup
```

Decisions:

- **Separate folder.** Forkcast, already in this repository, is untouched.
- **Paid means verified.** An order becomes paid only through an admin who checked the bank account, or a signed webhook whose reference and amount match exactly.
- **AI proposes, people decide.** Outreach and marketing drafts wait for approval. Nothing in the system sends outreach.
