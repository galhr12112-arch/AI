# App Store listing (US English)

Everything here is a draft. Nothing has been submitted. The name is provisional: see "Name" in ../docs/launch-checklist.md.

| Field | Limit | Text |
|---|---|---|
| Name | 30 | Spotter AI |
| Subtitle | 30 | Gym plans that adapt to you |
| Keywords | 100 bytes | workout,planner,log,tracker,strength,training,lifting,weights,muscle,barbell,fitness,coach,exercise |
| Promotional text | 170 | The rack is taken, or you only have 25 minutes. Get a session that still fits, with weights set from your own log. |
| Primary category | | Health & Fitness |
| Price | | Free, with in-app purchases |

## Description

Know what to lift, how heavy, and what to do when the machine you need is taken.

Spotter builds a plan around your goal, your training days and the equipment you have. It sets each target from what you lifted last time, then reworks the session when the day doesn't go to plan.

WHEN THE GYM GETS IN THE WAY
• Station taken? See ranked replacements that train the same thing, each with a starting weight or a note that it's new to you.
• Short on time? Say how long you've got. The main lifts stay and the smaller ones go first.
• Feeling tired? Switch to a lighter day.
• Missed a workout? Spread what's left over the rest of the week.
You see every change before you accept it, and you can undo it.

TARGETS YOU CAN CHECK
Weights come from your own log. Tap to see the sessions behind any number. If Spotter is estimating, it says so.

FREE
• A personal plan with automatic weight and rep targets
• Unlimited workout logging, rest timer and plate calculator
• The full exercise library with instructions
• Strength charts, records and history
• Two smart changes each week
• Import from Strong and Hevy, and export any time
• Works offline, no account needed

SPOTTER PRO
• Unlimited smart changes
• AI coach that answers from your training log, only with your permission
• Findings on plateaus, imbalances and what's working
• Weekly sets for every muscle, and recovery detail

Spotter Pro is an auto-renewing subscription, monthly or yearly. Payment is charged to your Apple Account. It renews unless you cancel at least 24 hours before the period ends. Manage or cancel it in your Apple Account settings.

Spotter gives general fitness guidance, not medical advice. Talk to a doctor before you start if you have a health condition or an injury, and stop if something hurts.

Terms of Use: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Privacy Policy: [website address]/privacy.html

## Subscriptions (group: Spotter Pro)

| Product ID | Display name | Description (45 max) | Price to set |
|---|---|---|---|
| `spotter_pro_yearly` | Pro Yearly | Unlimited smart changes and AI coach | $59.99, 7-day free trial |
| `spotter_pro_monthly` | Pro Monthly | Unlimited smart changes and AI coach | $9.99, no trial |

In RevenueCat, create the entitlement `pro` and one current offering with an annual and a monthly package. The app reads prices and trial eligibility from Apple, so it never shows a price that isn't live.

## Screenshots

`screenshots/` holds six images at 1320 × 2868 (6.9-inch). They show the real interface with sample training data. Retake them on a device or simulator before submission: the app currently renders in a browser, so iOS status bars and text rendering are missing. Run `node scripts/screenshots.mjs` in `../app` to regenerate them.

## App privacy answers

No tracking. All items are used for app functionality only, except product interaction (analytics).

| Data type | Linked to the person | When |
|---|---|---|
| Name (first name, optional), email address | Yes | Account created |
| User ID | Yes | Account created |
| Health, Fitness | Yes | Account created (workouts, check-ins with sleep, soreness and pain) |
| Other user content (coach messages) | Yes | AI coach used, after consent |
| Purchase history | Yes | Pro purchased |
| Crash data | No | Sentry configured |
| Product interaction | No | Only after opting in |

## Age rating

Answer Apple's questionnaire from the shipped build. Relevant facts: the app gives fitness guidance and AI-generated replies, has no user-to-user content, no web browsing, no gambling and no ads. The privacy policy says it isn't meant for people under 16.

## Review notes

> Spotter works without an account. Finish the short setup to get a plan, then tap Start workout.
> To test adaptation: in a workout, tap the swap icon beside the exercise name, or the sliders icon for "I'm short on time".
> AI coach (Pro): sign in with the demo account below, open Coach, and accept the data-sharing notice, which names Anthropic and lists what is sent. Account deletion: Settings, Delete account.
> The app gives general fitness guidance. It doesn't diagnose or treat anything, and it doesn't read HealthKit data.
> Demo account: [create one with Pro enabled before submission]
