// State storage.
//
// v1 keeps everything in localStorage. All reads and writes go through this
// module, so a Supabase backend can be added later as another implementation
// of the same small contract (load, save) without touching the screens.
// Every recipe and ingredient carries a stable `id` and an `updatedAt`
// timestamp, which is what a sync backend needs for last-write-wins merging.

import { clone, now } from './util.js';

const KEY = 'hmp:v1';
export const SCHEMA = 9;

export const DEFAULT_SETTINGS = {
  budget: 45,
  household: 4,
  store: 'lidl',
  compareStore: 'morrisons', // shown alongside on the plan; '' for none
  diets: [],      // e.g. ['vegetarian', 'gluten-free']
  dislikes: [],   // ingredient ids to avoid
  prefer: ['chicken', 'fish'], // auto-plan leans towards these (see planner.js PROTEINS)
  easyNights: 1,  // low-effort dinners auto-plan includes each week
};

export const DIETS = [
  ['vegetarian', 'Vegetarian'],
  ['vegan', 'Vegan'],
  ['pescatarian', 'Pescatarian'],
  ['gluten-free', 'Gluten-free'],
  ['dairy-free', 'Dairy-free'],
];

// Multi-buy deals that the totals and auto-plan take into account. Edit them in Settings.
export const DEFAULT_OFFERS = [
  { id: 'morrisons-meat-3-for-10', store: 'morrisons', name: 'Market Street meat 3 for £10', count: 3, price: 10, on: true,
    items: ['chicken-breast', 'chicken-thigh', 'beef-mince', 'pork-mince', 'pork-sausages', 'bacon'] },
];

const emptyPlan = () => ({ days: Array.from({ length: 7 }, () => ({ recipeId: null, locked: false })) });
const emptyShopping = () => ({ checked: {}, paid: {} });

