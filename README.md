# Forkcast

**Snap it. Fix it. See where it's heading.**

Forkcast is an AI calorie tracker built as a mobile-first web app (PWA). You photograph or describe a meal. Claude breaks it into items you can adjust, asks about the oil and sauces a camera can't see, and lets you correct it in plain words. Over time it learns your real metabolism from your logs and weigh-ins, and forecasts the date you'll reach your goal.

<p>
  <img src="docs/screenshots/04-scan-review.png" width="200" alt="Scan review: per-item portions and hidden-ingredient checks" />
  <img src="docs/screenshots/08-progress-pro.png" width="200" alt="Weight trend and goal-date forecast" />
  <img src="docs/screenshots/06-paywall.png" width="200" alt="Paywall with one public price and a no-card trial" />
  <img src="docs/screenshots/12-today-dark.png" width="200" alt="Today screen in dark mode" />
</p>

## Why it exists: what's wrong with the market leader

Research on Cal AI's reviews and coverage (Dec 2026) shows a highly rated app with a large gap between its marketing and the experience of recent reviewers:

| Complaint (source: review analyses, App Store, press) | Forkcast's answer |
|---|---|
| **Hard paywall**: food scanning requires a subscription from day one | 2 free AI scans every day. Search, quick add, saved meals, water and weight tracking, and data export are free forever |
| **Billing traps**: surprise trial charges, cancellations that don't go through, refunds bounced between developer and store; Apple briefly pulled the paywall | No-card trial that **cancels itself** if no card is added (`trial_settings.end_behavior.missing_payment_method = cancel`). Cancel in two taps through the Stripe customer portal. Account deletion cancels the subscription immediately |
| **A/B-tested prices** ($2.99/week, $5.99/month variants) | One public price for everyone, shown before signup |
| **Inaccurate portions**; hidden oil, butter and sauce missed | Per-item gram sliders. "Things a camera can't see" yes/no checks with calorie deltas. Confidence badges. Free plain-language corrections that never cost a scan |
| **Dangerously low targets** (reports of 200–1,100 kcal/day) | Hard safe floor: max(sex-based minimum, resting energy). Pace capped at 1% of bodyweight per week. A custom target can't go below the floor. The plan screen explains any adjustment |
| Single number, no insight into *why* weight moves | Weight trend smoothing, an adaptive TDEE from energy balance, a goal-date forecast, and weekly insights |

## Product

### Free
- 2 AI scans per day (photo or text description; the limit is set by `FREE_DAILY_SCANS`). Corrections and non-food photos don't count against it
- Barcode scanning of packaged foods with the phone camera (or by typing the number), from the free Open Food Facts database, with no daily limit
- Food search (about 100 reference foods, USDA-derived), recent foods, quick add, saved meals, copy yesterday
- Calorie ring, protein/carbs/fat, water, streaks, weight log with trend chart, 14-day calorie chart
- CSV export of everything, and account deletion

### Pro: $7.99/month or $39.99/year (7-day free trial, no card)
- **Unlimited** AI scans
- **Goal-date forecast**: projects your trend weight forward at your target intake
- **Adaptive metabolism**: real expenditure = average intake − (weight slope × 7,700 kcal/kg), blended with the formula by data confidence. Your target updates automatically
- **Weekly insights**: days on target, protein-goal days, fiber gaps, and which weekdays go over
- **Fiber, sugar and sodium** against personal goals and limits

Why people pay: the free tier makes the habit work, and Pro answers the question every dieter actually has ("when will I get there, and is it working?"). Free can't fake that answer, because it needs the user's own data.

### Brand
Forkcast = fork + forecast. The logo is a fork whose tines are rising bars. The palette is warm paper with ink and an ember accent, plus a selected dark mode. The macro colors were run through a colorblind-safety validator in both modes.

## Architecture

```
server/            Express + TypeScript, node:sqlite (no native deps)
  nutrition.ts     Pure math: Mifflin-St Jeor, safe floors, trend, adaptive TDEE, forecast, insights
  ai.ts            Claude vision analysis with structured JSON output + zod validation
  billing.ts       Stripe Checkout, customer portal, signature-verified idempotent webhooks
  auth.ts          scrypt passwords, hashed session tokens, httpOnly cookies, rate limiting
  app.ts           REST API, entitlement checks (server-side), CSRF header, CSV export
  foods.ts         Reference food database
web/src/           React 19 + Vite PWA (no UI framework, hand-built components and SVG charts)
tests/             node:test unit + API tests; Playwright end-to-end script
```

Security notes: passwords use scrypt and session tokens are stored only as SHA-256 hashes. Mutating requests require a custom header (CSRF). Every query is scoped by `user_id`. Pro entitlements are enforced on the server, never only in the UI. The CSV export neutralizes spreadsheet formulas. Photos are downscaled on the device, sent once to the model, and never stored.

