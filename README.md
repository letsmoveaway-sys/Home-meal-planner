# Home Meal Planner

Plan a week of dinners for the household under a weekly budget, then get a shopping list for your UK supermarket that you can send straight to iPhone Reminders.

**Live app:** https://letsmoveaway-sys.github.io/Home-meal-planner/ (once GitHub Pages is on, see [docs/DEPLOY.md](docs/DEPLOY.md))

## What it does

- **Settings:** weekly budget, number of people, supermarket (Aldi, Lidl, Tesco, Sainsbury's, Asda, Morrisons), diets and dislikes.
- **Recipes:** 16 cheap UK family dinners to start, scaled to your household. Add and edit your own.
- **Prices:** pack size and pack price for every ingredient at every supermarket. All editable.
- **Plan:** 7 dinners with a running total against your budget. Lock the ones you want to keep.
- **Auto-plan:** "Fill my week under £X" picks dinners that share ingredients, so you buy fewer packs and waste less.
- **Shopping list:** merges every meal's ingredients, rounds up to whole packs, groups by aisle and shows what will be left over.
- **Pantry staples** (oil, spices, rice, stock) are listed as a check and left out of the weekly total.
- **After shopping:** enter what you actually paid and the price table corrects itself.
- **iPhone:** "Send to Reminders" via an Apple Shortcut ([how to build it](docs/SHORTCUT.md)), or "Copy list" to paste into Reminders.
- Installable, works offline, and backs up to a JSON file.

The weekly total is what you'll pay at the till for whole packs, not the cost of the portions you eat.

## About the prices

`data/prices.json` holds estimated December 2026 shelf prices for standard own-brand packs, based on typical Tesco prices with each supermarket adjusted to its usual price position (Aldi and Lidl cheapest, Sainsbury's dearest). They are a starting point, not live prices. Enter what you paid after each shop and your copy gets more accurate every week.

## Files

See [PLAN.md](PLAN.md) for the design, data model and file structure, and what's ready for later (Supabase sync and a shared household list, and swapping a meal for a cheaper one with similar macros).
