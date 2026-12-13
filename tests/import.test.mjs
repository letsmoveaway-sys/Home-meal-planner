// Run with: node --test tests/import.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLine, matchIngredient, toQty, splitRecipeText } from '../js/parse.js';
import { recipeFromHtml, recipeFromText, isoMinutes, normaliseUrl } from '../js/importer.js';

const ings = JSON.parse(readFileSync(new URL('../data/prices.json', import.meta.url))).ingredients;
const read = (line) => {
  const p = parseLine(line);
  const ing = matchIngredient(p.text, ings);
  return ing ? [ing.id, toQty(p, ing, 'lidl')] : [null, null];
};

test('reads common ingredient lines', () => {
  const cases = {
    '500g beef mince': ['beef-mince', 500],
    '2 onions, finely chopped': ['onion', 300],
    '1 tin chopped tomatoes': ['chopped-tomatoes', 400],
    '2 x 400g tins chopped tomatoes': ['chopped-tomatoes', 800],
    '3 garlic cloves, crushed': ['garlic', 0.3],
    '2 tbsp olive oil': ['oil', 30],
    '1½ kg potatoes': ['potato', 1500],
    '4 large eggs': ['eggs', 4],
    '1 pack tortilla wraps': ['wraps', 8],
    'a handful of spinach': ['spinach', 30],
    '400g can kidney beans, drained': ['kidney-beans', 400],
    '250g basmati rice': ['rice', 250],
  };
  for (const [line, want] of Object.entries(cases)) assert.deepEqual(read(line), want, line);
});

test('unknown ingredients are left for the user', () => {
  assert.equal(read('2 courgettes')[0], null);
  assert.equal(read('400g tin butter beans')[0], null);
  assert.equal(read('4 spring onions')[0], 'spring-onions');
  assert.equal(read('1 tsp black pepper')[0], 'salt-pepper');
  assert.equal(read('2 tbsp tomato puree')[0], 'tomato-puree');
  assert.equal(read('200ml coconut milk')[0], 'coconut-milk');
});

test('splits a pasted recipe into name, servings, ingredients and method', () => {
  const r = splitRecipeText('Easy chicken curry\nServes 4\nIngredients\n500g chicken thighs\n2 onions\nMethod\n1. Fry the onions.\n2. Add the chicken.');
  assert.equal(r.name, 'Easy chicken curry');
  assert.equal(r.servings, 4);
  assert.deepEqual(r.ingLines, ['500g chicken thighs', '2 onions']);
  assert.deepEqual(r.method, ['Fry the onions.', 'Add the chicken.']);
});

test('reads schema.org recipe data from a web page', () => {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [{ '@type': 'WebPage' }, {
      '@type': ['Recipe'], name: 'Mac &amp; cheese', recipeYield: ['4', '4 servings'], totalTime: 'PT1H5M',
      recipeIngredient: ['300g macaroni', '200g cheddar, grated'],
      recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ '@type': 'HowToStep', text: '<p>Boil the pasta.</p>' }] }, { '@type': 'HowToStep', text: 'Stir in the cheese.' }],
    }],
  })}</script></head><body></body></html>`;
  const r = recipeFromHtml(html);
  assert.equal(r.name, 'Mac & cheese');
  assert.equal(r.servings, 4);
  assert.equal(r.minutes, 65);
  assert.deepEqual(r.ingLines, ['300g macaroni', '200g cheddar, grated']);
  assert.deepEqual(r.method, ['Boil the pasta.', 'Stir in the cheese.']);
});

test('reads a reader-mode text page with headings', () => {
  const r = recipeFromText('Title: Lentil soup\n\n## Ingredients\n* 200g red lentils\n* 1 onion\n\n## Method\n1. Fry the onion.\n2. Add lentils and water.');
  assert.equal(r.name, 'Lentil soup');
  assert.deepEqual(r.ingLines, ['200g red lentils', '1 onion']);
  assert.equal(r.method.length, 2);
});

test('helpers', () => {
  assert.equal(isoMinutes('PT45M'), 45);
  assert.equal(normaliseUrl('Look at this https://www.bbcgoodfood.com/recipes/x yum'), 'https://www.bbcgoodfood.com/recipes/x');
  assert.equal(normaliseUrl('hello'), null);
});
