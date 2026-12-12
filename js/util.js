// Small shared helpers.

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const money = (n) => '£' + (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

export const now = () => new Date().toISOString();

export function slug(text) {
  const base = String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
  return base.slice(0, 40) + '-' + Math.random().toString(36).slice(2, 6);
}

export const clone = (x) => JSON.parse(JSON.stringify(x));

// "500g", "1.5kg", "250ml", "2.3L", "3"
export function qtyLabel(qty, unit) {
  const q = Math.round(qty * 100) / 100;
  if (unit === 'g') return q >= 1000 ? `${+(q / 1000).toFixed(2)}kg` : `${Math.round(q)}g`;
  if (unit === 'ml') return q >= 1000 ? `${+(q / 1000).toFixed(2)}L` : `${Math.round(q)}ml`;
  return `${+q.toFixed(2)}`;
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
