// Kitchen-friendly amounts for the recipe page, shown after the ingredient
// name: "Onions 2 medium (300g)", "Chopped tomatoes 2 tins (800g)",
// "Soy sauce 3 tbsp", "Garlic 3 cloves". Quantities are stored in the
// ingredient's own unit (g, ml or items); this only changes how they read.

// count: weight (or volume) of one, with its name. tin/jar/bag: by the container.
// tsp: grams per teaspoon, shown as tsp or tbsp. spoon: liquid shown in spoons when small.
const M = {
  onion: { per: 150, one: 'medium', many: 'medium' },
  carrot: { per: 100, one: 'medium', many: 'medium' },
  potato: { per: 200, one: 'medium', many: 'medium' },
  'sweet-potato': { per: 250, one: 'medium', many: 'medium' },
  broccoli: { per: 360, one: 'head', many: 'heads' },
  leek: { per: 250, one: 'medium', many: 'medium' },
  'puff-pastry': { per: 320, one: 'sheet', many: 'sheets' },
  'stir-fry-sauce': { per: 120, one: 'pouch', many: 'pouches' },
  shallots: { per: 30, one: '', many: '' },
  lemongrass: { one: 'stalk', many: 'stalks' },
  celery: { per: 40, one: 'stick', many: 'sticks' },
  'chicken-thigh': { per: 100, one: '', many: '', about: true },
  'chicken-breast': { per: 150, one: '', many: '', about: true },
  salmon: { per: 120, one: 'fillet', many: 'fillets', about: true },
  'white-fish': { per: 130, one: 'fillet', many: 'fillets', about: true },
  bacon: { per: 25, one: 'rasher', many: 'rashers', about: true },
  spinach: { per: 240, one: 'bag', many: 'bags' },
  'green-beans': { per: 200, one: 'pack', many: 'packs' },
  'chopped-tomatoes': { per: 400, one: 'tin', many: 'tins' },
  'kidney-beans': { per: 400, one: 'tin', many: 'tins' },
  chickpeas: { per: 400, one: 'tin', many: 'tins' },
  'baked-beans': { per: 415, one: 'tin', many: 'tins' },
  'coconut-milk': { per: 400, one: 'tin', many: 'tins' },
  'water-chestnuts': { per: 140, one: 'tin', many: 'tins' },
  passata: { per: 500, one: 'carton', many: 'cartons' },
  pesto: { per: 190, one: 'jar', many: 'jars' },
  'double-cream': { per: 300, one: 'pot', many: 'pots' },
  stuffing: { per: 170, one: 'pack', many: 'packs' },
  // items
  pepper: { one: '', many: '' },
  eggs: { one: '', many: '' },
  tuna: { one: 'tin', many: 'tins' },
  lemon: { one: '', many: '' },
  'spring-onions': { one: 'bunch', many: 'bunches' },
  iceberg: { one: '', many: '' },
  'whole-chicken': { one: '', many: '' },
  wraps: { one: '', many: '' },
  naan: { one: '', many: '' },
  'yorkshire-puddings': { one: '', many: '' },
  'fish-fingers': { one: '', many: '' },
  'pork-sausages': { one: '', many: '' },
  'stock-cube': { one: '', many: '' },
  garlic: { cloves: 10 }, // stored in bulbs
  'salt-pepper': { taste: true },
  // spoons (grams per teaspoon)
  'tomato-puree': { tsp: 5 }, 'peanut-butter': { tsp: 5 }, 'five-spice': { tsp: 2.5 }, 'lemongrass-paste': { tsp: 5 }, sugar: { tsp: 4 }, 'sesame-seeds': { tsp: 3 }, honey: { tsp: 7 }, flour: { tsp: 3 }, cornflour: { tsp: 3 },
  butter: { tsp: 5, upTo: 45 }, ginger: { tsp: 5 }, 'thai-curry-paste': { tsp: 5 },
  'curry-powder': { tsp: 2.5 }, paprika: { tsp: 2.5 }, cumin: { tsp: 2 }, 'chilli-powder': { tsp: 2.5 },
  'garlic-powder': { tsp: 3 }, 'mixed-herbs': { tsp: 1 }, gravy: { tsp: 4 }, parmesan: { tsp: 2, upTo: 20 },
};

const FRAC = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
export function nice(n, step = 0.5) {
  let q = Math.round(n / step) * step;
  if (q === 0) q = step;
  const whole = Math.floor(q + 1e-9);
  const part = +(q - whole).toFixed(2);
  if (!part) return String(whole);
  const f = FRAC[part] || part.toString().slice(1);
  return whole ? `${whole}${f}` : f;
}
const plural = (q, one, many) => (q > 1 + 1e-9 ? many : one);
const weight = (qty, unit) => {
  const q = Math.round(qty);
  if (unit === 'ml') return q >= 1000 ? `${+(q / 1000).toFixed(2)}L` : `${q}ml`;
  return q >= 1000 ? `${+(q / 1000).toFixed(2)}kg` : `${q}g`;
};

function spoons(tsp) {
  if (tsp >= 2.75) { const t = tsp / 3; return `${nice(t)} tbsp`; }
  return `${nice(tsp, tsp < 1 ? 0.25 : 0.5)} tsp`;
}

// { main, extra }: main is what to show, extra (optional) the exact weight.
// packSize: the pack you buy at your supermarket. Meat and fish that come to
// whole packs read as packs: "1 pack (650g, about 4)".
export function friendlyQty(ing, qty, packSize) {
  const m = M[ing.id];
  const unit = ing.unit;
  if (packSize > 0 && unit !== 'each' && ing.aisle === 'Meat & fish') {
    const n = qty / packSize;
    if (n >= 0.98 && Math.abs(n - Math.round(n)) < 0.02) {
      const k = Math.round(n);
      const count = m?.per ? Math.round(qty / m.per) : 0;
      return { main: `${k} pack${k === 1 ? '' : 's'}`, extra: `${weight(qty, unit)}${count > 1 ? `, about ${count}${m.one ? ' ' + m.many : ''}` : ''}` };
    }
  }
  if (m?.taste) return { main: 'to taste' };
  if (m?.cloves) {
    const c = Math.max(1, Math.round(qty * m.cloves));
    return { main: `${c} clove${c === 1 ? '' : 's'}` };
  }
  if (m?.tsp && (!m.upTo || qty <= m.upTo)) return { main: spoons(qty / m.tsp), extra: weight(qty, unit) };
  if (m?.per) {
    const n = qty / m.per;
    const step = n < 1 && !m.about ? 0.25 : 0.5;
    const q = Math.round(n / step) * step || step;
    return { main: `${m.about ? 'about ' : ''}${nice(n, step)} ${plural(q, m.one, m.many)}`.trim(), extra: weight(qty, unit) };
  }
  if (unit === 'each') {
    return { main: `${nice(qty, qty < 1 ? 0.25 : 0.5)} ${m ? plural(qty, m.one, m.many) : ''}`.trim() };
  }
  // Small amounts of liquid read better in spoons.
  if (unit === 'ml' && qty <= 75) return { main: spoons(qty / 5), extra: weight(qty, unit) };
  return { main: weight(qty, unit) };
}
