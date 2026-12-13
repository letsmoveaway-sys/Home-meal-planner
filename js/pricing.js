// Price maths: pack lookup, scaling recipes to the household, and the basket.
//
// The weekly total is the cost of the whole packs you have to buy, not the
// cost of the portions you eat. Meals that share ingredients use up the same
// packs, so they genuinely lower the total.

const EPS = 1e-6;

export const ingredientMap = (state) => new Map(state.ingredients.map((i) => [i.id, i]));
export const recipeMap = (state) => new Map(state.recipes.map((r) => [r.id, r]));

// Batch cooking: a recipe tagged 'batch' makes two dinners. Its ingredients are
// the whole batch, except those listed in recipe.fresh (pasta, rice...), which
// are for one dinner and cooked fresh each night. A "freezer night" in the plan
// is the second dinner: only the fresh ingredients are bought that week.
// Plan keys mark freezer nights with a leading '~'.
export const isBatch = (r) => !!r && (r.tags || []).includes('batch');
export const FREEZER = '~';
export const freezerKey = (id) => FREEZER + id;
export const dayKey = (d) => (d.recipeId ? (d.freezer ? freezerKey(d.recipeId) : d.recipeId) : null);
export const freshIngredients = (r) => r.ingredients.filter((x) => (r.fresh || []).includes(x.id));

// Leftovers: a recipe with leftoverOf (e.g. a chicken pie after the roast)
// skips the ingredients in recipe.leftover when that recipe is cooked earlier
// in the same week. Plan keys mark such nights with a leading '^'.
export const LEFTOVER = '^';
export const keyRecipe = (key) => (key.startsWith(FREEZER) || key.startsWith(LEFTOVER) ? key.slice(1) : key);
const usesFor = (r, key) => (key.startsWith(FREEZER) ? freshIngredients(r)
  : key.startsWith(LEFTOVER) ? r.ingredients.filter((x) => !(r.leftover || []).includes(x.id))
    : r.ingredients);

// Plan keys for a week of days, in order, marking leftover nights.
export function planKeys(days, recipes) {
  const cooked = new Set();
  return days.map((d) => {
    if (!d.recipeId) return null;
    const r = recipes.get(d.recipeId);
    const key = r?.leftoverOf && cooked.has(r.leftoverOf) && !d.freezer ? LEFTOVER + d.recipeId : dayKey(d);
    if (!d.freezer) cooked.add(d.recipeId);
    return key;
  });
}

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
// For a batch recipe this is the whole batch; freezer: true gives the fresh extras only.
export function portionCost(state, recipe, ings = ingredientMap(state), { freezer = false, leftover = false } = {}) {
  const { store, household } = state.settings;
  const k = scaleFor(recipe, household);
  let cost = 0;
  for (const { id, qty } of usesFor(recipe, freezer ? FREEZER : leftover ? LEFTOVER : '')) {
    const ing = ings.get(id);
    if (!ing || ing.staple) continue;
    const p = packFor(ing, store);
    if (p) cost += (qty * k * p.price) / p.size;
  }
  return cost;
}

// Merge ingredients across a list of plan keys (recipe ids, or '~id' for a
// freezer night; repeats allowed).
export function needs(state, recipeIds, recipes = recipeMap(state)) {
  const out = new Map();
  for (const key of recipeIds) {
    const r = recipes.get(keyRecipe(key));
    if (!r) continue;
    const k = scaleFor(r, state.settings.household);
    const label = key.startsWith(FREEZER) ? `${r.name} (from the freezer)` : r.name;
    for (const { id, qty } of usesFor(r, key)) {
      const e = out.get(id) || { qty: 0, meals: [] };
      e.qty += qty * k;
      if (!e.meals.includes(label)) e.meals.push(label);
      out.set(id, e);
    }
  }
  return out;
}

