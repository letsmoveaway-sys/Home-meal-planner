# Home Meal Planner

Plan a week of dinners for the household under a weekly budget, then get a shopping list for your UK supermarket that you can send straight to iPhone Reminders.

**Live app:** https://letsmoveaway-sys.github.io/Home-meal-planner/ (once GitHub Pages is on, see [docs/DEPLOY.md](docs/DEPLOY.md))

## What it does

- **Settings:** weekly budget, number of people, supermarket (Lidl by default, plus Morrisons, Tesco, Sainsbury's, Asda and Aldi), a second supermarket to compare against (Morrisons by default), diets and dislikes.
- **Recipes:** 34 UK family dinners to start (lots of chicken, salmon, curries, Asian dishes, tray bakes and easy nights, many based on highly rated recipes with the rating shown), scaled to your household, each with step-by-step method. Add your own by pasting a recipe link, pasting the recipe text, or picking ingredients by hand.
- **Prices:** pack size and pack price for every ingredient at every supermarket. All editable.
- **Plan:** 7 dinners with a running total against your budget. Lock the ones you want to keep.
- **Auto-plan:** "Fill my week under £X" picks dinners that share ingredients and use up the fresh food it buys, so you buy fewer packs and waste less.
- **Leftovers:** recipes like the chicken and leek pie and the chicken noodle stir fry use up the roast chicken. Planned after the roast in the same week, the chicken comes off the list; auto-plan pairs them for you.
- **Offers:** multi-buy deals (Morrisons' meat 3 for £10 is set up) count in the totals, the store comparison and auto-plan. Add, edit or turn them off in Settings.
- **Less waste:** the plan shows the fresh food left over this week (with its value) and dinners that would use it up. Recipe meat amounts are whole standard packs, and recipe pages show amounts as you'd buy and cook them ("2 medium onions", "1 pack (650g, about 4)", "2 tins", "1 tbsp").
- **Batch cooking:** recipes marked "Batch cook" (spag bol, chilli) make two dinners. Cook it all, freeze half, and tap "Start next week": the frozen half is planned in for the next week, and only the fresh extras (pasta, rice) go on that week's list. Auto-plan counts a freezer night as an easy night.
- **Shopping list:** merges every meal's ingredients, rounds up to whole packs, groups by aisle and shows what will be left over.
- **Pantry staples** (oil, spices, rice, stock) are listed as a check and left out of the weekly total.
- **After shopping:** scan your receipt (or paste its text from the photo with iPhone Live Text), check the matches, and the price table updates. Matches are remembered for next time. You can also type prices paid on the shopping list.
- **iPhone:** "Send to Reminders" via an Apple Shortcut ([how to build it](docs/SHORTCUT.md)), or "Copy list" to paste into Reminders.
- Installable, works offline, and backs up to a JSON file.

The weekly total is what you'll pay at the till for whole packs, not the cost of the portions you eat.

## Importing recipes from a link

Paste a recipe link on the New recipe screen and tap Import. Most recipe sites include the recipe as structured data for Google (name, servings, time, ingredients and method), and the app reads that. Ingredients are matched to the price table; anything it doesn't recognise becomes a new ingredient you can price on the spot.

A website on GitHub Pages can't load other websites directly, so the page is fetched through public read-only services (allorigins.win, then corsproxy.io, then r.jina.ai). Only the recipe link is sent to them. If a site blocks them, copy the recipe from the page and paste it into the text box instead, which works with any recipe.

## About the prices

`data/prices.json` holds estimated December 2026 shelf prices for standard own-brand packs, based on typical Tesco prices with each supermarket adjusted to its usual price position (Aldi and Lidl cheapest, Sainsbury's dearest). They are a starting point, not live prices. Enter what you paid after each shop and your copy gets more accurate every week.

## Files

See [PLAN.md](PLAN.md) for the design, data model and file structure, and what's ready for later (Supabase sync and a shared household list, and swapping a meal for a cheaper one with similar macros).
