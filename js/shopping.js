// Shopping list helpers: aisle grouping, list text, and correcting the price
// table from what was actually paid.

import { basket, planRecipeIds } from './pricing.js';
import { now, qtyLabel } from './util.js';

export function currentBasket(state) {
  return basket(state, planRecipeIds(state));
}

export function byAisle(state, items) {
  const order = state.aisles || [];
  const groups = new Map();
  for (const it of items) {
    const a = it.ing.aisle || 'Other';
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(it);
  }
  const rank = (a) => { const i = order.indexOf(a); return i < 0 ? 999 : i; };
  return [...groups.entries()]
    .sort((x, y) => rank(x[0]) - rank(y[0]))
    .map(([aisle, list]) => [aisle, list.sort((p, q) => p.ing.name.localeCompare(q.ing.name))]);
}

// How one item reads on the list: "2 x Beef mince (12% fat) 500g"
export function itemLine(it) {
  const pack = it.ing.unit === 'each' ? '' : ` ${qtyLabel(it.size, it.ing.unit)}`;
  return `${it.packs > 1 ? `${it.packs} x ` : ''}${it.ing.name}${pack}`;
}

// One item per line, in aisle order, skipping anything already ticked.
export function listLines(state, { includeTicked = false } = {}) {
  const { items } = currentBasket(state);
  const lines = [];
  for (const [, list] of byAisle(state, items)) {
    for (const it of list) if (includeTicked || !state.shopping.checked[it.ing.id]) lines.push(itemLine(it));
  }
  return lines;
}

// Turn "price paid" entries into new pack prices for the chosen supermarket.
// Returns how many ingredients were updated.
export function applyPaid(state) {
  const store = state.settings.store;
  const { items } = currentBasket(state);
  let n = 0;
  for (const it of items) {
    const paid = parseFloat(state.shopping.paid[it.ing.id]);
    if (!(paid >= 0)) continue;
    const packPrice = Math.round((paid / it.packs) * 100) / 100;
    const ing = it.ing;
    const old = ing.packs?.[store]?.price;
    ing.packs = { ...(ing.packs || {}), [store]: { size: it.size, price: packPrice } };
    ing.updatedAt = now();
    state.priceLog.push({ ingredientId: ing.id, store, size: it.size, oldPrice: old ?? null, newPrice: packPrice, at: now() });
    n++;
  }
  if (state.priceLog.length > 500) state.priceLog = state.priceLog.slice(-500);
  state.shopping.paid = {};
  return n;
}