async function fetchJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${path}`);
  return res.json();
}

export async function loadSeed() {
  const [prices, recipes] = await Promise.all([fetchJson('data/prices.json'), fetchJson('data/recipes.json')]);
  const stamp = now();
  return {
    supermarkets: prices.supermarkets,
    aisles: prices.aisles,
    priceNote: prices.note,
    ingredients: prices.ingredients.map((i) => ({ ...i, updatedAt: stamp })),
    recipes: recipes.recipes.map((r) => ({ ...r, updatedAt: stamp })),
  };
}

export function freshState(seed) {
  return {
    schema: SCHEMA,
    settings: clone(DEFAULT_SETTINGS),
    supermarkets: seed.supermarkets,
    aisles: seed.aisles,
    priceNote: seed.priceNote,
    ingredients: seed.ingredients,
    recipes: seed.recipes,
    plan: emptyPlan(),
    shopping: emptyShopping(),
    priceLog: [],
    offers: clone(DEFAULT_OFFERS),
    freezer: [], // batch-cooked dinners waiting to be eaten: { recipeId, made }
    receiptMap: {}, // normalised receipt line -> ingredient id, learned when you confirm a receipt
    seedSeen: [...seed.recipes.map((r) => r.id), ...seed.ingredients.map((i) => i.id)],
    meta: { createdAt: now(), updatedAt: now() },
  };
}

// Fill any gaps from older saves or partial imports.
function normalise(s, seed) {
  const out = { ...freshState(seed), ...s };
  out.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  if (!out.plan?.days || out.plan.days.length !== 7) out.plan = emptyPlan();
  out.shopping = { ...emptyShopping(), ...(s.shopping || {}) };
  out.priceLog = Array.isArray(s.priceLog) ? s.priceLog : [];
  out.freezer = Array.isArray(s.freezer) ? s.freezer : [];
  out.offers = Array.isArray(s.offers) ? s.offers : clone(DEFAULT_OFFERS);
  return out;
}

// --- localStorage backend -------------------------------------------------
const localBackend = {
  read() {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  },
  write(state) {
    localStorage.setItem(KEY, JSON.stringify(state));
  },
  clear() { localStorage.removeItem(KEY); },
};

let backend = localBackend;

export async function load() {
  const saved = backend.read();
  // A complete, current save needs no seed files, so the app opens even if they can't be fetched.
  if (saved?.ingredients && saved?.recipes && saved?.supermarkets) {
    if ((saved.schema || 1) >= SCHEMA) return normalise(saved, saved);
    let seed = null;
    try { seed = await loadSeed(); } catch { return normalise(saved, saved); }
    const s = migrate(normalise(saved, saved), seed);
    backend.write(s);
    return s;
  }
  const seed = await loadSeed();
  if (saved) return normalise(saved, seed);
  const s = freshState(seed);
  backend.write(s);
  return s;
}

export function save(state) {
  state.meta = { ...(state.meta || {}), updatedAt: now() };
  backend.write(state);
}

export async function reset() {
  backend.clear();
  return load();
}

// Bring an older save up to date without losing anything the user changed.
function migrate(s, seed) {
  if ((s.schema || 1) < 2) {
    // v2: Lidl and Morrisons are the usual shops, so they lead the lists.
    if (s.settings.store === 'aldi') s.settings.store = 'lidl';
    const order = seed.supermarkets.map((m) => m.id);
    s.supermarkets = [...s.supermarkets].sort((a, b) => {
      const ia = order.indexOf(a.id); const ib = order.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    // v2: names and item weights used when reading pasted recipes.
    const byId = new Map(seed.ingredients.map((i) => [i.id, i]));
    for (const ing of s.ingredients) {
      const from = byId.get(ing.id);
      if (!from) continue;
      for (const k of ['aliases', 'eachWeight', 'itemWeight']) if (ing[k] == null && from[k] != null) ing[k] = from[k];
    }
  }
  if ((s.schema || 1) < 3) {
    // v3: new seed recipes and ingredients. Add any the save doesn't have;
    // never overwrite something that's already there (it may have been edited).
    const haveIng = new Set(s.ingredients.map((i) => i.id));
    for (const ing of seed.ingredients) if (!haveIng.has(ing.id)) s.ingredients.push(ing);
    const haveRec = new Set(s.recipes.map((r) => r.id));
    for (const r of seed.recipes) if (!haveRec.has(r.id)) s.recipes.push(r);
    for (const a of seed.aisles) if (!s.aisles.includes(a)) s.aisles.splice(Math.max(0, s.aisles.indexOf('Pasta, rice & grains')), 0, a);
    // Alternative names aren't user-editable, so refresh them; tag the easy seed dinners.
    const byId = new Map(seed.ingredients.map((i) => [i.id, i]));
    for (const ing of s.ingredients) if (byId.has(ing.id)) ing.aliases = byId.get(ing.id).aliases || [];
    const seedRec = new Map(seed.recipes.map((r) => [r.id, r]));
    for (const r of s.recipes) {
      const from = seedRec.get(r.id);
      if (from && (from.tags || []).includes('easy') && !(r.tags || []).includes('easy')) r.tags = [...(r.tags || []), 'easy'];
    }
  }
  if ((s.schema || 1) < 4) {
    // v4: bacon pesto pasta, and receipt name -> ingredient memory.
    addNewSeed(s, seed);
    s.receiptMap = s.receiptMap || {};
  }
  if ((s.schema || 1) < 5) {
    // v5: salmon in wine and cream sauce, pork lettuce wraps, crispy chicken and rice, and the BBC Good
    // Food chilli con carne replaces the original chilli unless it was edited.
    addNewSeed(s, seed);
    const OLD_CHILLI = 'beef-mince:500|kidney-beans:800|chopped-tomatoes:400|onion:150|pepper:1|rice:300|chilli-powder:5|cumin:3|tomato-puree:30|stock-cube:1|oil:15';
    const i = s.recipes.findIndex((r) => r.id === 'chilli');
    const fresh = seed.recipes.find((r) => r.id === 'chilli');
    if (i >= 0 && fresh && s.recipes[i].ingredients.map((x) => `${x.id}:${x.qty}`).join('|') === OLD_CHILLI) s.recipes[i] = fresh;
  }
  if ((s.schema || 1) < 6) {
    // v6: roast chicken dinner with Yorkshire puddings and stuffing.
    addNewSeed(s, seed);
  }
  if ((s.schema || 1) < 7) {
    // v7: batch cooking (Dan's spag bol and the chilli make two dinners), and
    // meat amounts rounded to standard packs, chicken breast instead of thighs
    // (the household rarely buys thighs).
    // Only recipes and prices that were never edited are updated. Adds celery.
    addNewSeed(s, seed);
    const sig = (r) => r.ingredients.map((x) => `${x.id}:${x.qty}`).join('|');
    const OLD = {
      'spag-bol': 'beef-mince:500|onion:150|carrot:150|chopped-tomatoes:800|spaghetti:400|garlic:0.5|tomato-puree:30|mixed-herbs:2|stock-cube:1|oil:15',
      'chicken-traybake': 'chicken-thigh:600|potato:800|pepper:2|onion:150|oil:30|paprika:4|garlic:0.5|salt-pepper:2',
      chilli: 'onion:300|pepper:1|garlic:0.2|oil:15|chilli-powder:4|paprika:3|cumin:3|beef-mince:500|stock-cube:1|chopped-tomatoes:400|mixed-herbs:1|tomato-puree:30|kidney-beans:800|rice:300',
      fajitas: 'chicken-breast:500|pepper:3|onion:150|wraps:8|cheddar:100|yoghurt:150|paprika:4|cumin:3|oil:15',
      carbonara: 'pasta:400|bacon:200|mushrooms:250|eggs:3|cheddar:60|garlic:0.25|salt-pepper:2',
      'chicken-noodles': 'chicken-thigh:400|egg-noodles:300|pepper:1|broccoli:200|carrot:150|soy-sauce:50|garlic:0.5|oil:15',
      'butter-chicken': 'chicken-thigh:750|yoghurt:125|lemon:0.5|curry-powder:10|cumin:2|chilli-powder:1|ginger:15|garlic:0.2|butter:30|passata:250|double-cream:250|rice:300|salt-pepper:3',
      'thai-red-curry': 'thai-curry-paste:75|chicken-thigh:500|coconut-milk:400|sweet-potato:300|green-beans:120|garlic:0.2|ginger:10|stock-cube:1|rice:300|oil:30',
      'thai-green-curry': 'chicken-thigh:450|thai-curry-paste:40|coconut-milk:400|potato:225|green-beans:100|garlic:0.1|lemon:0.5|rice:300|oil:15',
      'easy-chicken-curry': 'chicken-thigh:500|onion:75|curry-powder:20|coconut-milk:400|peas:100|stock-cube:1|garlic:0.2|ginger:10|rice:300|oil:20',
      'honey-garlic-chicken': 'chicken-breast:500|flour:30|oil:30|garlic:0.2|soy-sauce:15|honey:110|lemon:0.5|rice:300|broccoli:360|salt-pepper:2',
      'sticky-chilli-chicken': 'chicken-breast:500|flour:20|oil:25|garlic:0.2|ginger:10|sweet-chilli:120|soy-sauce:15|honey:30|lemon:0.5|spring-onions:1|rice:300',
      'tandoori-traybake': 'chicken-thigh:800|yoghurt:300|lemon:0.5|curry-powder:15|paprika:8|cumin:4|chilli-powder:1|ginger:10|garlic:0.4|onion:300|pepper:2|naan:4|oil:30',
      'lemon-garlic-traybake': 'chicken-thigh:800|lemon:2|garlic:0.6|honey:30|mixed-herbs:4|paprika:4|potato:700|onion:300|stock-cube:1|green-beans:200|oil:20|salt-pepper:3',
      'pesto-chicken-pasta': 'pasta:400|chicken-breast:300|pesto:190|broccoli:360|oil:15|parmesan:30',
      'bacon-pesto-pasta': 'pasta:400|bacon:200|garlic:0.2|stock-cube:1|double-cream:150|peas:240|pesto:100|parmesan:60|oil:10',
      'lettuce-wraps': 'pork-mince:450|water-chestnuts:110|onion:80|spring-onions:1|ginger:15|garlic:0.2|mushrooms:60|iceberg:1|oil:20|oyster-sauce:30|white-wine:30|soy-sauce:15|sesame-oil:5|rice:200',
      'crispy-chicken-rice': 'chicken-breast:500|garlic-powder:3|paprika:3|cornflour:40|soy-sauce:45|oil:60|rice:300|plum-sauce:80',
    };
    for (const [id, old] of Object.entries(OLD)) {
      const i = s.recipes.findIndex((r) => r.id === id);
      const fresh = seed.recipes.find((r) => r.id === id);
      if (i >= 0 && fresh && sig(s.recipes[i]) === old) s.recipes[i] = fresh;
    }
    s.freezer = s.freezer || [];
    s.offers = s.offers || clone(DEFAULT_OFFERS);
    const thigh = s.ingredients.find((i) => i.id === 'chicken-thigh');
    const newThigh = seed.ingredients.find((i) => i.id === 'chicken-thigh');
    const paidFor = (s.priceLog || []).some((l) => l.id === 'chicken-thigh' || l.ingredientId === 'chicken-thigh');
    if (thigh && newThigh && !paidFor && Object.values(thigh.packs || {}).every((p) => +p.size === 1000)) thigh.packs = newThigh.packs;
  }
  if ((s.schema || 1) < 8) {
    // v8: sesame chicken mince (chicken mince, five spice, vinegar, sesame seeds).
    addNewSeed(s, seed);
  }
  if ((s.schema || 1) < 9) {
    // v9: lemongrass broth bowls (shallots or onion, lemongrass stalks or paste, sugar).
    addNewSeed(s, seed);
  }
  s.schema = SCHEMA;
  return s;
}

// Add seed recipes and ingredients this save has never had. Ones the user
// deleted stay deleted, because every seed id they have seen is remembered.
function addNewSeed(s, seed) {
  const seen = new Set(s.seedSeen || [...s.recipes.map((r) => r.id), ...s.ingredients.map((i) => i.id)]);
  const haveIng = new Set(s.ingredients.map((i) => i.id));
  for (const ing of seed.ingredients) if (!haveIng.has(ing.id) && !seen.has(ing.id)) s.ingredients.push(ing);
  const haveRec = new Set(s.recipes.map((r) => r.id));
  for (const r of seed.recipes) if (!haveRec.has(r.id) && !seen.has(r.id)) s.recipes.push(r);
  s.seedSeen = [...new Set([...seen, ...seed.recipes.map((r) => r.id), ...seed.ingredients.map((i) => i.id)])];
}

// --- Backup ---------------------------------------------------------------
export function exportJson(state) {
  return JSON.stringify({ app: 'home-meal-planner', exportedAt: now(), ...state }, null, 2);
}

export async function importJson(text) {
  const data = JSON.parse(text);
  if (!data || data.app !== 'home-meal-planner' || !Array.isArray(data.recipes) || !Array.isArray(data.ingredients)) {
    throw new Error('That file is not a Home Meal Planner backup.');
  }
  delete data.app; delete data.exportedAt;
  let s = normalise(data, data.supermarkets ? data : await loadSeed());
  if ((data.schema || 1) < SCHEMA) s = migrate(s, await loadSeed().catch(() => s));
  save(s);
  return s;
}
