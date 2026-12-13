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
  assert.equal(mince.packs, 1);
  const two = basket(s, ['spag-bol', 'chilli']);
  assert.equal(two.items.find((x) => x.ing.id === 'beef-mince').packs, 2);
  // chopped tomatoes: 800 + 400 = 1200g = 3 tins
  assert.equal(two.items.find((x) => x.ing.id === 'chopped-tomatoes').packs, 3);
  // onions: 150 + 150 from one 1kg bag, with leftovers
  const onion = two.items.find((x) => x.ing.id === 'onion');
  assert.equal(onion.packs, 1);
  assert.equal(onion.leftover, 550); // 150g (bolognese) + 300g (chilli) from a 1kg bag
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
  s.shopping.paid['kidney-beans'] = '1.00'; // 2 tins
  assert.equal(applyPaid(s), 1);
  assert.equal(s.ingredients.find((i) => i.id === 'kidney-beans').packs.aldi.price, 0.5);
  assert.equal(s.priceLog.length, 1);
});

test('list lines and Shortcut link', () => {
  const s = fresh();
  s.plan.days[0].recipeId = 'chilli';
  const lines = listLines(s);
  assert.ok(lines.includes('2 x Red kidney beans 400g'));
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