// Multi-buy offers, e.g. Morrisons meat "3 for £10": { store, name, count,
// price, items: [ingredient ids], on }. The dearest qualifying packs go into
// the deal first; a group only counts when the deal is cheaper.
export function applyOffers(state, store, bought) {
  const offers = (state.offers || []).filter((o) => o.on !== false && o.store === store && o.count > 1 && o.price >= 0);
  if (!offers.length) return { saving: 0, used: [] };
  let pool = [];
  for (const b of bought) for (let n = 0; n < b.packs; n++) pool.push({ id: b.id, price: b.price });
  let saving = 0;
  const used = [];
  for (const o of offers) {
    const items = new Set(o.items || []);
    const fits = pool.filter((x) => items.has(x.id)).sort((a, b) => b.price - a.price);
    let groups = 0; let saved = 0; const taken = new Set();
    for (let i = 0; i + o.count <= fits.length; i += o.count) {
      const group = fits.slice(i, i + o.count);
      const full = group.reduce((n, x) => n + x.price, 0);
      if (full - o.price <= 0.005) break;
      groups++; saved += full - o.price; group.forEach((x) => taken.add(x));
    }
    if (groups) { used.push({ offer: o, groups, saving: saved, ids: [...new Set([...taken].map((x) => x.id))] }); saving += saved; }
    pool = pool.filter((x) => !taken.has(x));
  }
  return { saving, used };
}

// Fresh food that goes off within the week if it isn't used up.
export const PERISHABLE = new Set(['Fruit & veg', 'Meat & fish', 'Dairy & eggs', 'Bakery']);

// Fast total for the auto-planner. With { waste: true } it returns
// { total, waste }, where waste is the value of fresh food left over.
export function basketTotal(state, recipeIds, ings, recipes, { waste: wantWaste = false } = {}) {
  const store = state.settings.store;
  let total = 0;
  let waste = 0;
  const bought = [];
  for (const [id, { qty }] of needs(state, recipeIds, recipes)) {
    const ing = ings.get(id);
    if (!ing || ing.staple) continue;
    const p = packFor(ing, store);
    if (!p) continue;
    const packs = Math.ceil(qty / p.size - EPS);
    total += packs * p.price;
    bought.push({ id, packs, price: p.price });
    if (PERISHABLE.has(ing.aisle)) waste += ((packs * p.size - qty) / p.size) * p.price;
  }
  if (state.offers?.length) total -= applyOffers(state, store, bought).saving;
  return wantWaste ? { total, waste } : total;
}

// Fresh food this week's plan leaves over, most valuable first.
export function leftovers(state, recipeIds = planRecipeIds(state)) {
  return basket(state, recipeIds).items
    .filter((it) => PERISHABLE.has(it.ing.aisle) && it.leftover / it.size > 0.1)
    .map((it) => ({ ...it, value: (it.leftover / it.size) * it.price }))
    .sort((a, b) => b.value - a.value);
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
  const deals = applyOffers(state, store, items.map((it) => ({ id: it.ing.id, packs: it.packs, price: it.price })));
  total -= deals.saving;
  return { items, staples, missing, total, offers: deals.used, saving: deals.saving };
}

export const planRecipeIds = (state) => planKeys(state.plan.days, recipeMap(state)).filter(Boolean);

// Batch dinners in the freezer that aren't on this week's plan yet.
export function freezerWaiting(state) {
  const left = [...(state.freezer || [])];
  for (const d of state.plan.days) {
    if (!d.freezer) continue;
    const i = left.findIndex((f) => f.recipeId === d.recipeId);
    if (i >= 0) left.splice(i, 1);
  }
  return left;
}

// Move on to next week: batch dinners cooked this week go in the freezer,
// freezer nights eaten this week come out, and the plan starts empty with
// the freezer dinners already on it.
export function startNextWeek(state, stamp) {
  const recipes = recipeMap(state);
  const freezer = [...(state.freezer || [])];
  for (const d of state.plan.days) {
    if (!d.recipeId || !recipes.has(d.recipeId)) continue;
    if (d.freezer) {
      const i = freezer.findIndex((f) => f.recipeId === d.recipeId);
      if (i >= 0) freezer.splice(i, 1);
    } else if (isBatch(recipes.get(d.recipeId))) {
      freezer.push({ recipeId: d.recipeId, made: stamp });
    }
  }
  state.freezer = freezer.filter((f) => recipes.has(f.recipeId));
  state.plan.days = state.plan.days.map(() => ({ recipeId: null, locked: false }));
  state.freezer.slice(0, 7).forEach((f, i) => { state.plan.days[i] = { recipeId: f.recipeId, locked: false, freezer: true }; });
  state.shopping = { checked: {}, paid: {} };
  return state;
}
