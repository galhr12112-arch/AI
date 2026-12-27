# Product strategy

Research date: December 2026. Prices are US and come from store listings and company pages, partly through search results because several pages couldn't be opened directly. Recheck them before you set your price.

## Position

For people who lift in a shared gym and want a plan that survives a busy evening. Spotter's promise is narrower than "AI trainer": **the right next set, even when the gym doesn't cooperate.**

## What the market looks like (verified)

| App | Price | Strong at | Reported problems |
|---|---|---|---|
| [Fitbod](https://apps.apple.com/us/app/fitbod-workout-gym-planner/id1041517543) | [$15.99/mo, $95.99/yr, 7-day trial](https://help.fitbod.me/hc/en-us/articles/360004904714) | Generated workouts by equipment and muscle recovery | [Reviews](https://www.trustpilot.com/review/fitbod.me) mention billing, support and crashes |
| [Hevy](https://www.hevyapp.com) | About $2.99/mo, $23.99/yr, $74.99 lifetime | Fast logging, social, generous free tier | Free tier caps routines and chart history. Added [a trainer and swaps](https://www.hevyapp.com/community-updates/july-26/) in 2026 |
| [Strong](https://apps.apple.com/app/id464254577) | $4.99/mo, $29.99/yr | Simple, trusted logging | Reviews mention watch sync and lost data. Free tier has 3 routines |
| [Freeletics](https://apps.apple.com/us/app/freeletics-workouts-fitness/id654810212) | About $71–80 for 12 months | Bodyweight coaching | [Reviews](https://www.trustpilot.com/review/freeletics.com) mention auto-renewal |
| [Nike Training Club](https://apps.apple.com/app/301521403) | Free | Video workouts | Reviews mention lost progress |

Reviews are complaints from people who chose to write one. They show what goes wrong, not how often.

People ask fitness products for busy-machine swaps in public feature requests ([ABC Trainerize](https://ideas.abcfitness.com), [Everfit](https://everfit.canny.io)), and [Boostcamp](https://www.boostcamp.app/features/swap-exercises) already sells swapping as a feature. **So swapping alone isn't unique.**

## What we're betting on (hypotheses, not findings)

1. People will value a swap more when it keeps the purpose of the exercise and comes with a starting weight.
2. Reworking the whole session (time, crowding, energy, missed days) is worth paying for. Logging isn't.
3. Showing the evidence behind each number earns more trust than calling it AI.
4. Letting people bring Strong or Hevy history removes the main reason not to switch.

Test each with the opt-in event counts and interviews with 10 to 15 lifters before spending on ads. Stop and rethink if fewer than a third of weekly active testers use a smart change in their first two weeks. That threshold is a judgement call, not a benchmark.

## Free and Pro

Logging, plans, charts, export and "lighter day" stay free. Safety is never behind a paywall, and nobody loses their history when they cancel. Free users get two smart changes a week, so they meet the paid feature in a real situation. Pro adds unlimited changes, the AI coach, findings, muscle sets and recovery detail.

## Price

**Launch at $9.99 a month and $59.99 a year, with a 7-day trial on the yearly plan.** The yearly price is 38% below Fitbod's and about twice Strong's, which fits a product that decides as well as records. Other AI lifting apps are already near $49.99 a year, so test $49.99 if trial-to-paid is weak. No lifetime plan at launch, because the AI coach costs money for every message.

### AI cost

Each coach message is a paid API call. With the default model (`claude-opus-5-6`, $4 in and $20 out per million tokens), an assumed 5,000 tokens in and 500 out costs about **3 cents**.

| Model | Per message | 100 messages a month | At the 40-a-day limit, every day |
|---|---|---|---|
| `claude-opus-5-6` (default) | $0.03 | $3.00 | $36 |
| `claude-sonnet-5-6` | $0.015 | $1.50 | $18 |
| `claude-haiku-5-5` | $0.00075 | $0.08 | $0.90 |

These are estimates before caching. A subscriber who hits the limit daily costs more than they pay on either of the first two. Before launch, compare answers from the three models on real logs, then set `COACH_MODEL` and `COACH_DAILY_LIMIT`. Neither needs an app update. Planning, swaps and quick answers run on the phone and cost nothing.
