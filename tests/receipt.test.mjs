// Run with: node --test tests/receipt.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseReceipt, guessStore, matchReceiptLine, packPriceFor } from '../js/receipt.js';

const prices = JSON.parse(readFileSync(new URL('../data/prices.json', import.meta.url)));
const state = { ingredients: prices.ingredients, receiptMap: {} };

const LIDL = `LIDL
Unit 4 Some Road
GBP
Chicken Thigh Fillets      4.99 A
Chopped Tomatoes           0.98 A
2 x 0.49
Brown Onions 1kg           0.85 A
Semi Skimmed Milk 4pt      1.55 A
Lidl Plus discount        -0.20
Penne Pasta 1kg            0.89 A
Carrier bag                0.10 B
Basmati Rice 1kg           1.29 A
TOTAL                     10.55
Card                      10.55
Lidl Plus savings          0.20`;

const MORRISONS = `MORRISONS
M CHKN BRST FLLTS 650G     4.25
M SALMN FLLTS X4           5.50
LOOSE CARROTS 0.512kg @ £0.80/kg 0.41
M SAVERS CHPD TOMS         0.45
2 @ £0.45
M DBL CRM 300ML            1.35
BALANCE DUE               12.41
VISA CONTACTLESS          12.41`;

test('reads a Lidl receipt', () => {
  assert.equal(guessStore(LIDL), 'lidl');
  const lines = parseReceipt(LIDL);
  assert.deepEqual(lines.map((l) => l.name), ['Chicken Thigh Fillets', 'Chopped Tomatoes', 'Brown Onions 1kg', 'Semi Skimmed Milk 4pt', 'Penne Pasta 1kg', 'Basmati Rice 1kg']);
  const tom = lines[1];
  assert.equal(tom.count, 2);
  assert.equal(tom.paid, 0.98);
  assert.equal(lines[3].paid, 1.35); // discount applied
});

test('reads a Morrisons receipt with shorthand and loose veg', () => {
  assert.equal(guessStore(MORRISONS), 'morrisons');
  const lines = parseReceipt(MORRISONS);
  const ids = lines.map((l) => matchReceiptLine(l.name, state).id);
  assert.deepEqual(ids, ['chicken-breast', 'salmon', 'carrot', 'chopped-tomatoes', 'double-cream']);
  const carrots = lines[2];
  assert.equal(carrots.perKg, 0.8);
  assert.equal(packPriceFor(carrots, prices.ingredients.find((i) => i.id === 'carrot'), 'morrisons'), 0.8);
  assert.equal(lines[3].count, 2);
  assert.equal(packPriceFor(lines[3], prices.ingredients.find((i) => i.id === 'chopped-tomatoes'), 'morrisons'), 0.45);
});

test('remembers confirmed matches', () => {
  const s = { ingredients: prices.ingredients, receiptMap: { 'mystery thing': 'pesto' } };
  assert.deepEqual(matchReceiptLine('MYSTERY THING', s), { id: 'pesto', remembered: true });
});
