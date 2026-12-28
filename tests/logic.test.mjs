// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basket, portionCost, packFor } from '../js/pricing.js';
import { autoPlan, eligible } from '../js/planner.js';
import { listLines, applyPaid } from '../js/shopping.js';
import { shortcutUrl } from '../js/ios.js';

const prices = JSON.parse(readFileSync(new URL('../data/prices.json', import.meta.url)));
const recipes = JSON.parse(readFileSync(new URL('../data/recipes.json', import.meta.url)));

const fresh = (settings = {}) => ({
  settings: { budget: 45, household: 4, store: 'aldi', diets: [], dislikes: [], ...settings },
  supermarkets: prices.supermarkets, aisles: prices.aisles,
  ingredients: structuredClone(prices.ingredients), recipes: structuredClone(recipes.recipes),
  plan: { days: Array.from({ length: 7 }, () => ({ recipeId: null, locked: false })) },
  shopping: { checked: {}, paid: {} }, priceLog: [],
});

test('seed data is complete', () => {
  assert.ok(recipes.recipes.length >= 15);
  const ids = new Set(prices.ingredients.map((i) => i.id));
  for (const r of recipes.recipes) for (const i of r.ingredients) assert.ok(ids.has(i.id), `${r.id} uses ${i.id}`);
  for (const i of prices.ingredients) for (const s of prices.supermarkets) assert.ok(i.packs[s.id]?.price > 0, `${i.id} at ${s.id}`);
});

test('shopping list rounds up to whole packs and shares packs between meals', () => {
  const s = fresh();
  const one = basket(s, ['spag-bol']);
  const mince = one.items.find((x) => x.ing.id === 'beef-mince');
  assert.equal(mince.packs, 2); // 750g batch from 500g packs
  const two = basket(s, ['spag-bol', 'chilli']);
  assert.equal(two.items.find((x) => x.ing.id === 'beef-mince').packs, 4); // 750 + 1000g
  // chopped tomatoes: 800 + 800 = 1600g = 4 tins
  assert.equal(two.items.find((x) => x.ing.id === 'chopped-tomatoes').packs, 4);
  // onions: 300 + 600 from one 1kg bag, with leftovers
  const onion = two.items.find((x) => x.ing.id === 'onion');
  assert.equal(onion.packs, 1);
  assert.equal(onion.leftover, 100);
});

test('staples are listed separately and not in the total', () => {
  const b = basket(fresh(), ['lentil-dhal']);
  assert.ok(b.staples.some((x) => x.ing.id === 'rice'));
  assert.ok(!b.items.some((x) => x.ing.staple));
});

test('household size scales quantities', () => {
  const s2 = fresh({ household: 2 });
  const s8 = fresh({ household: 8 });
  const r = s2.recipes.find((r) => r.id === 'spag-bol');
  assert.ok(Math.abs(portionCost(s8, r) - 4 * portionCost(s2, r)) < 1e-9);
});

test('falls back to another supermarket when a price is missing', () => {
  const s = fresh();
  delete s.ingredients.find((i) => i.id === 'pesto').packs.aldi;
  const p = packFor(s.ingredients.find((i) => i.id === 'pesto'), 'aldi');
  assert.equal(p.fallback, true);
});

test('auto-plan fills 7 days under budget and keeps locked days', () => {
  const s = fresh();
  s.plan.days[2] = { recipeId: 'fajitas', locked: true };
  const res = autoPlan(s);
  assert.ok(!res.error);
  assert.equal(res.days.filter((d) => d.recipeId).length, 7);
  assert.equal(res.days[2].recipeId, 'fajitas');
  assert.ok(res.total <= 45, `total ${res.total}`);
  assert.equal(res.overBudget, false);
});

test('auto-plan respects diets and dislikes', () => {
  const s = fresh({ diets: ['vegetarian'], dislikes: ['mushrooms'] });
  const res = autoPlan(s);
  for (const d of res.days) {
    const r = s.recipes.find((x) => x.id === d.recipeId);
    assert.ok(eligible(r, s.settings), r.id);
    assert.ok(r.tags.includes('vegetarian'));
  }
});

test('auto-plan flags an impossible budget', () => {
  const res = autoPlan(fresh({ budget: 5 }));
  assert.equal(res.overBudget, true);
});