## Open it on the web (one click)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/galhr12112-arch/ai)

Sign in to Render, press **Deploy**, and Render builds the `Dockerfile` and gives you a public `https://….onrender.com` address that works on any phone or computer. Paste a free Gemini key or an Anthropic key when it asks (or leave both empty for now: barcode scanning and search work without any key). On the free plan the server sleeps when idle and its disk is wiped on each redeploy, so accounts there are for trying the app out. For real users, add a persistent disk mounted at `/app/data`.

The same `Dockerfile` runs on any host that takes one (Railway, Fly.io, a VPS): `docker build -t forkcast . && docker run -p 8787:8787 forkcast`.

## Running it on your computer

Requires Node 22.13+.

```bash
npm install
npm run app            # builds, then serves the app on http://localhost:8787
```

Keep that terminal open, and open http://localhost:8787 in a browser on the same computer. To set keys, copy `.env.example` to `.env` and fill it in; the server reads it at start.

Development, with hot reload (open http://localhost:5173):

```bash
npm run dev
```

Without any keys the app still runs. AI scanning and subscriptions show as "not switched on", and everything else works.

### AI meal scanning: Claude or free Gemini
Set one key. If both are set, Claude is used.

- **Google Gemini (free tier):** create a key at https://aistudio.google.com/apikey (a Google account is enough, no card) and set `GEMINI_API_KEY`. The app uses Gemini Flash-Lite (`gemini-flash-lite-latest`, then `gemini-2.5-flash-lite`), because on the free tier the full Flash model took 25–90 s per scan and has a smaller daily quota. Set `GEMINI_MODEL` (for example `gemini-flash-latest`) to use another model. The free tier has daily limits, and on it Google may use submitted photos to improve its products. The app's privacy note says so when Gemini is in use.
- **Claude:** set `ANTHROPIC_API_KEY`. The default model is `claude-opus-5-5`, with server-side refusal fallbacks on. Each scan is one image plus a short structured response, roughly 2–3 cents at Opus 5.5 prices. `AI_MODEL` lets you choose a cheaper model (for example `claude-sonnet-5-5` or `claude-haiku-5-5`). Measure accuracy on your own meal photos before switching.

At startup the server checks the key without spending a scan. Settings shows the deployed version and the AI status (no key, key rejected, or key verified), and `GET /api/health` returns the same. A key with stray spaces or quotes, under `GOOGLE_API_KEY`, or pasted into the other service's variable is still picked up, with a warning in the server log.

Barcode scanning needs no key: products come from [Open Food Facts](https://world.openfoodfacts.org) (Open Database License).

### Stripe
1. Create a product "Forkcast Pro" with two recurring prices (monthly, yearly). Put their IDs in `STRIPE_PRICE_MONTHLY` / `STRIPE_PRICE_YEARLY`, and keep `PRICE_*_DISPLAY` in sync.
2. Enable the **Customer portal** (Settings → Billing → Customer portal): allow cancellation, plan switching, and payment method updates.
3. Add a webhook endpoint `https://YOUR_DOMAIN/api/billing/webhook` with events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Local testing: `stripe listen --forward-to localhost:8787/api/billing/webhook`.

## Tests

```bash
npm run typecheck   # server + web
npm test            # 23 unit + API tests (auth, isolation, quotas, webhooks, CSV, math)
npm run test:e2e    # 17 browser checks on an iPhone viewport, saves screenshots/
```

The e2e script uses Playwright. If it isn't installed on your machine, run `npm i -D playwright && npx playwright install chromium` once.

The e2e run drives the real built app against a real server and a fresh database: signup, onboarding, search, photo scan → review → slider → hidden-ingredient toggle → plain-language correction → log, free-limit paywall, saved meals, quick add, edit and delete, water, copy yesterday, weight and charts, a Stripe-signed webhook unlocking Pro, units, dark mode, plan edits, and sign-out/sign-in. It fails on any browser console error or unexpected API error. Only the Claude call is swapped for a deterministic fixture, and only when `NODE_ENV=test`.

## Known limits and next steps
- **Not yet verified against the live Claude and Stripe APIs.** The build environment couldn't reach either service. The request shapes follow the current SDK types, and the error paths are tested, but do one real scan and one test-mode checkout before launch.
- It's a PWA, not a native App Store app. It installs to the home screen on iOS and Android. Wrapping it with Capacitor for the stores, and adding Apple/Google in-app purchase (required for digital subscriptions sold inside store apps), is the next step if you want store distribution.
- No barcode scanner or large branded-food database yet. Open Food Facts integration is the natural next feature.
- No password-reset email yet (needs an email provider), and no trial-ending reminder email (Stripe can send these if you enable them in Stripe's settings).
- Health and nutrition estimates are not medical advice. Have a professional review the onboarding copy and safety floors before launch.
