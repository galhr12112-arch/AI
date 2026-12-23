# בתוקף (Betokef)

Checks suppliers' insurance and tax certificates against a company's own requirements, writes the supplier an exact correction list, and chases renewals. Hebrew first, for Israeli companies with dozens to hundreds of suppliers.

- Start here: [docs/LAUNCH.md](docs/LAUNCH.md) (מה צריך כדי לעלות לאוויר)
- [docs/BUSINESS_PLAN.md](docs/BUSINESS_PLAN.md), [docs/RESEARCH.md](docs/RESEARCH.md)

## Run

Node 22.18+ and PostgreSQL 16. No build step.

    npm ci
    cp .env.example .env    # DATABASE_URL and a 32+ character APP_SECRET are enough for development
    npm run dev

Tests erase schemas inside a database whose name contains `test` (`TEST_DATABASE_URL`):

    npm run typecheck && npm test && npm run e2e    # e2e also needs Playwright with Chromium

## How it stays correct

- **Documents.** An AI reading counts only when every date, amount and code is found in the PDF's own text, or when two independent readings of a scan agree. Otherwise a person confirms it. Pass or fail is decided by plain code (`src/domain/rules.ts`), never by the AI.
- **Payments.** `settle()` in `src/services/billing.ts` is the only path to "paid". It needs evidence and the exact amount. Browser redirects and webhooks only trigger a server-to-server check.
- **Operations.** `src/services/ops.ts` plans reminders, billing, the daily report, self-repair and error diagnosis. `/admin/launch` shows what is really configured.

## Limits

Deploys for $0 on Render Free + Neon Free (`render.yaml`, steps in docs/LAUNCH.md).

Runs as one instance: rate limits are in memory. Files are stored encrypted in PostgreSQL, so the database backup plus `APP_SECRET` is the whole backup.
