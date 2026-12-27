# Architecture

```
app/        Expo app (iPhone first, Android-ready)
  src/engine    Plans, targets, swaps, adaptation, recovery, analytics. Pure functions, no UI or network
  src/store     Local-first state, saved to SQLite, synced when signed in
  src/services  Supabase, RevenueCat, Sentry, coach, files. Each reports honestly when it isn't configured
  src/ui, app   Design system and screens
supabase/   Database migration, access rules, three edge functions
site/       Landing page, waitlist, privacy policy, support
```

**The engine decides, the AI proposes.** Every weight, swap and schedule comes from tested code. The cloud coach explains and can suggest one action; the engine recalculates it and the person approves it. A wrong AI answer can't write to the log.

**The phone is the source of truth.** Each change is saved locally first. When someone signs in, changed documents are pushed in batches and pulled by sequence number. The newest edit wins, and the server caps timestamps from phones with a wrong clock.

**Secrets stay on the server.** The app contains only public values. The Anthropic key, RevenueCat secret and Apple key are edge function secrets. The coach checks sign-in, Pro status with RevenueCat's records, and a daily limit before it calls the model.

**Database access.** Row-level security limits each person to their own rows. Clients can't write tables directly: one function accepts changes and takes the user from the verified token.

| Function | Checks | Does |
|---|---|---|
| `coach` | Token, Pro, daily limit, input size | Streams the reply, stores nothing |
| `revenuecat-webhook` | Shared secret | Re-reads the subscription from RevenueCat instead of trusting the event |
| `delete-account` | Token | Revokes Sign in with Apple, then deletes the user and all rows |

## Known limits

- If two devices edit the same workout offline, the later save replaces the earlier one.
- The public waitlist and event endpoints accept anonymous inserts. Add a captcha or rate limit if they're abused.
- Recovery and one-rep-max numbers are estimates from common formulas and training guidelines. They aren't validated measurements.
- The rep counter is experimental. It's hidden on phones unless `EXPO_PUBLIC_POSE_URL` is set, and shouldn't be advertised.
