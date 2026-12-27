# Spotter AI

An iPhone lifting app that builds a plan, sets weights from your log, and reworks the session when the gym doesn't cooperate. Working name: read the first item in the launch checklist.

- [Strategy and pricing](docs/strategy.md)
- [Architecture](docs/architecture.md)
- [Launch checklist](docs/launch-checklist.md)
- [App Store listing](store/listing.md)
- [Marketing plan](marketing/plan.md)

## Run it

Needs Node 22 or later.

```bash
cd app
npm install
npm run web        # in a browser, for development
npx expo run:ios   # on a simulator, needs a Mac with Xcode 26
```

It works without any keys. Copy `.env.example` to `.env.local` to connect services.

## Test it

```bash
npm run typecheck
npm test                    # engine, sync, database rules, coach handler
npm run e2e                 # builds the web version, then runs real flows in a browser. Needs Playwright
```

The browser build exists for testing. The product is the iOS app.
