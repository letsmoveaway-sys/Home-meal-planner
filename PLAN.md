# Home Meal Planner: plan

A UK budget planner for a week of dinners. Static site, no build step, hosted on GitHub Pages, installable on iPhone as a PWA and fully usable offline.

## Decisions

- **Plain HTML, CSS and ES modules, no build step.** The app is small, GitHub Pages serves the repo as-is, and there is nothing to install or break. If it grows (Supabase, more screens) we can move to Vite later without changing the data model.
- **Built-in price table, not live prices.** `data/prices.json` holds a pack size and pack price per ingredient per supermarket. Prices are estimates for December 2026 and correct themselves when you enter what you actually paid.
- **The weekly total is the real basket.** It is the cost of the whole packs on the shopping list, not the cost of the portions you eat. That way, picking meals that share ingredients really does lower the total, and leftovers are visible.
- **Pantry staples** (oil, spices, rice, stock cubes, etc.) are flagged `staple: true`. They are listed separately as a "check you have" list and left out of the weekly total.
- **localStorage for v1**, behind a small storage module (`js/store.js`), with JSON export and import for backup. Every record has a stable `id` and an `updatedAt` timestamp so a Supabase backend can be added later as a second implementation of the same module.

## File structure

```
index.html              App shell, bottom tab bar, <dialog> for sheets
manifest.webmanifest    PWA manifest (relative paths, works under /home-meal-planner/)
sw.js                   Service worker: caches the app shell and seed data for offline use
css/app.css             Mobile-first styles, safe-area aware for iPhone
js/app.js               Router (hash based), views, event handling
js/store.js             State load/save, seeding, export/import (Supabase-ready seam)
js/pricing.js           Pack lookup, scaling, basket and leftovers maths
js/planner.js           Auto-plan: fill the week under budget, preferring shared ingredients
js/shopping.js          Shopping list grouping, Reminders text, price correction
js/ios.js               "Send to Reminders" Shortcut link and "Copy list"
js/parse.js             Reads pasted recipe text and ingredient lines, matches them to the price table
js/importer.js          Imports a recipe from a link (schema.org Recipe data)
js/util.js              Small helpers (escaping, money formatting, ids)
data/recipes.json       Seed recipes (16 cheap UK family dinners)
data/prices.json        Seed ingredients, aisles and prices for 6 UK supermarkets
icons/                  App icons (SVG source and PNGs for iOS)
docs/SHORTCUT.md        Step-by-step: build the "Add Groceries" Apple Shortcut
docs/DEPLOY.md          Step-by-step: publish on GitHub Pages and install on iPhone
```

## Data model (v1)

```jsonc
// prices.json
{
  "supermarkets": [{ "id": "aldi", "name": "Aldi" }],
  "ingredients": [{
    "id": "beef-mince", "name": "Beef mince (12% fat)", "unit": "g",   // g | ml | each
    "aisle": "Meat & fish", "staple": false,
    "packs": { "aldi": { "size": 500, "price": 2.69 } }
  }]
}
// recipes.json
{
  "recipes": [{
    "id": "spag-bol", "name": "Spaghetti bolognese", "servings": 4, "minutes": 40,
    "tags": ["dairy-free"], "kcal": 610, "protein": 36,               // per serving, for "swap for similar macros" later
    "ingredients": [{ "id": "beef-mince", "qty": 500 }],
    "method": ["Brown the mince..."]
  }]
}
```

Saved state in localStorage (`hmp:v1`): `settings`, `ingredients`, `recipes`, `plan` (7 days, each `{ recipeId, locked }`), `shopping` (ticked items, prices paid), `priceLog`.

## Stages (one pull request each)

1. **Foundation:** plan, app shell, storage, pricing maths, seed data.
2. **Core screens:** settings, recipe library with add/edit, price table with edit, weekly planner with running total.
3. **Smart bits:** auto-plan under budget, shopping list (merged, whole packs, by aisle, leftovers), pantry staples, "enter price paid" correction.
4. **Phone and offline:** Send to Reminders, Copy list, PWA install and offline cache, backup export/import, Shortcut and deployment guides.

## Later (designed for, not built)

- **Supabase sync and a shared household list:** add `js/backends/supabase.js` implementing the same `load/save` contract as the localStorage backend; records already carry `id` and `updatedAt` for last-write-wins merging.
- **Swap a meal for a cheaper one with similar macros:** recipes already carry `kcal` and `protein` per serving, and `pricing.js` already gives a per-portion cost, so the swap is a filter and sort over existing data.
