# Launch checklist

Nothing below is connected yet. Without these services the app runs fully on the phone and says what isn't available.

## 1. Decide the name first

**"Spotter AI" carries a real trademark and confusion risk.** SPOTTER is a [registered US mark for fitness software](https://trademark.justia.com/873/43/spotter-87343739.html) (Reg. No. 5285534, Spotter Fitness, LLC), and the App Store already has several AI lifting apps with Spotter in the name. Ask a trademark lawyer for a clearance opinion, or rename. The bundle ID can't change after the first upload.

To rename: `app/src/config.ts`, `app/app.json`, the user-facing "Spotter" text in `app/src`, `supabase/functions/coach/prompt.ts`, `site/` and `store/`.

## 2. Accounts

| Service | You do | Cost |
|---|---|---|
| Apple Developer Program | Enroll, accept the agreements, sign the Paid Apps agreement, add tax and bank details | $99 a year |
| Expo (EAS) | Create an account, run `eas login` | Free tier |
| Supabase | Create a project, preferably two: test and live | Free tier (it pauses idle projects) |
| Anthropic | Create an API key and set a monthly spend limit | Pay per use |
| RevenueCat | Create a project, connect App Store Connect | Free to a revenue threshold |
| Sentry | Create a React Native project | Free tier |
| Web host and domain | Host `site/` | Usually free, domain extra |

## 3. Connect the backend

```bash
cd spotter
npx supabase link --project-ref <ref>
npx supabase db push
npx supabase secrets set ANTHROPIC_API_KEY=... REVENUECAT_SECRET_KEY=... REVENUECAT_WEBHOOK_AUTH=...
npx supabase secrets set APPLE_TEAM_ID=... APPLE_KEY_ID=... APPLE_CLIENT_ID=<bundle id> APPLE_PRIVATE_KEY="$(cat AuthKey.p8)"
npx supabase functions deploy
```

- [ ] Auth, Email templates: put `{{ .Token }}` in "Confirm signup" and "Reset password". The app asks for a 6-digit code.
- [ ] Auth, SMTP: add a mail provider. Supabase's built-in email is for testing only.
- [ ] Auth, Providers: enable Apple with the bundle ID as client ID.
- [ ] RevenueCat: entitlement `pro`, products from `store/listing.md`, webhook to `/functions/v1/revenuecat-webhook` with the same Authorization value as `REVENUECAT_WEBHOOK_AUTH`.
- [ ] Fill in `app/.env.local` from `.env.example`, and set the same values in EAS for each environment.
- [ ] Fill in `site/config.js` and publish `site/`.

## 4. Build and test on an iPhone

```bash
cd spotter/app
npx eas-cli build --profile preview --platform ios
```

- [ ] Finish setup, log a full workout, close the app mid-workout and reopen it
- [ ] Airplane mode for a whole session, then reconnect and check sync on a second device
- [ ] Rest timer and notifications with the phone locked
- [ ] Sign up, sign in with Apple, reset password, delete account
- [ ] Sandbox purchase, restore, cancel, expiry
- [ ] Coach: consent, reply, daily limit, no connection
- [ ] VoiceOver, larger text, iPhone SE size, crash report reaches Sentry
- [ ] A qualified strength coach reviews the exercise instructions and progression rules

## 5. Submit

- [ ] Lawyer reviews the privacy policy. Remove the draft notice by filling in `site/config.js`
- [ ] Retake screenshots on a device or simulator
- [ ] Fill in listing, privacy answers, age rating and review notes from `store/listing.md`
- [ ] Build with Xcode 26 or later (EAS `latest` image), [required since April 28, 2026](https://developer.apple.com/news/upcoming-requirements/)
- [ ] `npx eas-cli build --profile production --platform ios`, then `npx eas-cli submit --platform ios`
- [ ] TestFlight with real lifters before you press Submit for Review