test('price paid updates the price table per pack', () => {
  const s = fresh();
  s.plan.days[0].recipeId = 'chilli';
  s.shopping.paid['kidney-beans'] = '2.00'; // 4 tins (batch chilli)
  assert.equal(applyPaid(s), 1);
  assert.equal(s.ingredients.find((i) => i.id === 'kidney-beans').packs.aldi.price, 0.5);
  assert.equal(s.priceLog.length, 1);
});

test('list lines and Shortcut link', () => {
  const s = fresh();
  s.plan.days[0].recipeId = 'chilli';
  const lines = listLines(s);
  assert.ok(lines.includes('4 x Red kidney beans 400g'), lines.join());
  s.shopping.checked['onion'] = true;
  assert.ok(!listLines(s).some((l) => l.includes('onions')));
  const url = shortcutUrl(['a', 'b c']);
  assert.equal(url, 'shortcuts://run-shortcut?name=Add%20Groceries&input=text&text=a%0Ab%20c');
});

test('auto-plan includes easy nights and leans towards preferred proteins', async () => {
  const { proteinOf, isEasy } = await import('../js/planner.js');
  const s = fresh({ store: 'lidl', prefer: ['chicken', 'fish'], easyNights: 2 });
  for (let i = 0; i < 5; i++) {
    const res = autoPlan(s);
    const recs = res.days.map((d) => s.recipes.find((r) => r.id === d.recipeId));
    assert.ok(recs.filter(isEasy).length >= 2, 'two easy nights');
    assert.ok(recs.filter((r) => ['chicken', 'fish'].includes(proteinOf(r))).length >= 4, recs.map((r) => r.id).join());
    assert.ok(res.total <= 45);
  }
});

test('new recipes have rated sources', () => {
  const rated = recipes.recipes.filter((r) => r.rating);
  assert.ok(rated.length >= 9);
  for (const r of rated) assert.ok(r.source.startsWith('https://') && r.ratingCount > 0 && r.rating >= 4.5, r.id);
});

test('batch cooking: the freezer night only buys the fresh extras', async () => {
  const { startNextWeek, planRecipeIds } = await import('../js/pricing.js');
  const s = fresh({ store: 'lidl' });
  s.freezer = [];
  s.plan.days[2] = { recipeId: 'spag-bol', locked: false };
  startNextWeek(s, '2026-12-13');
  assert.deepEqual(s.freezer.map((f) => f.recipeId), ['spag-bol']);
  assert.deepEqual(s.plan.days[0], { recipeId: 'spag-bol', locked: false, freezer: true });
  assert.deepEqual(planRecipeIds(s), ['~spag-bol']);
  const b = basket(s, planRecipeIds(s));
  assert.deepEqual(b.items.map((x) => x.ing.id), ['spaghetti']);
  assert.ok(b.items[0].meals[0].includes('freezer'));
  // Auto-plan keeps the freezer night, doesn't cook spag bol again, and counts it as easy.
  const res = autoPlan({ ...s, settings: { ...s.settings, easyNights: 1 } });
  assert.equal(res.days.filter((d) => d.freezer).length, 1);
  assert.equal(res.days.filter((d) => d.recipeId === 'spag-bol').length, 1);
  // The week after, it has been eaten.
  s.plan.days = res.days;
  startNextWeek(s, '2026-12-20');
  assert.equal(s.freezer.filter((f) => f.recipeId === 'spag-bol').length, 0);
});

test('auto-plan puts waiting freezer dinners on the plan', () => {
  const s = fresh({ store: 'lidl' });
  s.freezer = [{ recipeId: 'chilli', made: 'x' }];
  const res = autoPlan(s);
  assert.equal(res.days.filter((d) => d.freezer && d.recipeId === 'chilli').length, 1);
  assert.equal(res.days.filter((d) => d.recipeId === 'chilli').length, 1);
});

test('recipe amounts read as counts and spoons', async () => {
  const { friendlyQty } = await import('../js/measures.js');
  const ing = (id) => prices.ingredients.find((i) => i.id === id);
  assert.deepEqual(friendlyQty(ing('onion'), 300), { main: '2 medium', extra: '300g' });
  assert.deepEqual(friendlyQty(ing('chopped-tomatoes'), 800), { main: '2 tins', extra: '800g' });
  assert.equal(friendlyQty(ing('garlic'), 0.3).main, '3 cloves');
  assert.equal(friendlyQty(ing('soy-sauce'), 45).main, '3 tbsp');
  assert.equal(friendlyQty(ing('sesame-oil'), 5).main, '1 tsp');
  assert.equal(friendlyQty(ing('onion'), 75).main, '½ medium');
  assert.equal(friendlyQty(ing('beef-mince'), 750).main, '750g');
  assert.equal(friendlyQty(ing('eggs'), 4).main, '4');
  assert.deepEqual(friendlyQty(ing('chicken-breast'), 650, 650), { main: '1 pack', extra: '650g, about 4' });
  assert.deepEqual(friendlyQty(ing('salmon'), 480, 480), { main: '1 pack', extra: '480g, about 4 fillets' });
});

