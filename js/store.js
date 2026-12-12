// State storage.
//
// v1 keeps everything in localStorage. All reads and writes go through this
// module, so a Supabase backend can be added later as another implementation
// of the same small contract (load, save) without touching the screens.
// Every recipe and ingredient carries a stable `id` and an `updatedAt`
// timestamp, which is what a sync backend needs for last-write-wins merging.

import { clone, now } from './util.js';

const KEY = 'hmp:v1';
export const SCHEMA = 2;

export const DEFAULT_SETTINGS = {
  budget: 45,
  household: 4,
  store: 'lidl',
  compareStore: 'morrisons', // shown alongside on the plan; '' for none
  diets: [],      // e.g. ['vegetarian', 'gluten-free']
  dislikes: [],   // ingredient ids to avoid
};

export const DIETS = [
  ['vegetarian', 'Vegetarian'],
  ['vegan', 'Vegan'],
  ['pescatarian', 'Pescatarian'],
  ['gluten-free', 'Gluten-free'],
  ['dairy-free', 'Dairy-free'],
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
  s.schema = SCHEMA;
  return s;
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
