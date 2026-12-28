// Home Meal Planner: screens, routing and events.

import * as store from './store.js';
import { DIETS } from './store.js';
import { DAYS, esc, money, qtyLabel, slug, now, clone } from './util.js';
import { ingredientMap, recipeMap, portionCost, packFor, scaleFor, planRecipeIds, basket, isBatch, freezerWaiting, startNextWeek, leftovers, planKeys, LEFTOVER } from './pricing.js';
import { autoPlan, rankForSlot, eligible, PROTEINS } from './planner.js';
import { currentBasket, byAisle, listLines, applyPaid, itemLine } from './shopping.js';
import { shortcutUrl, copyText, SHORTCUT_NAME } from './ios.js';
import { parseLine, matchIngredient, toQty, splitRecipeText } from './parse.js';
import { importFromUrl, normaliseUrl } from './importer.js';
import { friendlyQty } from './measures.js';
import { ocrImage, parseReceipt, guessStore, matchReceiptLine, packPriceFor, normName } from './receipt.js';

let state = null;
const ui = { recipeQuery: '', priceQuery: '', paidMode: false, draft: null };

const $view = document.getElementById('view');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

const ICON = {
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M7 7h12l-3-3M17 17H5l3 3"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};

const TAG_LABEL = { easy: 'easy night', batch: 'batch cook' };
const tagHtml = (t) => `<span class="tag ${t === 'easy' || t === 'batch' ? 'easy' : ''}">${esc(TAG_LABEL[t] || t)}</span>`;
const ratingHtml = (r) => (r.rating ? `<span class="rating" title="${esc(r.sourceName || '')}">★ ${r.rating.toFixed(2)} <span class="muted">(${Number(r.ratingCount || 0).toLocaleString('en-GB')})</span></span>` : '');
const storeName = (id = state.settings.store) => state.supermarkets.find((s) => s.id === id)?.name || id;
const persist = () => store.save(state);

function toast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $toast.hidden = true; }, 2600);
}

function openSheet(title, body) {
  $sheet.innerHTML = `<div class="sheet-head"><h3>${esc(title)}</h3><button class="icon-btn" data-act="close-sheet" aria-label="Close">${ICON.x}</button></div><div class="sheet-body">${body}</div>`;
  if (!$sheet.open) $sheet.showModal();
}
const closeSheet = () => { if ($sheet.open) $sheet.close(); };
$sheet.addEventListener('click', (e) => { if (e.target === $sheet) closeSheet(); });

// ---------------------------------------------------------------- Plan ----
function viewPlan() {
  const ings = ingredientMap(state);
  const recipes = recipeMap(state);
  const { total, staples, offers: deals } = basket(state, planRecipeIds(state));
  const budget = Number(state.settings.budget) || 0;
  const pct = budget ? Math.min(100, (total / budget) * 100) : 0;
  const over = total > budget;
  const filled = state.plan.days.filter((d) => d.recipeId).length;
  const cmp = state.settings.compareStore;
  const cmpBasket = cmp && cmp !== state.settings.store && filled
    ? basket({ ...state, settings: { ...state.settings, store: cmp } }, planRecipeIds(state)) : null;
  const cmpTotal = cmpBasket?.total ?? null;

  const keys = planKeys(state.plan.days, recipes);
  const days = state.plan.days.map((d, i) => {
    const r = d.recipeId && recipes.get(d.recipeId);
    const fromLeftovers = keys[i]?.startsWith(LEFTOVER);
    if (!r) {
      return `<li class="card day empty tap" data-act="pick" data-day="${i}">
        <div class="grow"><div class="dname">${DAYS[i]}</div><div class="meal">+ Choose a dinner</div></div></li>`;
    }
    const meta = d.freezer
      ? `<span class="tag easy">from the freezer</span> · reheat${portionCost(state, r, ings, { freezer: true }) > 0.005 ? ` + ${money(portionCost(state, r, ings, { freezer: true }))} fresh` : ''}`
      : fromLeftovers
        ? `${money(portionCost(state, r, ings, { leftover: true }))} of ingredients · ${r.minutes || '?'} min · <span class="tag easy">uses leftovers</span> from ${esc(recipes.get(r.leftoverOf)?.name || '')}`
      : isBatch(r)
        ? `${money(portionCost(state, r, ings))} for 2 dinners · ${r.minutes || '?'} min · <span class="tag easy">batch cook</span> half goes in the freezer`
        : `${money(portionCost(state, r, ings))} of ingredients · ${r.minutes || '?'} min${(r.tags || []).includes('easy') ? ' · <span class="tag easy">easy night</span>' : ''}`;
    return `<li class="card day">
      <div class="grow tap" data-act="open-recipe" data-id="${esc(r.id)}">
        <div class="dname">${DAYS[i]}</div>
        <div class="meal">${esc(r.name)}</div>
        <div class="meta">${meta}</div>
      </div>
      <button class="icon-btn ${d.locked ? 'on' : ''}" data-act="lock" data-day="${i}" aria-label="${d.locked ? 'Unlock' : 'Lock'} ${DAYS[i]}" aria-pressed="${d.locked}">${d.locked ? ICON.lock : ICON.unlock}</button>
      <button class="icon-btn" data-act="pick" data-day="${i}" aria-label="Change ${DAYS[i]}">${ICON.swap}</button>
      <button class="icon-btn" data-act="clear-day" data-day="${i}" aria-label="Clear ${DAYS[i]}">${ICON.x}</button>
    </li>`;
  }).join('');

  return `
  <header class="top"><div><h1>This week</h1><div class="sub">${filled} of 7 dinners · ${esc(storeName())} · ${state.settings.household} people</div></div></header>
  <section class="card budget">
    <div class="row spread"><span class="big">${money(total)}</span><span class="muted">of ${money(budget)}</span></div>
    <div class="meter ${over ? 'over' : ''}"><i style="width:${pct}%"></i></div>
    <div class="small">${over ? `<span class="over-text">${money(total - budget)} over budget</span>` : `${money(budget - total)} left`} · whole packs from the shopping list${staples.length ? ', pantry staples not included' : ''}</div>
    ${deals.length ? `<div class="small compare">Includes ${deals.map((d) => `${esc(d.offer.name)} (saves ${money(d.saving)})`).join(', ')}</div>` : ''}
    ${cmpTotal != null ? `<div class="small compare">Same week at ${esc(storeName(cmp))}${cmpBasket.offers.length ? ` with ${cmpBasket.offers.map((d) => esc(d.offer.name)).join(', ')}` : ''}: <strong>${money(cmpTotal)}</strong> ${cmpTotal < total ? `<span class="tag">${money(total - cmpTotal)} cheaper</span>` : cmpTotal > total ? `<span class="muted">(${money(cmpTotal - total)} more)</span>` : ''}</div>` : ''}
  </section>
  <div class="btns">
    <button class="btn primary" data-act="autoplan">Fill my week under ${money(budget)}</button>
  </div>
  <ul class="list">${days}</ul>
  ${filled ? wasteHtml(recipes) : ''}
  ${freezerHtml(recipes)}
  <div class="btns"><button class="btn ghost" data-act="clear-week">Clear unlocked days</button><button class="btn ghost" data-act="start-week">Start next week</button></div>
  <p class="small muted">Lock a dinner to keep it when you auto-plan. Auto-plan prefers meals that share ingredients, so fewer packs go to waste. When the week is done, tap Start next week: batch-cooked dinners go in the freezer and are planned in for the following week.</p>`;
}

// Fresh food the plan leaves over, with dinners that would use it up.
function wasteHtml(recipes) {
  const left = leftovers(state).slice(0, 5);
  if (!left.length) return `<p class="small muted waste-ok">No fresh food left over this week. Nice.</p>`;
  const planned = new Set(state.plan.days.map((d) => d.recipeId));
  const total = left.reduce((n, it) => n + it.value, 0);
  const rows = left.map((it) => {
    const f = friendlyQty(it.ing, it.leftover, it.size);
    const uses = state.recipes.filter((r) => !planned.has(r.id) && r.ingredients.some((x) => x.id === it.ing.id)).slice(0, 2);
    return `<li class="item"><span class="grow"><span class="name">${esc(it.ing.name.replace(/\s*\([^)]*\)\s*$/, ''))}</span> ${esc(f.main)}${f.extra && f.extra !== f.main ? ` <span class="muted">(${esc(f.extra)})</span>` : ''}
      ${uses.length ? `<br><span class="small muted">Use it in ${uses.map((r) => `<a href="#recipe/${esc(r.id)}">${esc(r.name)}</a>`).join(' or ')}</span>` : ''}</span>
      <span class="small muted">${money(it.value)}</span></li>`;
  }).join('');
  return `<h2>Left over this week <span class="small muted">about ${money(total)} of fresh food</span></h2>
  <ul class="card list">${rows}</ul>
  <p class="small muted">Swap a dinner for one that uses these up, or freeze them. Auto-plan already picks dinners that share fresh ingredients.</p>`;
}

