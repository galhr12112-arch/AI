# תיקונט (Tikunet)

A website address goes in; a list of accessibility faults in Hebrew and a priced, white-label repair quote come out. The client approves the quote by link. For web freelancers and small studios.

## Run locally

```
npm install
npx playwright-core install chromium     # once
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=a-long-password npm start
```

Open http://localhost:8790. Data is kept in `data/pg` unless `DATABASE_URL` is set. All settings are in `.env.example`.

## Test

```
npm run typecheck
npm test                 # unit and API tests; TEST_DATABASE_URL runs them on a real, EMPTY Postgres database
npm run test:e2e         # the customer journey in a browser, with accessibility checks of our own pages
```

## Deploy (Render and Neon)

1. Create a Neon project in Frankfurt and copy its connection string.
2. In Render choose New > Blueprint, pick this repository and set the blueprint path to `tikunet/render.yaml`. Fill in `DATABASE_URL`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` (long and unique). The other fields may stay empty.
3. Sign in at `/login`, then fill in `/admin/settings`. Nothing can be bought until the seller, contact and one payment method are there.
4. In GitHub, under Settings > Secrets and variables > Actions, add the variable `TIKUNET_URL` and the secret `TIKUNET_CRON_SECRET` (the value of `CRON_SECRET` in Render). Merge to the default branch: scheduled jobs run only from there.
5. Copy `BACKUP_KEY` to a safe place outside Render. Backups cannot be opened without it.

The free Render plan sleeps after 15 quiet minutes, so the first visit can take about a minute. The scheduled job wakes the service during the day.

## Backups

The nightly job keeps an encrypted copy for 30 days, and only when the repository is private. Otherwise download one from `/admin/log`. Restore into an empty database:

```
DATABASE_URL=... BACKUP_KEY=... npm run restore -- file.tkb
```

## Map

`src/scan` scanner and rules · `src/orders.ts` the only code that can mark an order paid · `src/operator.ts` unattended work · `src/routes` pages · `docs` research, business model, payments, acquisition
