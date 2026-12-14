// Auto-plan: fill the open days under the budget, preferring meals that
// share ingredients so fewer packs are bought and less is wasted.
//
// Method: many greedy passes. Each pass fills the open days one at a time,
// picking the meal that adds least to the real basket (whole packs), with a
// little randomness so different passes find different weeks. A meal that
// reuses half a bag of spinach adds almost nothing, so sharing wins on its own.
// Meals made from the proteins you prefer count as a little cheaper, and the
// first picks can be reserved for easy nights. We keep the distinct weeks
// that fit the budget and pick one of the best at random, so pressing the button again gives a different good week.

import { basketTotal, ingredientMap, recipeMap, freezerWaiting, keyRecipe, LEFTOVER, planKeys } from './pricing.js';

export function eligible(recipe, settings) {
  const tags = recipe.tags || [];
  if (!(settings.diets || []).every((d) => tags.includes(d))) return false;
  const dislikes = new Set(settings.dislikes || []);
  return !recipe.ingredients.some((i) => dislikes.has(i.id));
}

// What a recipe is mainly built on, from its ingredients.
export const PROTEINS = [
  ['chicken', 'Chicken', ['chicken-thigh', 'chicken-breast', 'whole-chicken', 'chicken-mince']],
  ['fish', 'Salmon & fish', ['salmon', 'white-fish', 'tuna', 'fish-fingers']],
  ['beef', 'Beef', ['beef-mince']],
  ['pork', 'Pork', ['pork-sausages', 'bacon', 'pork-mince']],
  ['veggie', 'Veggie', []],
];
export function proteinOf(recipe) {
  const ids = new Set(recipe.ingredients.map((i) => i.id));
  for (const [key, , list] of PROTEINS) if (list.some((x) => ids.has(x))) return key;
  return 'veggie';
}
export const isEasy = (r) => (r.tags || []).includes('easy');

// Fresh food left over counts as this share of its value again when choosing,
// so the planner picks meals that use up the onions and spinach it buys.
const WASTE_WEIGHT = 0.6;