function offerSheet(n) {
  const o = n === 'new' ? { name: '', store: state.settings.compareStore || state.settings.store, count: 3, price: 10, items: [] } : state.offers[+n];
  const items = state.ingredients.filter((i) => !i.staple)
    .sort((a, b) => (b.aisle === 'Meat & fish') - (a.aisle === 'Meat & fish') || a.name.localeCompare(b.name));
  openSheet(n === 'new' ? 'Add an offer' : 'Edit offer', `
    <label class="field"><span>Name</span><input data-offer="name" value="${esc(o.name)}" placeholder="Meat 3 for £10"></label>
    <div class="grid3">
      <label class="field"><span>Shop</span><select data-offer="store">${state.supermarkets.map((m) => `<option value="${m.id}" ${m.id === o.store ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Buy</span><input data-offer="count" type="number" inputmode="numeric" min="2" step="1" value="${esc(o.count)}"></label>
      <label class="field"><span>For £</span><input data-offer="price" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(o.price)}"></label>
    </div>
    <p class="small muted">Which items count towards it?</p>
    <div class="chips">${items.map((i) => `<button type="button" class="chip diet ${(o.items || []).includes(i.id) ? 'on' : ''}" data-act="offer-item" data-id="${esc(i.id)}" aria-pressed="${(o.items || []).includes(i.id)}">${esc(i.name)}</button>`).join('')}</div>
    <div class="btns"><button class="btn primary" data-act="offer-save" data-n="${n}">Save offer</button>${n === 'new' ? '' : `<button class="btn danger" data-act="offer-delete" data-n="${n}">Delete</button>`}</div>`);
}

// Batch dinners in the freezer, and the ones not on this week's plan yet.
function freezerHtml(recipes) {
  const all = (state.freezer || []).filter((f) => recipes.has(f.recipeId));
  if (!all.length) return '';
  const waiting = freezerWaiting(state);
  const rows = all.map((f, n) => {
    const r = recipes.get(f.recipeId);
    const planned = !waiting.includes(f);
    return `<li class="item"><span class="grow"><span class="name">${esc(r.name)}</span> <span class="small muted">${planned ? 'on the plan' : 'not planned yet'}</span></span>
      ${planned ? '' : `<button class="btn sm" data-act="freezer-plan" data-n="${n}">Add</button>`}
      <button class="icon-btn" data-act="freezer-remove" data-n="${n}" aria-label="Remove ${esc(r.name)} from the freezer">${ICON.x}</button></li>`;
  }).join('');
  return `<h2>In the freezer</h2><ul class="card list">${rows}</ul>`;
}

function pickSheet(day) {
  const ranked = rankForSlot(state, day);
  const current = state.plan.days[day].recipeId;
  const recipes = recipeMap(state);
  const frozen = [...new Set((state.freezer || []).map((f) => f.recipeId))].filter((id) => recipes.has(id));
  const fromFreezer = frozen.map((id) => `
    <button class="card pick" data-act="choose" data-day="${day}" data-id="${esc(id)}" data-freezer="1">
      <span class="grow"><strong>${esc(recipes.get(id).name)}</strong> <span class="tag easy">from the freezer</span><br>
      <span class="small muted">Reheat${(recipes.get(id).fresh || []).length ? ' and cook fresh ' + esc(recipes.get(id).fresh.map((x) => state.ingredients.find((i) => i.id === x)?.name.toLowerCase() || x).join(', ')) : ''}</span></span>
    </button>`).join('');
  const body = fromFreezer + ranked.map(({ recipe, adds, ok }) => `
    <button class="card pick ${ok ? '' : 'no'}" data-act="choose" data-day="${day}" data-id="${esc(recipe.id)}">
      <span class="grow"><strong>${esc(recipe.name)}</strong>${recipe.id === current ? ' <span class="tag">current</span>' : ''}<br>
      <span class="small muted">${recipe.minutes || '?'} min${ok ? '' : ' · doesn’t match your settings'}</span></span>
      <span class="adds">${adds < 0.005 ? 'free' : '+' + money(adds)}</span>
    </button>`).join('');
  openSheet(`${DAYS[day]}: choose a dinner`, `<p class="small muted">The price is what it adds to this week’s shop, after using up packs you’re already buying.</p>${body}`);
}

// ---------------------------------------------------------------- Shop ----
function viewShop() {
  const b = currentBasket(state);
  const checked = state.shopping.checked;
  const empty = !b.items.length && !b.staples.length;
  if (empty) {
    return `<header class="top"><h1>Shopping list</h1></header>
      <div class="card"><p>Your list is empty. Add some dinners to the week first.</p><a class="btn primary block" href="#plan">Go to the plan</a></div>`;
  }
  const groups = byAisle(state, b.items).map(([aisle, list]) => `
    <div class="aisle">${esc(aisle)}</div>
    <div class="card">${list.map((it) => {
      const id = it.ing.id;
      const leftoverMeaningful = it.leftover > it.size * 0.1;
      const leftover = leftoverMeaningful ? ` · about ${qtyLabel(it.leftover, it.ing.unit)} spare` : '';
      const deal = (b.offers || []).find((d) => d.ids.includes(id));
      const fb = (deal ? ` · <span class="tag easy">${esc(deal.offer.name)}</span>` : '') + (it.fallback ? ` · <span class="tag warn">price from ${esc(storeName(it.fallback))}</span>` : '');
      const paid = ui.paidMode ? `<span class="inline-money">£<input type="number" inputmode="decimal" step="0.01" min="0" placeholder="${it.cost.toFixed(2)}" value="${esc(state.shopping.paid[id] ?? '')}" data-paid="${esc(id)}" aria-label="Price paid for ${esc(it.ing.name)}"></span>` : `<span class="nowrap">${money(it.cost)}</span>`;
      return `<div class="item ${checked[id] ? 'done' : ''}">
        <label><input type="checkbox" data-check="${esc(id)}" ${checked[id] ? 'checked' : ''}>
          <span class="grow"><span class="name">${esc(itemLine(it))}</span><br>
          <span class="meta">${it.packs} × ${money(it.price)} · need ${qtyLabel(it.need, it.ing.unit)}${leftover}${fb}</span></span></label>
        ${paid}
      </div>`;
    }).join('')}</div>`).join('');

  const staples = b.staples.length ? `
    <h2>Pantry check</h2>
    <p class="small muted">Not in the total. Make sure you have these.</p>
    <div class="card">${b.staples.sort((x, y) => x.ing.name.localeCompare(y.ing.name)).map((s) => `
      <div class="item"><span class="grow"><span class="name">${esc(s.ing.name)}</span><br><span class="meta">about ${qtyLabel(s.need, s.ing.unit)} · ${esc(s.meals.join(', '))}</span></span></div>`).join('')}</div>` : '';

  const missing = b.missing.length ? `<div class="notice">No price yet for: ${b.missing.map((m) => esc(m.ing.name)).join(', ')}. Add one in Prices.</div>` : '';
  const left = b.items.filter((it) => !checked[it.ing.id]).length;

  return `
  <header class="top"><div><h1>Shopping list</h1><div class="sub">${esc(storeName())} · ${b.items.length} items, ${left} to get</div></div><div class="right"><strong>${money(b.total)}</strong></div></header>
  <div class="btns">
    <button class="btn primary" data-act="reminders">Send to Reminders</button>
    <button class="btn" data-act="copy-list">Copy list</button>
  </div>
  ${missing}
  ${(b.offers || []).length ? `<div class="notice small">${b.offers.map((d) => `<strong>${esc(d.offer.name)}</strong>: ${d.groups} deal${d.groups === 1 ? '' : 's'}, saves ${money(d.saving)}. Pick the deal packs (sizes can differ from the list).`).join('<br>')}</div>` : ''}
  ${ui.paidMode ? `<div class="notice info">Type what you paid for each item (the total for all its packs). Leave blank to keep the current price.</div>` : ''}
  ${groups}
  ${staples}
  <h2>After shopping</h2>
  <div class="btns">
    ${ui.paidMode
      ? `<button class="btn primary" data-act="save-paid">Update prices</button><button class="btn" data-act="paid-mode">Cancel</button>`
      : `<a class="btn primary" href="#receipt">Scan a receipt</a><button class="btn" data-act="paid-mode">Type prices paid</button>`}
  </div>
  <div class="btns">${ui.paidMode ? '' : '<button class="btn ghost" data-act="untick">Untick all</button>'}
  </div>`;
}

// ------------------------------------------------------------- Receipt ----
function viewReceipt() {
  const r = ui.receipt || (ui.receipt = { store: state.settings.store, text: '', lines: null, busy: false, progress: 0 });
  const storeSel = `<label class="field"><span>Supermarket</span><select data-receipt="store">${state.supermarkets.map((m) => `<option value="${m.id}" ${m.id === r.store ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>`;
  if (!r.lines) {
    return `
    <a class="back" href="#shop">‹ Shopping list</a>
    <h1>Prices from a receipt</h1>
    <p class="small muted">Read your receipt, check the matches, and the price table updates for that supermarket.</p>
    ${storeSel}
    <div class="card">
      <h3>Scan a photo</h3>
      <p class="small muted">Lay the receipt flat in good light. The first scan downloads the text reader (about 10 MB), so do it on Wi-Fi.</p>
      ${r.busy ? `<div class="meter"><i style="width:${Math.round(r.progress * 100)}%"></i></div><p class="small">Reading the receipt… ${Math.round(r.progress * 100)}%</p>`
        : `<label class="btn primary block">Take or choose a photo<input type="file" accept="image/*" data-receipt-photo hidden></label>`}
    </div>
    <div class="card">
      <h3>Or paste the text (most accurate on iPhone)</h3>
      <ol class="steps small"><li>Take a photo of the receipt and open it in Photos.</li><li>Press and hold on the text, tap <strong>Select All</strong>, then <strong>Copy</strong>.</li><li>Paste it here.</li></ol>
      <textarea class="paste" data-receipt="text" placeholder="Paste receipt text">${esc(r.text)}</textarea>
      <button class="btn block" data-act="receipt-read">Read receipt</button>
    </div>`;
  }
  const options = [...state.ingredients].sort((a, b) => a.name.localeCompare(b.name));
  const ings = new Map(state.ingredients.map((i) => [i.id, i]));
  const rows = r.lines.map((l, n) => {
    const ing = ings.get(l.id);
    const newPrice = ing ? packPriceFor(l, ing, r.store) : null;
    const old = ing?.packs?.[r.store]?.price;
    return `<div class="item receipt-line ${l.include && ing ? '' : 'off'}">
      <input type="checkbox" data-receipt-inc="${n}" ${l.include && ing ? 'checked' : ''} ${ing ? '' : 'disabled'} aria-label="Use this line">
      <div class="grow">
        <div class="name">${esc(l.name)} <span class="muted nowrap">${money(l.paid)}${l.count > 1 ? ` for ${l.count}` : ''}${l.perKg ? ` · ${money(l.perKg)}/kg` : ''}</span></div>
        <select data-receipt-ing="${n}" aria-label="Ingredient for ${esc(l.name)}"><option value="">Ignore this line</option>${options.map((o) => `<option value="${esc(o.id)}" ${o.id === l.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
        ${ing ? `<div class="meta">Pack price ${old != null ? `${money(old)} → ` : ''}<strong>${money(newPrice)}</strong>${l.remembered ? ' · matched before' : ''}</div>` : ''}
      </div>
    </div>`;
  }).join('');
  const n = r.lines.filter((l) => l.include && l.id).length;
  return `
  <a class="back" href="#shop">‹ Shopping list</a>
  <h1>Check the matches</h1>
  ${storeSel}
  <p class="small muted">${r.lines.length} lines read. Fix any wrong matches, or untick them. Your fixes are remembered for next time. Prices assume you bought the pack size shown in Prices.</p>
  <div class="card">${rows || '<p class="muted">No items found. Try pasting the text instead.</p>'}</div>
  <div class="btns"><button class="btn primary" data-act="receipt-apply" ${n ? '' : 'disabled'}>Update ${n} price${n === 1 ? '' : 's'}</button><button class="btn" data-act="receipt-reset">Start again</button></div>`;
}

function readReceipt(text) {
  const r = ui.receipt;
  r.text = text;
  const store = guessStore(text);
  if (store && state.supermarkets.some((m) => m.id === store)) r.store = store;
  r.lines = parseReceipt(text).map((l) => {
    const m = matchReceiptLine(l.name, state);
    return { ...l, id: m.id, remembered: m.remembered, include: !!m.id };
  });
  render();
  const found = r.lines.filter((l) => l.id).length;
  toast(r.lines.length ? `Matched ${found} of ${r.lines.length} lines` : 'Couldn’t find any items in that text');
}

function applyReceipt() {
  const r = ui.receipt;
  const ings = new Map(state.ingredients.map((i) => [i.id, i]));
  state.receiptMap = state.receiptMap || {};
  let n = 0;
  for (const l of r.lines) {
    const ing = ings.get(l.id);
    if (!ing || !l.include) continue;
    const price = packPriceFor(l, ing, r.store);
    const size = ing.packs?.[r.store]?.size ?? Object.values(ing.packs || {})[0]?.size;
    if (!(size > 0) || !(price >= 0)) continue;
    const old = ing.packs?.[r.store]?.price ?? null;
    ing.packs = { ...(ing.packs || {}), [r.store]: { size, price } };
    ing.updatedAt = now();
    state.priceLog.push({ ingredientId: ing.id, store: r.store, size, oldPrice: old, newPrice: price, at: now(), from: 'receipt' });
    state.receiptMap[normName(l.name)] = ing.id;
    n++;
  }
  // Lines the user set to "ignore" are remembered too, so they stay ignored.
  for (const l of r.lines) if (!l.id) state.receiptMap[normName(l.name)] = state.receiptMap[normName(l.name)] || '';
  if (state.priceLog.length > 500) state.priceLog = state.priceLog.slice(-500);
  persist();
  ui.receipt = null;
  go('#prices');
  toast(`Updated ${n} price${n === 1 ? '' : 's'} for ${storeName(r.store)}`);
}

// ------------------------------------------------------------- Recipes ----
function viewRecipes() {
  const ings = ingredientMap(state);
  const q = ui.recipeQuery.trim().toLowerCase();
  const list = state.recipes
    .filter((r) => !q || r.name.toLowerCase().includes(q) || (r.tags || []).some((t) => t.includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
  return `
  <header class="top"><h1>Recipes</h1><a class="btn sm primary" href="#recipe-edit/new">+ Add</a></header>
  <input class="search" type="search" placeholder="Search recipes" value="${esc(ui.recipeQuery)}" data-search="recipe" aria-label="Search recipes">
  <ul class="list">${list.map((r) => `
    <li class="card tap" data-act="open-recipe" data-id="${esc(r.id)}">
      <div class="row spread"><h3>${esc(r.name)}</h3><span class="nowrap">${money(portionCost(state, r, ings))}</span></div>
      <div class="small muted">${r.minutes || '?'} min${r.rating ? ' · ' + ratingHtml(r) : ''}${r.sourceName ? ` · ${esc(r.sourceName)}` : ''}</div>
      <div>${(r.tags || []).map(tagHtml).join('')}${eligible(r, state.settings) ? '' : '<span class="tag warn">doesn’t match settings</span>'}</div>
    </li>`).join('') || '<p class="muted">No recipes match.</p>'}</ul>`;
}

// "or Onions 1 medium (150g)  [Use this]" under an ingredient with options.
function altHtml(r, n, alts, k) {
  if (!alts?.length) return '';
  return alts.map((a, j) => {
    const ing = state.ingredients.find((i) => i.id === a.id);
    if (!ing) return '';
    const f = friendlyQty(ing, a.qty * k, packFor(ing, state.settings.store)?.size);
    return `<br><span class="small muted">or ${esc(ing.name.replace(/\s*\([^)]*\)\s*$/, ''))} ${esc(f.main)}${f.extra ? ` (${esc(f.extra)})` : ''}</span> <button class="btn sm" data-act="use-alt" data-id="${esc(r.id)}" data-n="${n}" data-j="${j}">Use this</button>`;
  }).join('');
}

function viewRecipe(id) {
  const r = recipeMap(state).get(id);
  if (!r) return `<a class="back" href="#recipes">‹ Recipes</a><p>Recipe not found.</p>`;
  const ings = ingredientMap(state);
  const k = scaleFor(r, state.settings.household);
  const batch = isBatch(r);
  const inFreezer = (state.freezer || []).filter((f) => f.recipeId === r.id).length;
  const rows = r.ingredients.map(({ id: iid, qty, or: alts }, n) => {
    const ing = ings.get(iid);
    if (!ing) return `<li class="item"><span class="muted">Unknown ingredient (${esc(iid)})</span></li>`;
    const p = packFor(ing, state.settings.store);
    const cost = !ing.staple && p ? money((qty * k * p.price) / p.size) : '';
    const fresh = (batch && (r.fresh || []).includes(iid) ? ' <span class="tag">per dinner, cook fresh</span>' : '')
      + ((r.leftover || []).includes(iid) ? ' <span class="tag easy">or leftover roast chicken</span>' : '');
    const f = friendlyQty(ing, qty * k, p?.size);
    return `<li class="item"><span class="grow"><span class="name">${esc(ing.name.replace(/\s*\([^)]*\)\s*$/, ''))}</span> <span>${esc(f.main)}</span>${f.extra ? ` <span class="muted">(${esc(f.extra)})</span>` : ''}${ing.staple ? ' <span class="tag">pantry</span>' : ''}${fresh}${altHtml(r, n, alts, k)}</span><span class="small muted">${cost}</span></li>`;
  }).join('');
  return `
  <a class="back" href="#recipes">‹ Recipes</a>
  <header class="top"><div><h1>${esc(r.name)}</h1><div class="sub">${r.minutes || '?'} min · for ${state.settings.household} · ${money(portionCost(state, r, ings))} of ingredients${batch ? ' for 2 dinners' : ''}${r.kcal ? ` · ${r.kcal} kcal, ${r.protein || '?'}g protein each` : ''}</div></div></header>
  <div>${(r.tags || []).map(tagHtml).join('')}</div>
  ${r.source ? `<p class="small">Based on <a href="${esc(r.source)}" target="_blank" rel="noopener">${esc(r.sourceName || 'the original recipe')}</a>${r.rating ? ` · ${ratingHtml(r)} ratings there` : ''}</p>` : r.sourceName ? `<p class="small">From ${esc(r.sourceName)}</p>` : ''}
  ${r.leftoverOf ? `<p class="notice small"><strong>Uses up leftovers</strong> from the ${esc(recipeMap(state).get(r.leftoverOf)?.name || 'roast')}. Plan it later in the same week and the ${esc((r.leftover || []).map((x) => ings.get(x)?.name.toLowerCase() || x).join(', '))} comes off the shopping list; auto-plan does this for you.</p>` : ''}
  ${batch ? `<p class="notice small"><strong>Batch cook: makes 2 dinners.</strong> Cook it all, eat half and freeze half. When you tap Start next week on the plan, the frozen half is planned in for the following week${(r.fresh || []).length ? ', and only the fresh extras go on that week’s list' : ''}.${inFreezer ? ` You have ${inFreezer} in the freezer.` : ''}</p>` : ''}
  <div class="btns"><button class="btn primary" data-act="add-to-plan" data-id="${esc(r.id)}">Add to this week</button><a class="btn" href="#recipe-edit/${esc(r.id)}">Edit</a>${batch ? `<button class="btn" data-act="freezer-add" data-id="${esc(r.id)}">I have one in the freezer</button>` : ''}</div>
  <h2>Ingredients${batch ? ' <span class="small muted">(whole batch)</span>' : ''}</h2>
  <ul class="card list">${rows}</ul>
  <h2>How to make it</h2>
  <ol class="card steps method">${(r.method || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li class="muted">No method yet. Tap Edit to add the steps.</li>'}</ol>
  ${r.servings !== state.settings.household && (r.method || []).length ? `<p class="small muted">Amounts in the steps are for ${r.servings} servings; the ingredient list above is for ${state.settings.household}.</p>` : ''}
`;
}

function viewRecipeEdit(id) {
  if (id !== 'new' && !recipeMap(state).has(id)) return `<a class="back" href="#recipes">‹ Recipes</a><p>Recipe not found.</p>`;
  if (!ui.draft || ui.draft._for !== id) {
    const base = id === 'new'
      ? { id: 'new', name: '', servings: state.settings.household || 4, minutes: 30, tags: [], kcal: '', protein: '', ingredients: [], method: [] }
      : clone(recipeMap(state).get(id) || {});
    ui.draft = { ...base, paste: '', _for: id };
  }
  const d = ui.draft;
  d.tags = d.tags || [];
  const isNew = id === 'new';
  const options = [...state.ingredients].sort((a, b) => a.name.localeCompare(b.name));
  const unitOf = (iid) => state.ingredients.find((i) => i.id === iid)?.unit || '';
  const unitLabel = (u) => (u === 'each' ? '×' : u);
  const rows = d.ingredients.map((row, n) => {
    const isNewIng = row.id === NEW_ING;
    const missingQty = row.id && !(parseFloat(row.qty) > 0);
    return `
    <div class="ing-block ${missingQty ? 'needs' : ''}">
      <div class="ing-row">
        <select data-draft-ing="${n}" aria-label="Ingredient ${n + 1}"><option value="">Choose…</option><option value="${NEW_ING}" ${isNewIng ? 'selected' : ''}>+ New ingredient</option>${options.map((o) => `<option value="${esc(o.id)}" ${o.id === row.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
        <input type="number" inputmode="decimal" step="any" min="0" value="${esc(row.qty)}" placeholder="?" data-draft-qty="${n}" aria-label="Quantity ${n + 1}">
        <span class="small muted">${esc(unitLabel(isNewIng ? row.newUnit : unitOf(row.id)))}</span>
        <button type="button" class="icon-btn" data-act="draft-remove" data-n="${n}" aria-label="Remove ingredient">${ICON.x}</button>
      </div>
      ${row.src ? `<div class="src">from “${esc(row.src)}”${missingQty ? ' · <strong>add an amount</strong>' : ''}</div>` : ''}
      ${isNewIng ? `<div class="new-ing">
        <input placeholder="Ingredient name" value="${esc(row.newName || '')}" data-draft-new="${n}" data-k="newName" aria-label="New ingredient name">
        <div class="grid3">
          <select data-draft-new="${n}" data-k="newUnit" aria-label="Measured in">${[['g', 'grams'], ['ml', 'ml'], ['each', 'items']].map(([v, l]) => `<option value="${v}" ${row.newUnit === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input type="number" inputmode="decimal" step="any" min="0" placeholder="Pack size" value="${esc(row.newSize || '')}" data-draft-new="${n}" data-k="newSize" aria-label="Pack size">
          <input type="number" inputmode="decimal" step="0.01" min="0" placeholder="£ at ${esc(storeName())}" value="${esc(row.newPrice || '')}" data-draft-new="${n}" data-k="newPrice" aria-label="Pack price">
        </div>
        <select data-draft-new="${n}" data-k="newAisle" aria-label="Aisle">${state.aisles.map((a) => `<option ${row.newAisle === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
      </div>` : ''}
    </div>`;
  }).join('');
  const fromLink = `
    <div class="field"><span class="small muted"><strong>From a website</strong></span>
      <div class="row"><input type="url" inputmode="url" autocapitalize="off" autocorrect="off" placeholder="https://www.bbcgoodfood.com/recipes/…" value="${esc(d.url || '')}" data-draft="url" aria-label="Recipe link" class="grow">
      <button type="button" class="btn primary" data-act="import-url" ${ui.importing ? 'disabled' : ''}>${ui.importing ? 'Getting…' : 'Import'}</button></div>
      ${ui.importFailed ? `<div class="notice small">That page couldn’t be read. Open it, select the ingredients and method, copy, and paste them below. <a href="${esc(ui.importFailed)}" target="_blank" rel="noopener">Open the page</a></div>` : ''}
    </div>`;
  const quick = `
    <div class="field"><span class="small muted"><strong>${isNew ? 'Or paste the recipe text' : 'Add ingredients from text'}</strong></span>
      <textarea class="paste" data-draft="paste" placeholder="${isNew ? 'Paste a whole recipe from a website or Notes, or type the ingredients one per line:\n500g beef mince\n2 onions\n1 tin chopped tomatoes\n300g spaghetti' : 'One per line, e.g.\n2 carrots\n1 tin chickpeas'}">${esc(d.paste || '')}</textarea>
      <button type="button" class="btn block" data-act="parse-paste">${isNew ? 'Fill in the recipe' : 'Add these ingredients'}</button>
    </div>`;
  return `
  <a class="back" href="${isNew ? '#recipes' : '#recipe/' + esc(id)}">‹ Cancel</a>
  <h1>${isNew ? 'New recipe' : 'Edit recipe'}</h1>
  <form data-form="recipe">
    ${isNew ? fromLink + quick : ''}
    <label class="field"><span>Name</span><input name="name" required value="${esc(d.name)}" data-draft="name"></label>
    <div class="grid2">
      <label class="field"><span>Serves</span><input name="servings" type="number" inputmode="numeric" min="1" step="1" required value="${esc(d.servings)}" data-draft="servings"></label>
      <label class="field"><span>Minutes</span><input name="minutes" type="number" inputmode="numeric" min="0" step="5" value="${esc(d.minutes)}" data-draft="minutes"></label>
    </div>
    <div class="chips"><button type="button" class="chip diet ${d.tags.includes('easy') ? 'on' : ''}" data-act="draft-tag" data-tag="easy">Easy night (little effort)</button><button type="button" class="chip diet ${d.tags.includes('batch') ? 'on' : ''}" data-act="draft-tag" data-tag="batch">Batch cook (makes 2 dinners)</button></div>
    ${d.tags.includes('batch') ? `<p class="small muted">Enter the ingredients for the whole batch. Tap anything you cook fresh on each night (pasta, rice, bread), and enter it for one dinner.</p>
    <div class="chips">${d.ingredients.filter((x) => x.id && x.id !== NEW_ING).map((x) => `<button type="button" class="chip diet ${(d.fresh || []).includes(x.id) ? 'on' : ''}" data-act="draft-fresh" data-id="${esc(x.id)}" aria-pressed="${(d.fresh || []).includes(x.id)}">${esc(state.ingredients.find((i) => i.id === x.id)?.name || x.id)}</button>`).join('') || '<span class="small muted">Add ingredients first.</span>'}</div>` : ''}
    <h2>Ingredients <span class="small muted">(for ${esc(d.servings || '?')} servings)</span></h2>
    ${rows || '<p class="small muted">None yet. Paste above, or add them one at a time.</p>'}
    <button type="button" class="btn sm" data-act="draft-add">+ Ingredient</button>
    ${isNew ? '' : quick}
    <label class="field"><span>Method, one step per line (optional)</span><textarea data-draft="method">${esc((d.method || []).join('\n'))}</textarea></label>
    <details class="field"><summary class="small"><strong>Diet tags and nutrition</strong> (optional)</summary>
      <div class="chips" style="margin-top:10px">${DIETS.map(([t, label]) => `<button type="button" class="chip diet ${d.tags.includes(t) ? 'on' : ''}" data-act="draft-tag" data-tag="${t}">${label}</button>`).join('')}</div>
      <div class="grid2">
        <label class="field"><span>kcal per serving</span><input name="kcal" type="number" inputmode="numeric" min="0" value="${esc(d.kcal ?? '')}" data-draft="kcal"></label>
        <label class="field"><span>Protein (g) per serving</span><input name="protein" type="number" inputmode="numeric" min="0" value="${esc(d.protein ?? '')}" data-draft="protein"></label>
      </div>
    </details>
    <div class="btns"><button class="btn primary" type="submit">Save recipe</button></div>
    ${isNew ? '' : `<div class="btns"><button type="button" class="btn danger" data-act="delete-recipe" data-id="${esc(id)}">Delete recipe</button></div>`}
  </form>`;
}

const NEW_ING = '__new';

// Read pasted text into the draft: name, servings, ingredients, method.
function parsePaste() {
  const text = (ui.draft.paste || '').trim();
  if (!text) return toast('Paste a recipe or some ingredients first');
  ui.draft.paste = '';
  applyParsed(splitRecipeText(text));
}

async function importUrl() {
  const d = ui.draft;
  const url = normaliseUrl(d.url);
  if (!url) return toast('Paste a recipe link first, starting https://');
  ui.importing = true; render();
  try {
    const rec = await importFromUrl(url);
    ui.draft.url = '';
    applyParsed(rec);
  } catch (err) {
    ui.importFailed = url;
    toast(`${err.message}. Copy the recipe from the page and paste it instead.`);
  } finally { ui.importing = false; render(); }
}

function applyParsed({ name, servings, minutes, ingLines, method, source }) {
  const d = ui.draft;
  const store = state.settings.store;
  if (name && !d.name) d.name = name;
  if (servings && d._for === 'new') d.servings = servings;
  if (minutes && d._for === 'new') d.minutes = minutes;
  if (source) d.source = source;
  if (method.length && !(d.method || []).some(Boolean)) d.method = method;
  const rows = d.ingredients.filter((r) => r.id || r.qty);
  let matched = 0;
  let unknown = 0;
  for (const line of ingLines) {
    const p = parseLine(line);
    const ing = matchIngredient(p.text, state.ingredients);
    if (ing) {
      const qty = toQty(p, ing, store);
      const same = rows.find((r) => r.id === ing.id);
      if (same && qty != null && parseFloat(same.qty) > 0) { same.qty = Math.round((parseFloat(same.qty) + qty) * 100) / 100; same.src += `; ${p.raw}`; } else rows.push({ id: ing.id, qty: qty ?? '', src: p.raw });
      matched++;
    } else {
      const u = p.unit === 'kg' || p.unit === 'g' ? 'g' : p.unit === 'l' || p.unit === 'ml' ? 'ml' : 'each';
      const amt = isNaN(p.amount) ? '' : p.amount * p.count * (p.unit === 'kg' || p.unit === 'l' ? 1000 : 1);
      const nm = p.text.replace(/^./, (c) => c.toUpperCase());
      rows.push({ id: NEW_ING, qty: amt, src: p.raw, newName: nm, newUnit: u, newAisle: state.aisles[0] });
      unknown++;
    }
  }
  d.ingredients = rows;
  ui.importFailed = null;
  render();
  const missing = rows.filter((r) => r.id && !(parseFloat(r.qty) > 0)).length;
  const bits = [`${matched} ingredient${matched === 1 ? '' : 's'} found`];
  if (unknown) bits.push(`${unknown} new`);
  if (missing) bits.push(`${missing} need an amount`);
  toast(bits.join(' · '));
}

// -------------------------------------------------------------- Prices ----
function viewPrices() {
  const s = state.settings.store;
  const q = ui.priceQuery.trim().toLowerCase();
  const list = state.ingredients.filter((i) => !q || i.name.toLowerCase().includes(q));
  const groups = byAisle(state, list.map((ing) => ({ ing }))).map(([aisle, items]) => `
    <div class="aisle">${esc(aisle)}</div>
    <div class="card">${items.map(({ ing }) => {
      const p = packFor(ing, s);
      const unitPrice = p ? (ing.unit === 'each' ? `${money(p.price / p.size)} each` : ing.unit === 'g' ? `${money((p.price / p.size) * 1000)}/kg` : `${money((p.price / p.size) * 1000)}/L`) : '';
      return `<div class="item tap" data-act="edit-price" data-id="${esc(ing.id)}">
        <span class="grow"><span class="name">${esc(ing.name)}</span>${ing.staple ? ' <span class="tag">pantry</span>' : ''}<br>
        <span class="meta">${p ? `${qtyLabel(p.size, ing.unit)}${ing.unit === 'each' ? ' pack' : ''} · ${unitPrice}` : 'No price'}${p?.fallback ? ` · from ${esc(storeName(p.store))}` : ''}</span></span>
        <strong class="nowrap">${p ? money(p.price) : '–'}</strong></div>`;
    }).join('')}</div>`).join('');
  return `
  <header class="top"><div><h1>Prices</h1><div class="sub">${esc(storeName())}</div></div><a class="btn sm primary" href="#price-edit/new">+ Add</a></header>
  <div class="notice info small">${esc(state.priceNote || '')}</div>
  <input class="search" type="search" placeholder="Search ingredients" value="${esc(ui.priceQuery)}" data-search="price" aria-label="Search ingredients">
  ${groups || '<p class="muted">No ingredients match.</p>'}`;
}

function viewPriceEdit(id) {
  const isNew = id === 'new';
  const ing = isNew
    ? { id: 'new', name: '', unit: 'g', aisle: state.aisles[0], staple: false, packs: {} }
    : state.ingredients.find((i) => i.id === id);
  if (!ing) return `<a class="back" href="#prices">‹ Prices</a><p>Ingredient not found.</p>`;
  const used = isNew ? [] : state.recipes.filter((r) => r.ingredients.some((x) => x.id === id)).map((r) => r.name);
  const rows = state.supermarkets.map((s) => `
    <div class="price-row">
      <span>${esc(s.name)}${s.id === state.settings.store ? ' <span class="tag">yours</span>' : ''}</span>
      <input name="size-${s.id}" type="number" inputmode="decimal" step="any" min="0" placeholder="size" value="${esc(ing.packs?.[s.id]?.size ?? '')}" aria-label="${esc(s.name)} pack size">
      <input name="price-${s.id}" type="number" inputmode="decimal" step="0.01" min="0" placeholder="£" value="${esc(ing.packs?.[s.id]?.price ?? '')}" aria-label="${esc(s.name)} pack price">
    </div>`).join('');
  return `
  <a class="back" href="#prices">‹ Prices</a>
  <h1>${isNew ? 'New ingredient' : esc(ing.name)}</h1>
  <form data-form="price" data-id="${esc(id)}">
    <label class="field"><span>Name</span><input name="name" required value="${esc(ing.name)}"></label>
    <div class="grid2">
      <label class="field"><span>Measured in</span><select name="unit">${[['g', 'grams'], ['ml', 'millilitres'], ['each', 'items']].map(([v, l]) => `<option value="${v}" ${ing.unit === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Aisle</span><select name="aisle">${state.aisles.map((a) => `<option ${ing.aisle === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
    </div>
    <label class="row field"><input type="checkbox" name="staple" ${ing.staple ? 'checked' : ''}><span class="grow"><strong>Pantry staple</strong><br><span class="small muted">Listed as a pantry check and left out of the weekly total.</span></span></label>
    <h2>Pack size and price</h2>
    <div class="price-row small muted"><span>Supermarket</span><span>Pack size</span><span>Price £</span></div>
    ${rows}
    <p class="small muted">Leave a supermarket blank if you don’t shop there. The cheapest other price per unit is used as a fallback.</p>
    <div class="btns"><button class="btn primary" type="submit">Save</button></div>
    ${isNew ? '' : `<p class="small muted">${used.length ? `Used in: ${esc(used.join(', '))}` : 'Not used in any recipe.'}</p>
    <div class="btns"><button type="button" class="btn danger" data-act="delete-ingredient" data-id="${esc(id)}" ${used.length ? 'disabled' : ''}>Delete ingredient</button></div>`}
  </form>`;
}

// ------------------------------------------------------------ Settings ----
function viewSettings() {
  const s = state.settings;
  const dislikeable = state.ingredients.filter((i) => !i.staple).sort((a, b) => a.name.localeCompare(b.name));
  return `
  <header class="top"><h1>Settings</h1></header>
  <section class="card">
    <div class="grid2">
      <label class="field"><span>Weekly budget (£)</span><input type="number" inputmode="decimal" min="0" step="1" value="${esc(s.budget)}" data-setting="budget"></label>
      <label class="field"><span>People</span><input type="number" inputmode="numeric" min="1" max="12" step="1" value="${esc(s.household)}" data-setting="household"></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Supermarket</span><select data-setting="store">${state.supermarkets.map((m) => `<option value="${m.id}" ${m.id === s.store ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Compare with</span><select data-setting="compareStore"><option value="">None</option>${state.supermarkets.map((m) => `<option value="${m.id}" ${m.id === s.compareStore ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
    </div>
  </section>
  <h2>Offers</h2>
  <p class="small muted">Multi-buy deals the totals and auto-plan use, like Morrisons’ meat 3 for £10. Turn one off when it ends.</p>
  <div class="card">${(state.offers || []).map((o, n) => `
    <div class="item"><label class="grow"><input type="checkbox" data-offer-on="${n}" ${o.on !== false ? 'checked' : ''}> <span class="name">${esc(o.name)}</span><br>
      <span class="meta">${esc(storeName(o.store))} · ${o.count} for ${money(o.price)} · ${(o.items || []).length} items</span></label>
      <button class="btn sm" data-act="offer-edit" data-n="${n}">Edit</button></div>`).join('') || '<p class="small muted">No offers yet.</p>'}
    <button class="btn sm" data-act="offer-edit" data-n="new">+ Add an offer</button>
  </div>
  <h2>We mostly eat</h2>
  <p class="small muted">Auto-plan leans towards these while staying under budget.</p>
  <div class="chips">${PROTEINS.map(([k, label]) => `<button class="chip diet ${(s.prefer || []).includes(k) ? 'on' : ''}" data-act="toggle-prefer" data-k="${k}" aria-pressed="${(s.prefer || []).includes(k)}">${label}</button>`).join('')}</div>
  <label class="field"><span>Easy nights a week</span><select data-setting="easyNights">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${Number(s.easyNights) === n ? 'selected' : ''}>${n === 0 ? 'None' : n}</option>`).join('')}</select></label>
  <h2>Diet</h2>
  <p class="small muted">Auto-plan only picks recipes tagged with every diet you choose.</p>
  <div class="chips">${DIETS.map(([t, label]) => `<button class="chip diet ${s.diets.includes(t) ? 'on' : ''}" data-act="toggle-diet" data-tag="${t}" aria-pressed="${s.diets.includes(t)}">${label}</button>`).join('')}</div>
  <h2>Dislikes</h2>
  <p class="small muted">Tap anything you won’t eat. Auto-plan skips recipes that use it.</p>
  <div class="chips">${dislikeable.map((i) => `<button class="chip ${s.dislikes.includes(i.id) ? 'on' : ''}" data-act="toggle-dislike" data-id="${esc(i.id)}" aria-pressed="${s.dislikes.includes(i.id)}">${esc(i.name)}</button>`).join('')}</div>

  <h2>iPhone Reminders</h2>
  <div class="card">
    <p>“Send to Reminders” runs a Shortcut called <strong>${SHORTCUT_NAME}</strong>. Build it once:</p>
    <ol class="steps small">
      <li>Open the <strong>Shortcuts</strong> app and tap <strong>+</strong>. Name it <code>${SHORTCUT_NAME}</code> exactly.</li>
      <li>Tap <strong>ⓘ</strong>, turn on <strong>Show in Share Sheet</strong>, then set the input to <strong>Text</strong> only and “If there’s no input” to <strong>Get Clipboard</strong>.</li>
      <li>Add <strong>Split Text</strong>. Set it to split <strong>Shortcut Input</strong> by <strong>New Lines</strong>.</li>
      <li>Add <strong>Repeat with Each</strong> and pick <strong>Split Text</strong> as its list.</li>
      <li>Inside the repeat, add <strong>Add New Reminder</strong>. Set the title to <strong>Repeat Item</strong> and the list to <strong>Shopping</strong>.</li>
      <li>Tap Done. In the app, tap <strong>Send to Reminders</strong> and allow Shortcuts to add reminders the first time.</li>
    </ol>
    <p class="small muted">No Shortcut? “Copy list” copies one item per line. Paste it into a new reminder in your Shopping list and each line becomes its own item.</p>
  </div>

  <h2>Backup</h2>
  <div class="card">
    <p class="small muted">Everything is saved on this device only. Export a backup now and then, or to move to another device.</p>
    <div class="btns">
      <button class="btn" data-act="export">Export backup</button>
      <label class="btn">Import backup<input type="file" accept="application/json,.json" data-import hidden></label>
    </div>
    <div class="btns"><button class="btn" data-act="hard-reload">Get the latest version</button><button class="btn danger" data-act="reset">Reset everything</button></div>
    <p class="small muted">“Get the latest version” refreshes the app itself and keeps your data.</p>
  </div>
  <p class="small muted">Prices are estimates for December 2026. Last saved ${esc(new Date(state.meta?.updatedAt || Date.now()).toLocaleString('en-GB'))}.</p>`;
}

// -------------------------------------------------------------- Router ----
function route() {
  const [name = 'plan', arg] = location.hash.replace(/^#/, '').split('/');
  return { name, arg: arg ? decodeURIComponent(arg) : undefined };
}

function render() {
  if (!state) return;
  const { name, arg } = route();
  const views = {
    plan: viewPlan,
    shop: viewShop,
    recipes: viewRecipes,
    recipe: () => viewRecipe(arg),
    'recipe-edit': () => viewRecipeEdit(arg || 'new'),
    prices: viewPrices,
    'price-edit': () => viewPriceEdit(arg || 'new'),
    settings: viewSettings,
    receipt: viewReceipt,
  };
  const tab = { recipe: 'recipes', 'recipe-edit': 'recipes', 'price-edit': 'prices', receipt: 'shop' }[name] || name;
  if (!name.startsWith('recipe-edit')) ui.draft = null;
  $view.innerHTML = (views[name] || viewPlan)();
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
}

const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

// -------------------------------------------------------------- Actions ----
const actions = {
  'close-sheet': closeSheet,
  pick: (el) => pickSheet(+el.dataset.day),
  choose: (el) => {
    state.plan.days[+el.dataset.day] = { recipeId: el.dataset.id, locked: state.plan.days[+el.dataset.day].locked, ...(el.dataset.freezer ? { freezer: true } : {}) };
    persist(); closeSheet(); render();
  },
  lock: (el) => { const d = state.plan.days[+el.dataset.day]; d.locked = !d.locked; persist(); render(); },
  'clear-day': (el) => { state.plan.days[+el.dataset.day] = { recipeId: null, locked: false }; persist(); render(); },
  'clear-week': () => {
    state.plan.days = state.plan.days.map((d) => (d.locked ? d : { recipeId: null, locked: false }));
    persist(); render();
  },
  'offer-edit': (el) => offerSheet(el.dataset.n),
  'offer-item': (el) => { el.classList.toggle('on'); el.setAttribute('aria-pressed', el.classList.contains('on')); },
  'offer-save': (el) => {
    const f = $sheet;
    const v = (k) => f.querySelector(`[data-offer="${k}"]`).value;
    const o = {
      id: el.dataset.n === 'new' ? `offer-${Date.now()}` : state.offers[+el.dataset.n].id,
      name: v('name').trim() || `${v('count')} for £${v('price')}`, store: v('store'),
      count: Math.max(2, parseInt(v('count'), 10) || 2), price: Math.max(0, parseFloat(v('price')) || 0), on: true,
      items: [...f.querySelectorAll('[data-act="offer-item"].on')].map((b) => b.dataset.id),
    };
    if (!o.items.length) return toast('Pick the items the offer covers');
    state.offers = state.offers || [];
    if (el.dataset.n === 'new') state.offers.push(o); else state.offers[+el.dataset.n] = o;
    persist(); closeSheet(); render(); toast('Offer saved');
  },
  'offer-delete': (el) => { state.offers.splice(+el.dataset.n, 1); persist(); closeSheet(); render(); },
  // Swap an ingredient for one of its options; the shopping list follows.
  'use-alt': (el) => {
    const r = state.recipes.find((x) => x.id === el.dataset.id);
    const row = r?.ingredients[+el.dataset.n];
    const alt = row?.or?.[+el.dataset.j];
    if (!alt) return;
    const name = state.ingredients.find((i) => i.id === alt.id)?.name || alt.id;
    r.ingredients[+el.dataset.n] = { id: alt.id, qty: alt.qty, or: [{ id: row.id, qty: row.qty }, ...row.or.filter((_, j) => j !== +el.dataset.j)] };
    r.updatedAt = now();
    persist(); render(); toast(`Using ${name.toLowerCase()}`);
  },
  'start-week': () => {
    const cooking = state.plan.days.filter((d) => d.recipeId && !d.freezer && isBatch(recipeMap(state).get(d.recipeId))).length;
    if (!confirm(`Start next week? The plan and shopping ticks are cleared${cooking ? `, and ${cooking} batch-cooked dinner${cooking === 1 ? ' goes' : 's go'} in the freezer for next week` : ''}.`)) return;
    startNextWeek(state, now());
    persist(); render();
    toast(state.freezer.length ? `New week started with ${state.freezer.length} freezer dinner${state.freezer.length === 1 ? '' : 's'} planned` : 'New week started');
  },
  'freezer-plan': (el) => {
    const f = (state.freezer || [])[+el.dataset.n];
    const i = state.plan.days.findIndex((d) => !d.recipeId);
    if (!f) return;
    if (i < 0) return toast('Every day is full. Clear one on the plan first.');
    state.plan.days[i] = { recipeId: f.recipeId, locked: false, freezer: true };
    persist(); render(); toast(`Added to ${DAYS[i]}`);
  },
  'freezer-remove': (el) => {
    const f = (state.freezer || [])[+el.dataset.n];
    if (!f) return;
    state.freezer.splice(+el.dataset.n, 1);
    // Take it off the plan too if no other portion is left for that night.
    const left = state.freezer.filter((x) => x.recipeId === f.recipeId).length;
    const nights = state.plan.days.map((d, i) => (d.freezer && d.recipeId === f.recipeId ? i : -1)).filter((i) => i >= 0);
    nights.slice(left).forEach((i) => { state.plan.days[i] = { recipeId: null, locked: false }; });
    persist(); render();
  },
  'freezer-add': (el) => {
    state.freezer = [...(state.freezer || []), { recipeId: el.dataset.id, made: now() }];
    persist(); render(); toast('Added to the freezer. Auto-plan will put it on the plan.');
  },
  'draft-fresh': (el) => {
    const id = el.dataset.id; const f = ui.draft.fresh || [];
    ui.draft.fresh = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
    render();
  },
  autoplan: () => {
    const res = autoPlan(state);
    if (res.error) return toast(res.error);
    state.plan.days = res.days;
    state.shopping.checked = {};
    persist(); render();
    toast(res.overBudget ? `Cheapest week found is ${money(res.total)}, over your budget` : `Planned for ${money(res.total)}`);
  },
  'open-recipe': (el) => go(`#recipe/${encodeURIComponent(el.dataset.id)}`),
  'add-to-plan': (el) => {
    const i = state.plan.days.findIndex((d) => !d.recipeId);
    if (i < 0) return toast('Every day is full. Clear one on the plan first.');
    state.plan.days[i] = { recipeId: el.dataset.id, locked: false };
    persist(); toast(`Added to ${DAYS[i]}`);
  },
  'parse-paste': parsePaste,
  'import-url': importUrl,
  'draft-add': () => { ui.draft.ingredients.push({ id: '', qty: '' }); render(); },
  'draft-remove': (el) => { ui.draft.ingredients.splice(+el.dataset.n, 1); render(); },
  'draft-tag': (el) => {
    const t = el.dataset.tag; const tags = ui.draft.tags;
    ui.draft.tags = tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t];
    render();
  },
  'delete-recipe': (el) => {
    if (!confirm('Delete this recipe?')) return;
    const id = el.dataset.id;
    state.recipes = state.recipes.filter((r) => r.id !== id);
    state.plan.days = state.plan.days.map((d) => (d.recipeId === id ? { recipeId: null, locked: false } : d));
    state.freezer = (state.freezer || []).filter((f) => f.recipeId !== id);
    persist(); go('#recipes'); toast('Recipe deleted');
  },
  'edit-price': (el) => go(`#price-edit/${encodeURIComponent(el.dataset.id)}`),
  'delete-ingredient': (el) => {
    if (!confirm('Delete this ingredient?')) return;
    const id = el.dataset.id;
    state.ingredients = state.ingredients.filter((i) => i.id !== id);
    state.settings.dislikes = state.settings.dislikes.filter((x) => x !== id);
    persist(); go('#prices'); toast('Ingredient deleted');
  },
  'toggle-diet': (el) => {
    const t = el.dataset.tag; const d = state.settings.diets;
    state.settings.diets = d.includes(t) ? d.filter((x) => x !== t) : [...d, t];
    persist(); render();
  },
  'toggle-prefer': (el) => {
    const k = el.dataset.k; const d = state.settings.prefer || [];
    state.settings.prefer = d.includes(k) ? d.filter((x) => x !== k) : [...d, k];
    persist(); render();
  },
  'toggle-dislike': (el) => {
    const id = el.dataset.id; const d = state.settings.dislikes;
    state.settings.dislikes = d.includes(id) ? d.filter((x) => x !== id) : [...d, id];
    persist(); render();
  },
  reminders: () => {
    const lines = listLines(state);
    if (!lines.length) return toast('Nothing left to buy');
    location.href = shortcutUrl(lines);
  },
  'copy-list': async () => {
    const lines = listLines(state);
    if (!lines.length) return toast('Nothing left to buy');
    toast((await copyText(lines.join('\n'))) ? `Copied ${lines.length} items` : 'Couldn’t copy. Try again.');
  },
  'paid-mode': () => { ui.paidMode = !ui.paidMode; if (!ui.paidMode) { state.shopping.paid = {}; persist(); } render(); },
  'save-paid': () => {
    const n = applyPaid(state);
    ui.paidMode = false; persist(); render();
    toast(n ? `Updated ${n} price${n === 1 ? '' : 's'} for ${storeName()}` : 'No prices entered');
  },
  'receipt-read': () => {
    const text = (ui.receipt?.text || '').trim();
    if (!text) return toast('Paste the receipt text first');
    readReceipt(text);
  },
  'receipt-apply': applyReceipt,
  'hard-reload': () => window.hmpHardReload?.(),
  'receipt-reset': () => { ui.receipt = null; render(); },
  untick: () => { state.shopping.checked = {}; persist(); render(); },
  export: () => {
    const blob = new Blob([store.exportJson(state)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `meal-planner-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  reset: async () => {
    if (!confirm('Reset everything to the starting recipes and prices? Your plan, edits and prices paid will be lost. Export a backup first if unsure.')) return;
    state = await store.reset(); go('#plan'); toast('Reset done');
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el); }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.setting) {
    const k = t.dataset.setting;
    let v = t.value;
    if (k === 'budget') v = Math.max(0, parseFloat(v) || 0);
    if (k === 'household') v = Math.min(12, Math.max(1, parseInt(v, 10) || 1));
    if (k === 'easyNights') v = parseInt(v, 10) || 0;
    state.settings[k] = v;
    persist(); render();
  } else if (t.dataset.offerOn !== undefined) {
    state.offers[+t.dataset.offerOn].on = t.checked;
    persist(); render();
  } else if (t.dataset.check) {
    state.shopping.checked[t.dataset.check] = t.checked;
    persist(); render();
  } else if (t.matches('[data-import]') && t.files?.[0]) {
    try {
      state = await store.importJson(await t.files[0].text());
      toast('Backup imported'); go('#plan');
    } catch (err) { toast(err.message || 'Import failed'); }
  } else if (t.dataset.draftIng !== undefined) {
    const row = ui.draft.ingredients[+t.dataset.draftIng];
    row.id = t.value;
    if (t.value === NEW_ING) { row.newUnit = row.newUnit || 'g'; row.newAisle = row.newAisle || state.aisles[0]; }
    render();
  } else if (t.dataset.receipt === 'store') {
    ui.receipt.store = t.value; render();
  } else if (t.dataset.receiptIng !== undefined) {
    const l = ui.receipt.lines[+t.dataset.receiptIng]; l.id = t.value; l.include = !!t.value; l.remembered = false; render();
  } else if (t.dataset.receiptInc !== undefined) {
    ui.receipt.lines[+t.dataset.receiptInc].include = t.checked; render();
  } else if (t.matches('[data-receipt-photo]') && t.files?.[0]) {
    const r = ui.receipt; r.busy = true; r.progress = 0; render();
    try {
      const text = await ocrImage(t.files[0], (p) => {
        r.progress = p;
        const bar = $view.querySelector('.meter > i'); if (bar) bar.style.width = `${Math.round(p * 100)}%`;
      });
      r.busy = false;
      readReceipt(text);
    } catch (err) {
      console.error(err); r.busy = false; render();
      toast('Couldn’t read the photo. Check you’re online, or paste the text instead.');
    }
  } else if (t.dataset.draftNew !== undefined && t.tagName === 'SELECT') {
    ui.draft.ingredients[+t.dataset.draftNew][t.dataset.k] = t.value; render();
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.search === 'recipe' || t.dataset.search === 'price') {
    ui[t.dataset.search === 'recipe' ? 'recipeQuery' : 'priceQuery'] = t.value;
    const pos = t.selectionStart;
    render();
    const again = $view.querySelector(`[data-search="${t.dataset.search}"]`);
    again.focus(); again.setSelectionRange(pos, pos);
  } else if (t.dataset.receipt === 'text') {
    ui.receipt.text = t.value;
  } else if (t.dataset.paid) {
    if (t.value === '') delete state.shopping.paid[t.dataset.paid]; else state.shopping.paid[t.dataset.paid] = t.value;
    persist();
  } else if (t.dataset.draft) {
    const k = t.dataset.draft;
    ui.draft[k] = k === 'method' ? t.value.split('\n') : t.value;
  } else if (t.dataset.draftQty !== undefined) {
    ui.draft.ingredients[+t.dataset.draftQty].qty = t.value;
  } else if (t.dataset.draftNew !== undefined && t.tagName === 'INPUT') {
    ui.draft.ingredients[+t.dataset.draftNew][t.dataset.k] = t.value;
  }
});

document.addEventListener('submit', (e) => {
  const f = e.target;
  e.preventDefault();
  if (f.dataset.form === 'recipe') saveRecipe();
  if (f.dataset.form === 'price') savePrice(f);
});

function saveRecipe() {
  const d = ui.draft;
  if (!d.name.trim()) return toast('Give the recipe a name');
  const rows = d.ingredients.filter((x) => x.id);
  const noQty = rows.find((x) => !(parseFloat(x.qty) > 0));
  if (noQty) {
    const nm = noQty.id === NEW_ING ? noQty.newName : state.ingredients.find((i) => i.id === noQty.id)?.name;
    return toast(`Add an amount for ${nm || 'every ingredient'}`);
  }
  const unnamed = rows.find((x) => x.id === NEW_ING && !String(x.newName || '').trim());
  if (unnamed) return toast('Give each new ingredient a name');
  if (!rows.length) return toast('Add at least one ingredient');
  // Create any new ingredients first, with a price for this supermarket if given.
  const store = state.settings.store;
  const ingredients = rows.map((x) => {
    if (x.id !== NEW_ING) return { id: x.id, qty: parseFloat(x.qty), ...(x.or?.length ? { or: x.or } : {}) };
    const size = parseFloat(x.newSize);
    const price = parseFloat(x.newPrice);
    const name = x.newName.trim();
    const existing = state.ingredients.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (existing) return { id: existing.id, qty: parseFloat(x.qty) };
    const ing = { id: slug(name), name, unit: x.newUnit || 'g', aisle: x.newAisle || state.aisles[0], staple: false, packs: size > 0 && price >= 0 ? { [store]: { size, price } } : {}, aliases: [], updatedAt: now() };
    state.ingredients.push(ing);
    return { id: ing.id, qty: parseFloat(x.qty) };
  });
  const rec = {
    id: d._for === 'new' ? slug(d.name) : d._for,
    name: d.name.trim(),
    servings: Math.max(1, parseInt(d.servings, 10) || 4),
    minutes: parseInt(d.minutes, 10) || 0,
    tags: d.tags,
    kcal: parseInt(d.kcal, 10) || null,
    protein: parseInt(d.protein, 10) || null,
    ingredients,
    method: (d.method || []).map((s) => s.trim()).filter(Boolean),
    ...(d.tags.includes('batch') ? { fresh: (d.fresh || []).filter((id) => ingredients.some((x) => x.id === id)) } : {}),
    ...(d.source ? { source: d.source } : {}),
    ...(d.sourceName ? { sourceName: d.sourceName } : {}),
    ...(d.rating ? { rating: d.rating, ratingCount: d.ratingCount } : {}),
    updatedAt: now(),
  };
  const i = state.recipes.findIndex((r) => r.id === rec.id);
  if (i >= 0) state.recipes[i] = rec; else state.recipes.push(rec);
  ui.draft = null;
  persist(); go(`#recipe/${encodeURIComponent(rec.id)}`); toast('Recipe saved');
}

function savePrice(f) {
  const fd = new FormData(f);
  const id = f.dataset.id;
  const name = String(fd.get('name') || '').trim();
  if (!name) return toast('Give it a name');
  const packs = {};
  for (const s of state.supermarkets) {
    const size = parseFloat(fd.get(`size-${s.id}`));
    const price = parseFloat(fd.get(`price-${s.id}`));
    if (size > 0 && price >= 0) packs[s.id] = { size, price };
  }
  if (!Object.keys(packs).length) return toast('Add a pack size and price for at least one supermarket');
  const ing = { id: id === 'new' ? slug(name) : id, name, unit: fd.get('unit'), aisle: fd.get('aisle'), staple: fd.get('staple') === 'on', packs, updatedAt: now() };
  const i = state.ingredients.findIndex((x) => x.id === ing.id);
  if (i >= 0) state.ingredients[i] = ing; else state.ingredients.push(ing);
  persist(); go('#prices'); toast('Saved');
}

// ---------------------------------------------------------------- Boot ----
window.addEventListener('hashchange', () => { closeSheet(); render(); });

(async function boot() {
  try {
    state = await store.load();
    render();
    clearTimeout(window.__hmpBoot);
  } catch (err) {
    console.error(err);
    $view.innerHTML = `<div class="card"><h1>Couldn’t start</h1><p>${esc(err.message)}</p><p class="small muted">Your data is safe. Try fetching a fresh copy of the app.</p><button class="btn primary block" onclick="window.hmpHardReload && window.hmpHardReload()">Fix and reload</button></div>`;
    clearTimeout(window.__hmpBoot);
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // When a new version takes over, reload once so this page runs it too.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
  }
})();
