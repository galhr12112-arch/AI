# Roomify 3D

Photograph a room, step inside it in 3D, swap any piece of furniture, save when you like it.
One Expo app (iOS, Android, web), one Node server, one Three.js engine.

    app/      Expo app. Screens in src/app, shared parts in src/ui and src/lib
    server/   Hono API, Postgres, AI providers, job queue. Also serves the web app
    viewer/   3D engine: furnished rooms, light, photo depth view, image and video exports
    shared/   Rooms, styles, furniture and the room description used by all three
    assets/   Scripts that prepare the furniture, surfaces and catalogue pictures

## How a photo becomes a room

1. The server runs three open models on its own CPU, at no cost per photo: metric depth, object detection and segmentation (`server/src/vision.ts`).
2. `server/src/reconstruct.ts` works out the walls, windows, colours, surfaces, time of day and where each piece stands.
3. Each piece becomes the closest match among 160 real-scale models. What stood outside the frame is a guess.
4. The device works out how light falls and bounces in the room (`viewer/src/bake.ts`) and does it again after every change.

Changes stay on the device until SAVE. `PUT /api/projects/:id/design` stores the whole room, up to three kept options and a cover.

## Run it

Needs Node 22.13 or newer.

    npm run setup
    npm run build
    npm start            # http://localhost:8790

Works with no keys: photo to 3D room, the editor, photo depth view, library, accounts and saved photos.
Redrawing the photo itself and the assistant stay visibly off until a key is set.

On a phone: `npm start`, then `cd app && npx expo start` and scan the code with Expo Go
(phone and computer on the same Wi-Fi).

Checks: `npm test`, and `npm run e2e` after a build (needs Playwright; uses a stand-in for the AI).

## Turn on AI

Copy `server/.env.example` to `server/.env`. On a host, set the same names there.

| Name | Where to get it | Turns on |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | dash.cloudflare.com, Workers AI, Use REST API | Redesigns, and the assistant if there is no Gemini key |
| `GEMINI_API_KEY` | aistudio.google.com/apikey, in a project without billing | Room analysis and the assistant |

Keys belong on the server only. Anything starting `EXPO_PUBLIC_` is readable by everyone.

## Put it online for free

1. Create a free Postgres database at neon.tech and copy its connection string.
2. In Render: New, Blueprint, this repository, Blueprint Path `roomify/render.yaml`.
3. Fill in `DATABASE_URL`, the Cloudflare values and the Gemini key.

A free Render service sleeps when idle, so the first visit can take about a minute.
Without `DATABASE_URL` a free host loses all data at every restart.

## Phone builds

1. Put the server address in `app/eas.json` (`EXPO_PUBLIC_API_URL`, twice).
2. `cd app && npx eas-cli login && npx eas-cli init`
3. `npx eas-cli build -p android --profile preview` gives an installable APK.

App Store and Google Play need paid developer accounts (Apple yearly, Google once).

## Paid plans

Off. `BILLING_ENABLED=false` keeps every style open with a daily limit, and nothing can charge.
The server already enforces plan limits and accepts RevenueCat webhooks at `/api/billing/revenuecat`.
Selling still needs store products, a RevenueCat project and its SDK in the app.

## Known limits

- The 3D room is a matched rebuild from one photo, not a scan: sizes are estimates and furniture is the nearest catalogue model. The person can correct anything.
- Light improves over the first seconds after a change. Older phones take longer.
- No password reset by email: that needs an email service.
- Photos are stored in Postgres. Neon's free 0.5 GB is roughly 1,000 designs. Move `images` to object storage before growing.
- Jobs run inside the server process, so run one instance.
- Browsers without MP4 recording save the reveal video as WebM.

## Credits

Furniture: Amazon Berkeley Objects (CC BY 4.0) and Poly Haven (CC0). Surfaces: Poly Haven (CC0). The app lists every credit under You, Credits; keep that page.
