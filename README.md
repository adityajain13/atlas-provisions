# Atlas Provisions

Weekly meal planner for a household. It reads the local grocery flyers, plans the week's meals around the deals, your budget and what everyone can eat, then gives you a shopping list split by store.

Works with Canadian postal codes and US ZIP codes. A US ZIP gets flyer deals and typical prices; Canadian extras are Loblaw shelf prices and T&T sync.

**Live:** [adityajain.ca/provisions](https://adityajain.ca/provisions) (sign-in is allow-listed)

<img src="docs/screenshots/week.png" alt="Week view">

## What it does

- **Plans a week** (Sunday to Saturday) from a library of recipes. The planner picks dishes that fit the budget, allergies, never-buy items, time caps, cravings and the season, and checks the result against the same rules. It is fast and makes no AI call.
- **Claude as an optional planner.** A household can choose Claude instead. Claude writes the week and a batch-prep list, and the same checks run on its plan, which gets a fix request if something fails (up to 3 tries).
- **Prices it from real flyers** for your postal code, plus shelf prices from the stores you shop at.
- **Shopping list** grouped by store, rounded up to whole packs, with what's already in the pantry taken off.
- **Pantry** with use-by dates; the planner can lean on things about to expire.
- **Receipt scanning** to log prices and stock the pantry.
- **Households** with invites, per-person schedules and allergies, and one-off changes for a single week (guests, eating out).

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/meal.png" alt="Meal detail"></td>
    <td width="50%"><img src="docs/screenshots/list.png" alt="Shopping list"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/plan.png" alt="Plan this week"></td>
    <td width="50%"><img src="docs/screenshots/household.png" alt="Household"></td>
  </tr>
</table>

## Stack

React + Vite + Tailwind on the front, a Hono app on Cloudflare Workers with D1 behind it, and a `shared/` package (types, zod schemas, the matching, scoring and validation logic) used by both. The recipe-library planner is code. Claude reads receipts and can plan a week when a household picks it. Everything numeric (costs, quantities, checks) is done in code.

## Tests

```sh
npm test            # vitest across shared/, worker/ and web/src/lib
npm run typecheck
```

The tests cover the planner, the flyer matching, the scoring and the plan checks.

## Layout

```
shared/      catalogue, flyer matching, scoring, plan validation, list building (+ tests)
worker/      Hono API, auth, D1 access, planner, receipts, flyer and price imports
  migrations/
  fixtures/  sample flyers for local dev
web/         React app (screens: Week, Plan, List, Pantry, Household)
extension/   browser extension that syncs T&T prices
```

## Known gaps

- Flyer lines the alias matcher can't place are dropped. A Claude fallback is stubbed but not wired up.
- Scoring keeps the top 8 items per category, which can leave a whole protein out of a week.
- No way to hand over household ownership yet.
