// Turn pasted recipe text into a recipe draft.
//
// Works with a whole recipe copied from a website or notes app:
//
//   Chicken curry                <- first line becomes the name
//   Serves 4
//   Ingredients
//   500g chicken thighs, diced
//   2 onions
//   1 tin chopped tomatoes
//   Method
//   1. Fry the onions...
//
// or with just an ingredient list, one per line.

const FRACTIONS = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };

const UNIT_WORDS = [
  ['kg', ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms']],
  ['g', ['g', 'gr', 'gram', 'grams', 'grammes']],
  ['l', ['l', 'litre', 'litres', 'liter', 'liters', 'ltr']],
  ['ml', ['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters']],
  ['tbsp', ['tbsp', 'tbsps', 'tablespoon', 'tablespoons', 'tbs', 'tbl']],
  ['tsp', ['tsp', 'tsps', 'teaspoon', 'teaspoons']],
  ['clove', ['clove', 'cloves']],
  ['pack', ['tin', 'tins', 'can', 'cans', 'pack', 'packs', 'packet', 'packets', 'jar', 'jars', 'bag', 'bags', 'carton', 'cartons', 'pot', 'pots', 'bottle', 'bottles']],
  ['handful', ['handful', 'handfuls']],
  ['pinch', ['pinch', 'pinches', 'dash', 'splash', 'drizzle']],
  ['cup', ['cup', 'cups', 'mug', 'mugs']],
];
const UNIT_OF = new Map(UNIT_WORDS.flatMap(([u, ws]) => ws.map((w) => [w, u])));

const STOP = new Set(('a an of the and or to for with into about approx roughly fresh freshly large small medium big '
  + 'finely roughly thinly chopped diced sliced grated minced crushed peeled deseeded trimmed halved quartered cubed '
  + 'cut pieces piece chunks chunk strips beaten drained rinsed cooked uncooked dried frozen tinned canned '
  + 'optional serve serving to taste plus extra x each lean free range boneless skinless').split(' '));

const singular = (w) => (w.length > 3 && w.endsWith('es') && /(oes|ches|shes)$/.test(w) ? w.slice(0, -2)
  : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

const words = (s) => String(s).toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter(Boolean).map(singular);

function num(tok) {
  if (tok == null) return NaN;
  if (FRACTIONS[tok] != null) return FRACTIONS[tok];
  const mixed = tok.match(/^(\d+)([½⅓⅔¼¾⅛])$/);
  if (mixed) return +mixed[1] + FRACTIONS[mixed[2]];
  const frac = tok.match(/^(\d+)\/(\d+)$/);
  if (frac) return +frac[1] / +frac[2];
  const range = tok.match(/^(\d+(?:\.\d+)?)[-–](\d+(?:\.\d+)?)$/);
  if (range) return +range[1];
  return /^\d+(\.\d+)?$/.test(tok) ? +tok : NaN;
}

// "2 x 400g tins chopped tomatoes" -> { count: 2, amount: 400, unit: 'g', pack: true, text: 'chopped tomatoes' }
export function parseLine(raw) {
  let line = String(raw).replace(/^[\s•·*\-–—▢☐□]+/, '').replace(/\(.*?\)/g, ' ').trim();
  line = line.replace(/(\d)\s*([½⅓⅔¼¾⅛])/g, '$1$2').replace(/(\d)([a-zA-Z])/g, '$1 $2');
  const toks = line.replace(/^(a|an)\s+/i, '1 ').split(/\s+/);
  let count = NaN;
  let amount = NaN;
  let unit = null;
  let pack = false;
  let i = 0;

  const n1 = num(toks[i]);
  if (!isNaN(n1)) {
    i++;
    // "1 1/2"
    const n2 = num(toks[i]);
    if (/^\d+\/\d+$/.test(toks[i] || '') && !isNaN(n2)) { amount = n1 + n2; i++; } else amount = n1;
    // "2 x 400 g"
    if (/^x$/i.test(toks[i] || '') && !isNaN(num(toks[i + 1]))) { count = amount; amount = num(toks[i + 1]); i += 2; }
  }
  let packWord = null;
  const w1 = (toks[i] || '').toLowerCase().replace(/\.$/, '');
  const u = UNIT_OF.get(w1);
  if (u) { unit = u; if (u === 'pack') packWord = w1; i++; }
  // "400g tin" / "2 tins"
  const w2 = (toks[i] || '').toLowerCase();
  if (UNIT_OF.get(w2) === 'pack') { pack = true; packWord = w2; i++; if (!unit) unit = 'pack'; }
  if (unit === 'pack') pack = true;
  if (/^of$/i.test(toks[i] || '')) i++;

  const text = toks.slice(i).join(' ').split(/,|;| - | – /)[0].trim();
  // "3 garlic cloves": the unit comes after the name
  if (!unit && /\bcloves?\b/i.test(text)) unit = 'clove';
  return { raw: String(raw).trim(), count: isNaN(count) ? 1 : count, amount, unit, pack, packWord, text: text || line };
}

// Words that mean a line is about something else: "butter beans" is not butter.
const EXCLUDE = {
  butter: ['bean', 'peanut', 'buttermilk', 'nut'],
  cheddar: ['cream', 'goat', 'feta', 'halloumi', 'mozzarella', 'parmesan', 'ricotta', 'paneer', 'cottage'],
  milk: ['coconut', 'buttermilk', 'condensed', 'evaporated'],
  'chicken-thigh': ['stock'], 'chicken-breast': ['stock'], 'beef-mince': ['stock', 'pork', 'lamb', 'turkey'],
  'chopped-tomatoes': ['puree', 'paste', 'sun', 'cherry', 'ketchup', 'fresh'],
  onion: ['spring', 'powder'], garlic: ['powder', 'granule', 'bread'],
  eggs: ['noodle'], pepper: ['black', 'salt', 'chilli', 'cayenne', 'white', 'peppercorn'],
  rice: ['noodle', 'vinegar', 'wine', 'paper'], potato: ['sweet'], oil: ['coconut', 'sesame'],
  'pork-sausages': ['chorizo'], 'red-lentils': ['green', 'puy', 'brown'], yoghurt: ['coconut'],
  'stock-cube': ['pot'], spinach: [], pasta: ['sauce'],
};

// Best matching ingredient for some text, or null.
export function matchIngredient(text, ingredients) {
  const have = words(text).filter((w) => !STOP.has(w));
  if (!have.length) return null;
  const set = new Set(have);
  const joined = ' ' + have.join(' ') + ' ';
  let best = null;
  for (const ing of ingredients) {
    if ((EXCLUDE[ing.id] || []).some((w) => set.has(w))) continue;
    for (const name of [ing.name, ...(ing.aliases || [])]) {
      const want = words(name).filter((w) => !STOP.has(w));
      if (!want.length) continue;
      const hits = want.filter((w) => set.has(w)).length;
      if (!hits) continue;
      let score = hits / want.length;
      if (joined.includes(' ' + want.join(' ') + ' ')) score += 0.5 + want.length * 0.1; // whole phrase
      score -= (have.length - hits) * 0.02; // prefer tighter matches
      if (score >= 0.6 && (!best || score > best.score)) best = { ing, score };
    }
  }
  return best?.ing || null;
}

// Convert a parsed line into a quantity in the ingredient's own unit.
// Returns null when there is no sensible guess, so the user types it.
export function toQty(p, ing, store) {
  const pk = ing.packs?.[store] || Object.values(ing.packs || {})[0];
  const packSize = pk ? +pk.size : null;
  const n = isNaN(p.amount) ? null : p.amount;
  const byWeight = ing.unit === 'g' || ing.unit === 'ml';
  let q = null;

  if (p.unit === 'kg' || p.unit === 'l') q = n * 1000;
  else if (p.unit === 'g' || p.unit === 'ml') q = n;
  else if (p.unit === 'tbsp') q = (n ?? 1) * 15;
  else if (p.unit === 'tsp') q = (n ?? 1) * 5;
  else if (p.unit === 'pinch') q = 1;
  else if (p.unit === 'handful') q = (n ?? 1) * 30;
  else if (p.unit === 'cup') q = (n ?? 1) * 240;

  if (q != null) {
    q *= p.count;
    if (byWeight) return round(q);
    // weight given for something we count (eggs, tins of tuna, peppers)
    if (p.pack && !['tbsp', 'tsp', 'pinch'].includes(p.unit)) return round(p.count);
    if (ing.itemWeight) return round(Math.max(q / ing.itemWeight, 0.1));
    return ing.staple ? 0.1 : 1;
  }
  if (p.unit === 'clove') return ing.unit === 'each' ? round((n ?? 1) * 0.1) : round((n ?? 1) * 5);
  if (p.unit === 'pack') {
    const k = (n ?? 1) * p.count;
    if (byWeight) return packSize ? round(k * packSize) : null;
    // "1 tin tuna" is one item; "1 pack wraps" is a whole pack of them
    return /^(tin|can)/.test(p.packWord || '') || !packSize ? round(k) : round(k * packSize);
  }
  // A bare number: "2 onions", "3 eggs", "1 broccoli"
  if (n != null) {
    if (!byWeight) return round(n * p.count);
    if (ing.eachWeight) return round(n * p.count * ing.eachWeight);
    return packSize ? round(n * p.count * packSize) : null;
  }
  // No amount at all: a little of a staple, otherwise ask.
  if (ing.staple) return byWeight ? 5 : 0.1;
  return null;
}

const round = (x) => Math.round(x * 100) / 100;

const HEAD_ING = /^\s*(ingredients?|you(?:'|’)?ll need|what you need)\s*:?\s*$/i;
const HEAD_METHOD = /^\s*(method|instructions?|directions?|steps?|how to make( it)?|preparation)\s*:?\s*$/i;
const SERVES = /\b(?:serves|servings?|feeds|makes)\s*:?\s*(\d+)/i;

export function splitRecipeText(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').map((l) => l.trim());
  let name = '';
  let servings = null;
  const ingLines = [];
  const method = [];
  let mode = 'auto';
  const hasIngHead = lines.some((l) => HEAD_ING.test(l));
  const hasMethodHead = lines.some((l) => HEAD_METHOD.test(l));

  for (const l of lines) {
    if (!l) continue;
    const sv = l.match(SERVES);
    if (sv && l.length < 40) { servings = +sv[1]; continue; }
    if (HEAD_ING.test(l)) { mode = 'ing'; continue; }
    if (HEAD_METHOD.test(l)) { mode = 'method'; continue; }
    if (mode === 'method') { method.push(l.replace(/^(step\s*)?\d+[.):]?\s*/i, '')); continue; }
    if (mode === 'ing') { ingLines.push(l); continue; }
    // Before any heading: a first line without a number is the name when headings follow.
    if (!name && hasIngHead && !/\d/.test(l)) { name = l; continue; }
    if (!name && !hasIngHead && !ingLines.length && !/^\s*[\d½¼¾⅓]/.test(l) && lines.filter(Boolean).length > 2 && !looksLikeIngredient(l)) { name = l; continue; }
    if (hasMethodHead || looksLikeIngredient(l)) ingLines.push(l); else method.push(l);
  }
  return { name, servings, ingLines, method };
}

const looksLikeIngredient = (l) => l.length < 70 && !/[.!?]$/.test(l);