test('seed meat amounts are whole standard packs', () => {
  for (const r of recipes.recipes) for (const x of r.ingredients) {
    const ing = prices.ingredients.find((i) => i.id === x.id);
    if (ing.aisle !== 'Meat & fish' || ing.unit !== 'g' || x.id === 'beef-mince') continue;
    const size = ing.packs.lidl.size;
    assert.ok(Math.abs(x.qty / size - Math.round(x.qty / size)) < 0.02, `${r.id}: ${x.qty}g of ${x.id} (packs of ${size}g)`);
  }
});

test('leftover roast chicken: the pie after the roast buys no chicken', async () => {
  const { planRecipeIds } = await import('../js/pricing.js');
  const s = fresh({ store: 'lidl' });
  s.plan.days[0] = { recipeId: 'leftover-chicken-pie', locked: false };
  assert.ok(basket(s, planRecipeIds(s)).items.some((x) => x.ing.id === 'chicken-breast'), 'no roast: buys chicken');
  s.plan.days[0] = { recipeId: 'roast-chicken-dinner', locked: false };
  s.plan.days[1] = { recipeId: 'leftover-chicken-pie', locked: false };
  assert.deepEqual(planRecipeIds(s), ['roast-chicken-dinner', '^leftover-chicken-pie']);
  assert.ok(!basket(s, planRecipeIds(s)).items.some((x) => x.ing.id === 'chicken-breast'));
  // Auto-plan always cooks the roast before the leftovers night.
  for (let n = 0; n < 10; n++) {
    const res = autoPlan(fresh({ store: 'lidl' }));
    const ids = res.days.map((d) => d.recipeId);
    for (const id of ['leftover-chicken-pie', 'leftover-chicken-stir-fry']) {
      if (ids.includes(id) && ids.includes('roast-chicken-dinner')) assert.ok(ids.indexOf('roast-chicken-dinner') < ids.indexOf(id), ids.join());
    }
  }
});

test('multi-buy offers lower the total when they help', async () => {
  const { DEFAULT_OFFERS } = await import('../js/store.js');
  const s = fresh({ store: 'morrisons' });
  s.plan.days[0] = { recipeId: 'chilli', locked: false }; // 2 packs of mince
  s.plan.days[1] = { recipeId: 'honey-garlic-chicken', locked: false }; // 1 pack of chicken breast
  const keys = ['chilli', 'honey-garlic-chicken'];
  const before = basket(s, keys).total;
  s.offers = structuredClone(DEFAULT_OFFERS);
  const b = basket(s, keys);
  assert.equal(b.offers.length, 1);
  assert.equal(b.offers[0].groups, 1);
  const meat = b.items.filter((x) => ['beef-mince', 'chicken-breast'].includes(x.ing.id)).reduce((n, x) => n + x.cost, 0);
  assert.ok(Math.abs(before - b.total - (meat - 10)) < 1e-9, `${before} ${b.total} ${meat}`);
  // Not at Lidl
  assert.equal(basket({ ...s, settings: { ...s.settings, store: 'lidl' } }, keys).offers.length, 0);
});

test('ingredient options are listed and the default is what gets bought', () => {
  const r = recipes.recipes.find((x) => x.id === 'lemongrass-broth-bowls');
  const ids = new Set(prices.ingredients.map((i) => i.id));
  for (const x of r.ingredients) for (const a of x.or || []) assert.ok(ids.has(a.id), a.id);
  assert.deepEqual(r.ingredients.filter((x) => x.or).map((x) => [x.id, x.or[0].id]), [['shallots', 'onion'], ['lemongrass', 'lemongrass-paste']]);
  const b = basket(fresh(), ['lemongrass-broth-bowls']);
  assert.ok(b.items.some((x) => x.ing.id === 'shallots') && !b.items.some((x) => x.ing.id === 'onion'));
});