// Each preferred meal counts as this much cheaper when choosing, so the
// planner spends the budget on what you like rather than the cheapest food.
const PREFER_BONUS = 4;

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function autoPlan(state, { passes = 250, keep = 8 } = {}) {
  const ings = ingredientMap(state);
  const recipes = recipeMap(state);
  const budget = Number(state.settings.budget) || 0;
  // Freezer nights stay put, and batch dinners waiting in the freezer go on
  // the first open days, so last week's second half gets eaten.
  const days = state.plan.days.map((d) => ({ ...d }));
  for (const f of freezerWaiting(state)) {
    const i = days.findIndex((d) => !(d.recipeId && recipes.has(d.recipeId) && (d.locked || d.freezer)));
    if (i < 0) break;
    days[i] = { recipeId: f.recipeId, locked: false, freezer: true };
  }
  const kept = (d) => d.recipeId && recipes.has(d.recipeId) && (d.locked || d.freezer);
  const locked = planKeys(days.map((d) => (kept(d) ? d : { recipeId: null })), recipes).filter(Boolean);
  // A leftovers recipe counts as made from leftovers if what it uses up is in the week.
  const keyFor = (chosen, id) => { const r = recipes.get(id); return r.leftoverOf && chosen.some((k) => keyRecipe(k) === r.leftoverOf && !k.startsWith('~')) ? LEFTOVER + id : id; };
  const openIdx = days.map((d, i) => (kept(d) ? -1 : i)).filter((i) => i >= 0);
  const thawing = new Set(days.filter((d) => d.freezer && d.recipeId).map((d) => d.recipeId));
  const pool = state.recipes.filter((r) => eligible(r, state.settings) && !thawing.has(r.id)).map((r) => r.id);
  const prefer = new Set(state.settings.prefer || []);
  const bonus = (id) => (prefer.size && prefer.has(proteinOf(recipes.get(id))) ? PREFER_BONUS : 0);
  const easyPool = pool.filter((id) => isEasy(recipes.get(id)));
  // A freezer night is no effort, so it counts as an easy night.
  const lockedEasy = days.filter((d) => kept(d) && (d.freezer || isEasy(recipes.get(d.recipeId)))).length;
  const easyNeeded = easyPool.length ? Math.min(openIdx.length, Math.max(0, (Number(state.settings.easyNights) || 0) - lockedEasy)) : 0;

  if (!pool.length) return { error: 'No recipes match your diet and dislikes. Loosen them in Settings, or add a recipe.' };
  if (!openIdx.length) {
    if (days.some((d, i) => d.freezer && !state.plan.days[i].freezer)) return { days, total: basketTotal(state, locked, ings, recipes), overBudget: false };
    return { error: 'Every day is locked. Unlock a day to let auto-plan fill it.' };
  }

  const pairs = pool.map((id) => [recipes.get(id).leftoverOf, id]).filter(([src]) => src && pool.includes(src));
  const seen = new Map();
  for (let pass = 0; pass < passes; pass++) {
    const noise = pass === 0 ? 0 : 0.6;
    const chosen = [...locked];
    const cost = (ids) => { const b = basketTotal(state, ids, ings, recipes, { waste: true }); return { t: b.total, c: b.total + WASTE_WEIGHT * b.waste }; };
    // Greedy can't see that a roast pays off through the leftovers night after
    // it, so some passes start with such a pair already in the week.
    let seeded = 0;
    if (pairs.length && pass % 3 === 1 && openIdx.length - easyNeeded >= 2) {
      const [src, use] = pairs[Math.floor(Math.random() * pairs.length)];
      chosen.push(src, LEFTOVER + use);
      seeded = 2;
    }
    let start = cost(chosen);
    let base = start.t;
    let baseC = start.c;
    for (let s = seeded; s < openIdx.length; s++) {
      const from = s - seeded < easyNeeded ? easyPool : pool; // easy nights first
      const ids = chosen.map(keyRecipe);
      let cands = from.filter((id) => !ids.includes(id));
      if (!cands.length) cands = from; // fewer recipes than days: allow repeats
      let best = null;
      let bestScore = Infinity;
      for (const id of cands) {
        const { t, c } = cost([...chosen, keyFor(chosen, id)]);
        const score = (c - baseC) * (1 + Math.random() * noise) - bonus(id) + Math.random() * 0.01;
        if (score < bestScore) { bestScore = score; best = { id, t, c }; }
      }
      chosen.push(keyFor(chosen, best.id));
      base = best.t;
      baseC = best.c;
    }
    const picked = chosen.slice(locked.length).map(keyRecipe);
    const key = [...picked].sort().join('|');
    const rank = baseC - picked.reduce((n, id) => n + bonus(id), 0);
    if (!seen.has(key)) seen.set(key, { picked, total: base, rank });
  }

  const results = [...seen.values()].sort((a, b) => a.rank - b.rank);
  const fits = results.filter((r) => r.total <= budget + 1e-9);
  // Pick from the cheaper part of what fits, so the budget leaves room for variety.
  const shortlist = fits.slice(0, Math.max(keep, Math.ceil(fits.length * 0.4)));
  const cheapest = [...results].sort((a, b) => a.total - b.total)[0];
  const choice = fits.length ? shortlist[Math.floor(Math.random() * shortlist.length)] : cheapest;

  const assignment = days;
  const order = shuffle([...choice.picked]);
  // Cook what makes the leftovers before the night that uses them.
  order.forEach((id, n) => {
    const src = recipes.get(id).leftoverOf;
    const m = src ? order.indexOf(src) : -1;
    if (m > n) [order[n], order[m]] = [order[m], order[n]];
  });
  openIdx.forEach((i, n) => { assignment[i] = { recipeId: order[n], locked: false }; });
  return { days: assignment, total: choice.total, overBudget: !fits.length };
}

// Recipes ranked by how much each would add to this week's basket.
export function rankForSlot(state, dayIndex) {
  const ings = ingredientMap(state);
  const recipes = recipeMap(state);
  const without = state.plan.days.map((d, i) => (i === dayIndex ? { recipeId: null } : d));
  const base = basketTotal(state, planKeys(without, recipes).filter(Boolean), ings, recipes);
  const withR = (id) => planKeys(without.map((d, i) => (i === dayIndex ? { recipeId: id } : d)), recipes).filter(Boolean);
  return state.recipes
    .map((r) => ({ recipe: r, adds: basketTotal(state, withR(r.id), ings, recipes) - base, ok: eligible(r, state.settings) }))
    .sort((a, b) => (b.ok - a.ok) || (a.adds - b.adds));
}
