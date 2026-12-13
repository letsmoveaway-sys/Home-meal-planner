// Update prices from a supermarket receipt.
//
// Text comes either from the iPhone's Live Text (copy the text straight out
// of a receipt photo, the most accurate way) or from on-device OCR of a photo
// using Tesseract.js, loaded only when first needed.
//
// Receipt lines look like:
//   CHICKEN THIGH FILLETS        4.49 A
//   2 x 0.89                      1.78
//   0.735 kg @ £1.10/kg           0.81
//   Lidl Plus discount           -0.50
// We pull out item name, amount paid and quantity, then match names to
// ingredients. Confirmed matches are remembered, so each shop gets quicker.

import { matchIngredient } from './parse.js';

const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@7/dist/tesseract.esm.min.js';

export async function ocrImage(file, onProgress = () => {}) {
  const mod = await import(/* @vite-ignore */ TESSERACT);
  const Tesseract = mod.default || mod;
  const worker = await Tesseract.createWorker('eng', 1, {
    logger: (m) => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
  try {
    const { data } = await worker.recognize(file);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

const SKIP = /\b(sub\s*-?total|total|balance|to pay|amount due|card|visa|mastercard|maestro|amex|contactless|debit|credit|change|cash|vat|tax|savings?|you saved|points|clubcard|more card|nectar|lidl plus|loyalty|items?\s*sold|number of items|receipt|thank|tel|phone|www|store|manager|auth|merchant|terminal|aid\b|pan\b|date|time|refund|carrier bag|bag for life|bags?\b|coupon|voucher|offer applied)/i;
const STORE_HINTS = [['lidl', /\blidl\b/i], ['morrisons', /\bmorrisons\b/i], ['tesco', /\btesco\b/i], ['sainsburys', /\bsainsbury/i], ['asda', /\basda\b/i], ['aldi', /\baldi\b/i]];

export function guessStore(text) {
  return STORE_HINTS.find(([, re]) => re.test(text))?.[0] || null;
}

const money = (s) => parseFloat(String(s).replace(/[£\s]/g, '').replace(',', '.'));
const PRICE_END = /(-?\s?£?\s?\d{1,3}[.,]\d{2})\s*(?:[A-Z*#]{1,2})?\s*$/;

// Returns [{ name, paid, count, perKg, weightKg }]
export function parseReceipt(text) {
  const out = [];
  const lines = String(text).replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const line of lines) {
    const prev = out[out.length - 1];
    // "2 x 0.89" / "2 @ £0.89" (quantity line for the item above, or with a price at the end)
    const qty = line.match(/^(\d{1,2})\s*[x@]\s*£?(\d+[.,]\d{2})(?:\s+£?(\d+[.,]\d{2}))?/i);
    if (qty && prev && !prev.qtySet) {
      prev.count = +qty[1];
      prev.paid = qty[3] ? money(qty[3]) : Math.round(+qty[1] * money(qty[2]) * 100) / 100;
      prev.qtySet = true;
      continue;
    }
    // "0.735 kg @ £1.10/kg 0.81"
    const kg = line.match(/(\d+[.,]\d{1,3})\s*kg\s*@\s*£?(\d+[.,]\d{2})\s*\/\s*kg/i);
    const kgPrefix = kg ? line.slice(0, kg.index).trim() : '';
    if (kg && /[a-z]{2}/i.test(kgPrefix) && !SKIP.test(kgPrefix)) {
      const m = line.match(PRICE_END);
      out.push({ name: kgPrefix, paid: m ? money(m[1]) : 0, count: 1, weightKg: money(kg[1]), perKg: money(kg[2]) });
      continue;
    }
    if (kg && prev && !prev.perKg) {
      prev.weightKg = money(kg[1]);
      prev.perKg = money(kg[2]);
      const m = line.match(PRICE_END);
      if (m) prev.paid = money(m[1]);
      continue;
    }
    const m = line.match(PRICE_END);
    if (!m) continue;
    const price = money(m[1].replace(/\s/g, ''));
    let name = line.slice(0, m.index).replace(/^\d{4,}\s+/, '').replace(/[*#]+/g, ' ').trim();
    // A discount line takes money off the item above it.
    if (price < 0 || /^-/.test(m[1].trim())) {
      if (prev) prev.paid = Math.max(0, Math.round((prev.paid + price) * 100) / 100);
      continue;
    }
    if (!name || name.length < 2 || SKIP.test(name) || !/[a-z]{2}/i.test(name)) continue;
    // "2 CHOPPED TOMATOES 0.98" -> count 2
    let count = 1;
    const lead = name.match(/^(\d{1,2})\s*x?\s+(?=[a-z])/i);
    if (lead) { count = +lead[1]; name = name.slice(lead[0].length); }
    out.push({ name, paid: price, count });
  }
  return out.map(({ qtySet, ...r }) => r);
}

// Receipt shorthand -> words the ingredient matcher knows.
const ABBR = {
  chkn: 'chicken', chk: 'chicken', chick: 'chicken', thgh: 'thigh', thghs: 'thighs', flt: 'fillet', flts: 'fillets', fllt: 'fillet', fllts: 'fillets', fil: 'fillet', fils: 'fillets',
  brst: 'breast', brsts: 'breasts', mnce: 'mince', mnc: 'mince', bf: 'beef', saus: 'sausages', sausg: 'sausages', bcn: 'bacon', rshr: 'bacon', salmn: 'salmon', slmn: 'salmon',
  tom: 'tomatoes', toms: 'tomatoes', tmto: 'tomatoes', chpd: 'chopped', chop: 'chopped', pot: 'potatoes', pots: 'potatoes', ptto: 'potatoes', swt: 'sweet', onin: 'onions', onio: 'onions',
  crrt: 'carrots', crts: 'carrots', carr: 'carrots', mush: 'mushrooms', mshrm: 'mushrooms', mshrms: 'mushrooms', broc: 'broccoli', brcl: 'broccoli', pep: 'peppers', pepp: 'peppers', peprs: 'peppers',
  spin: 'spinach', spnch: 'spinach', grn: 'green', bns: 'beans', spr: 'spring', sprg: 'spring', onn: 'onions', lmn: 'lemons', lem: 'lemons',
  mlk: 'milk', skim: 'skimmed', ssk: 'semi skimmed milk', btr: 'butter', chs: 'cheese', chedd: 'cheddar', ched: 'cheddar', mat: 'mature', yog: 'yoghurt', yogh: 'yoghurt', yght: 'yoghurt', dbl: 'double', crm: 'cream', frfrg: 'free range',
  spag: 'spaghetti', spagh: 'spaghetti', psta: 'pasta', pen: 'penne', ndls: 'noodles', ndl: 'noodles', rce: 'rice', bsmti: 'basmati', lntl: 'lentils', lntls: 'lentils',
  ccnt: 'coconut', coco: 'coconut', chckp: 'chickpeas', chkpea: 'chickpeas', kdny: 'kidney', bkd: 'baked', psata: 'passata', tortl: 'tortilla', wrps: 'wraps', naans: 'naan',
  veg: 'vegetables', frzn: 'frozen', fsh: 'fish', fngr: 'fingers', fngrs: 'fingers', thai: 'thai', pst: 'paste', swtchl: 'sweet chilli', chilli: 'chilli', sce: 'sauce',
};

export const normName = (name) => String(name).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function expand(name) {
  return normName(name).split(' ').map((w) => ABBR[w] || w).join(' ');
}

export function matchReceiptLine(name, state) {
  const key = normName(name);
  const map = state.receiptMap || {};
  if (map[key] === '') return { id: '', remembered: true }; // you chose to ignore this line before
  const remembered = map[key];
  if (remembered && state.ingredients.some((i) => i.id === remembered)) return { id: remembered, remembered: true };
  const ing = matchIngredient(expand(name), state.ingredients);
  return ing ? { id: ing.id, remembered: false } : { id: '', remembered: false };
}

// Price of one pack, given what was paid for this receipt line.
export function packPriceFor(line, ing, store) {
  const pack = ing.packs?.[store] || Object.values(ing.packs || {})[0];
  if (line.perKg && ing.unit === 'g' && pack) return Math.round(line.perKg * (pack.size / 1000) * 100) / 100;
  return Math.round((line.paid / (line.count || 1)) * 100) / 100;
}
