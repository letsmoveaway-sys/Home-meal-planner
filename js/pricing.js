// Price maths: pack lookup, scaling recipes to the household, and the basket.
//
// The weekly total is the cost of the whole packs you have to buy, not the
// cost of the portions you eat. Meals that share ingredients use up the same
// packs, so they genuinely lower the total.

const EPS = 1e-6;

export const ingredientMap = (state) => new Map(state.ingredients.map((i) => [i.id, i]));
export const recipeMap = (state) => new Map(state.recipes.map((r) => [r.id, r]));

const valid = (p) => p && Number(p.size) > 0 && Number(p.price) >= 0;

// The pack for the chosen supermarket, or the cheapest per unit elsewhere.
export function packFor(ing, store) {
  const own = ing.packs?.[store];
  if (valid(own)) return { size: +own.size, price: +own.price, store, fallback: false };
  let best = null;
  for (const [sid, p] of Object.entries(ing.packs || {})) {
    if (!valid(p)) continue;
    if (!best || p.price / p.size < best.price / best.size) best = { size: +p.size, price: +p.price, store: sid, fallback: true };
  }
  return best;
}

export const scaleFor = (recipe, household) => household / (recipe.servings || household || 1);

// Cost of the portions only, for one meal (staples excluded).
export function portionCost(state, recipe, ings = ingredientMap(state)) {
  const { store, household } = state.settings;
  const k = scaleFor(recipe, household);
  let cost = 0;
  for (const { id, qty } of recipe.ingredients) {
    const ing = ings.get(id);
    if (!ing || ing.staple) continue;
    const p = packFor(ing, store);
    if (p) cost += (qty * k * p.price) / p.size;
  }
  return cost;
}

// Merge ingredients across a list of recipe ids (repeats allowed).
export function needs(state, recipeIds, recipes = recipeMap(state)) {
  const out = new Map();
  for (const rid of recipeIds) {
    const r = recipes.get(rid);
    if (!r) continue;
    const k = scaleFor(r, state.settings.household);
    for (const { id, qty } of r.ingredients) {
      const e = out.get(id) || { qty: 0, meals: [] };
      e.qty += qty * k;
      if (!e.meals.includes(r.name)) e.meals.push(r.name);
      out.set(id, e);
    }
  }
  return out;
}

// Fast total for the auto-planner.
export function basketTotal(state, recipeIds, ings, recipes) {
  const store = state.settings.store;
  let total = 0;
  for (const [id, { qty }] of needs(state, recipeIds, recipes)) {
    const ing = ings.get(id);
    if (!ing || ing.staple) continue;
    const p = packFor(ing, store);
    if (p) total += Math.ceil(qty / p.size - EPS) * p.price;
  }
  return total;
}

// Full shopping basket with packs, leftovers and staples split out.
export function basket(state, recipeIds) {
  const ings = ingredientMap(state);
  const store = state.settings.store;
  const items = [];
  const staples = [];
  const missing = [];
  let total = 0;
  for (const [id, { qty, meals }] of needs(state, recipeIds)) {
    const ing = ings.get(id);
    if (!ing) continue;
    if (ing.staple) { staples.push({ ing, need: qty, meals }); continue; }
    const p = packFor(ing, store);
    if (!p) { missing.push({ ing, need: qty, meals }); continue; }
    const packs = Math.max(1, Math.ceil(qty / p.size - EPS));
    const cost = packs * p.price;
    total += cost;
    items.push({ ing, need: qty, meals, packs, size: p.size, price: p.price, cost, leftover: packs * p.size - qty, fallback: p.fallback ? p.store : null });
  }
  return { items, staples, missing, total };
}

export const planRecipeIds = (state) => state.plan.days.map((d) => d.recipeId).filter(Boolean);
