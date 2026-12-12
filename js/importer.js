// Import a recipe from a web page link.
//
// Most recipe sites (BBC Good Food, Jamie Oliver, Tesco Real Food, Mob,
// supermarket sites, food blogs) publish the recipe as schema.org "Recipe"
// data inside the page, for Google. We read that: name, servings, time,
// ingredient lines and method steps.
//
// A static site can't load another website's page directly (browsers block
// it), so the page is fetched through public read-only proxies. Only the
// recipe link is sent to them. If every route fails, the app asks you to
// copy the recipe text and paste it instead.

import { splitRecipeText } from './parse.js';

const ROUTES = [
  { name: 'allorigins', url: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`, kind: 'html' },
  { name: 'corsproxy', url: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`, kind: 'html' },
  { name: 'jina', url: (u) => `https://r.jina.ai/${u}`, kind: 'text' },
];

async function fetchWithTimeout(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally { clearTimeout(t); }
}

export function normaliseUrl(input) {
  const s = String(input || '').trim().match(/https?:\/\/\S+/i)?.[0] || String(input || '').trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return /\./.test(u.hostname) ? u.href : null;
  } catch { return null; }
}

// Returns { name, servings, minutes, ingLines, method, source } or throws.
export async function importFromUrl(url) {
  let lastErr = null;
  for (const r of ROUTES) {
    try {
      const body = await fetchWithTimeout(r.url(url));
      const rec = r.kind === 'html' ? recipeFromHtml(body) : recipeFromText(body);
      if (rec && rec.ingLines.length) return { ...rec, source: url };
    } catch (e) { lastErr = e; }
  }
  throw new Error(lastErr?.name === 'AbortError' || lastErr ? 'Couldn’t load that page' : 'No recipe found on that page');
}

// ---------------------------------------------------------------- HTML ----
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', hellip: '…' };
export const decode = (s) => String(s ?? '')
  .replace(/&(#x?[0-9a-f]+|[a-z]+\d*);/gi, (m, e) => (e[0] === '#'
    ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1))
    : ENT[e.toLowerCase()] ?? m))
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function* walk(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
  yield node;
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement']) if (node[k]) yield* walk(node[k]);
}

const isRecipe = (n) => [].concat(n['@type'] || []).some((t) => String(t).toLowerCase() === 'recipe');

export function recipeFromHtml(html) {
  const blocks = [...String(html).matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const [, json] of blocks) {
    let data;
    try { data = JSON.parse(json.trim()); } catch {
      try { data = JSON.parse(json.trim().replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    }
    for (const n of walk(data)) if (isRecipe(n)) return fromSchema(n);
  }
  // Microdata fallback: itemprop="recipeIngredient"
  const ing = [...String(html).matchAll(/itemprop=["'](?:recipeIngredient|ingredients)["'][^>]*>([\s\S]*?)<\/(?:li|span|p|div)>/gi)].map((m) => decode(m[1])).filter(Boolean);
  if (ing.length) {
    const name = decode(String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
    const steps = [...String(html).matchAll(/itemprop=["']recipeInstructions["'][^>]*>([\s\S]*?)<\/(?:li|div|ol|p)>/gi)].map((m) => decode(m[1])).filter(Boolean);
    return { name, servings: null, minutes: null, ingLines: ing, method: steps };
  }
  return null;
}

function steps(instr) {
  const out = [];
  const add = (x) => {
    if (!x) return;
    if (typeof x === 'string') {
      // Some sites put the whole method in one string with line breaks or <p> tags.
      String(x).split(/<\/p>|<br\s*\/?>|\n+/i).map(decode).filter(Boolean).forEach((s) => out.push(s));
    } else if (Array.isArray(x)) x.forEach(add);
    else if (x.itemListElement) add(x.itemListElement);
    else add(x.text || x.name);
  };
  add(instr);
  return out.map((s) => s.replace(/^(step\s*)?\d+[.):]?\s+/i, ''));
}

export function isoMinutes(d) {
  const m = String(d || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return null;
  const mins = (+(m[1] || 0)) * 1440 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
  return mins || null;
}

function fromSchema(n) {
  const yieldVal = [].concat(n.recipeYield || [])[0];
  const servings = parseInt(String(yieldVal ?? '').match(/\d+/)?.[0], 10) || null;
  const minutes = isoMinutes(n.totalTime) || ((isoMinutes(n.prepTime) || 0) + (isoMinutes(n.cookTime) || 0)) || null;
  return {
    name: decode(n.name || n.headline || ''),
    servings,
    minutes,
    ingLines: [].concat(n.recipeIngredient || n.ingredients || []).map(decode).filter(Boolean),
    method: steps(n.recipeInstructions),
  };
}

// ---------------------------------------------------------------- Text ----
// The reader route returns the page as plain text/markdown.
export function recipeFromText(text) {
  const clean = String(text)
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').replace(/^\s*(?:[-*+]|\d+\.)\s+(?=\D)/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim())
    .join('\n');
  if (!/^\s*ingredients?\s*:?\s*$/im.test(clean)) return null; // too unreliable without a heading
  const title = clean.match(/^Title:\s*(.+)$/m)?.[1] || '';
  const r = splitRecipeText(clean);
  if (!r.ingLines.length) return null;
  return { name: title || r.name, servings: r.servings, minutes: null, ingLines: r.ingLines.slice(0, 40), method: r.method.slice(0, 30) };
}
