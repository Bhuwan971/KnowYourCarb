import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getFood, searchFoods, foodCount } from '../server/foods.mjs';
import { describeMeal } from '../server/describe.mjs';

const extra = JSON.parse(
  readFileSync(new URL('../server/data/extra-foods.json', import.meta.url), 'utf8'),
);
const usda = JSON.parse(
  readFileSync(new URL('../server/data/usda-foods.json', import.meta.url), 'utf8'),
);

test('every correction names a real USDA record and says where its values come from', () => {
  assert.ok(extra.corrections.length > 0);
  for (const fix of extra.corrections) {
    const row = usda.foods.find((food) => food[0] === fix.id);
    assert.ok(row, `${fix.id} is in the USDA file`);
    assert.equal(row[1], fix.description, 'the description guards against a shifted id');
    assert.ok(fix.source.length > 40, `${fix.description} has a source`);
    assert.ok(fix.per100g || fix.portions, `${fix.description} changes something`);
  }
});

test('corrections do not add to the count of USDA foods', () => {
  assert.equal(foodCount(), usda.foods.length);
});

test('paneer uses label values, says so, and keeps a wide range', () => {
  const paneer = getFood(2705740);
  assert.equal(paneer.dataset, 'extra');
  assert.equal(paneer.per100g.carbs, 3.6);
  assert.match(paneer.caution, /22\.5 g/);
  assert.match(paneer.source, /Branded Foods/);
  assert.equal(searchFoods('paneer')[0].id, 2705740);

  const [item] = describeMeal('200 g paneer').items;
  assert.equal(item.portionGrams, 200);
  assert.equal(item.carbs, 7.2);
  assert.ok(
    item.carbsRange.min <= 2 && item.carbsRange.max >= 24.8,
    JSON.stringify(item.carbsRange),
  );
  assert.equal(item.confidence, 'low');
  assert.equal(item.dataset, 'extra');
  assert.ok(item.checks.some((check) => /Check your package/.test(check)));
});

test('a dish made with paneer keeps its own USDA record', () => {
  const [item] = describeMeal('1 cup palak paneer').items;
  assert.equal(item.dataset, 'fndds');
  assert.equal(item.checks.length, 0);
});

test('a rice cake weighs what USDA SR Legacy says a full-size one does', () => {
  const cake = getFood(2708162);
  assert.equal(cake.dataset, 'fndds', 'only the portion changed, so the nutrition is still USDA');
  assert.deepEqual(cake.portions[0], { label: '1 cake', grams: 9 });
  assert.equal(cake.portions.filter((portion) => portion.label === '1 cake').length, 1);
  const [item] = describeMeal('2 rice cakes').items;
  assert.equal(item.portionGrams, 18);
  assert.ok(item.carbs > 13 && item.carbs < 16, String(item.carbs));
});

test('the app keeps a food’s caution and carb span when the amount changes', async () => {
  const { itemFromFood, withHouseholdPortion, withPortionWeight, titleFromItems } =
    await import('../src/lib/model.ts');
  const record = searchFoods('paneer')[0];
  assert.deepEqual(record.carbsPer100gRange, { min: 1, max: 12.4 });

  const cup = itemFromFood(record);
  assert.equal(cup.portionGrams, 246);
  assert.equal(cup.carbs, 8.9);
  assert.deepEqual(cup.carbsRange, { min: 2.5, max: 30.5 });
  assert.equal(cup.confidence, 'low');
  assert.match(cup.checks[0], /Check your package/);

  // Weighing it removes the portion doubt, not the doubt about the data.
  const weighed = withPortionWeight(cup, 100);
  assert.equal(weighed.carbs, 3.6);
  assert.deepEqual(weighed.carbsRange, { min: 1, max: 12.4 });

  const half = withHouseholdPortion(cup, { label: '1 cup', grams: 246 }, 0.5);
  assert.deepEqual(half.carbsRange, { min: 1.2, max: 15.3 });
  assert.match(half.checks[0], /Check your package/);

  // An ordinary food still gets the plain ±10% and no note.
  const rice = itemFromFood(searchFoods('white rice cooked')[0]);
  assert.equal(rice.checks.length, 0);
  assert.equal(rice.carbsPer100gRange, undefined);
  assert.ok(rice.carbsRange.max - rice.carbsRange.min <= rice.carbs * 0.21);

  const [described] = describeMeal('200 g paneer').items;
  assert.deepEqual(described.carbsPer100gRange, { min: 1, max: 12.4 });
  assert.match(described.caution, /Check your package/);

  assert.equal(titleFromItems([]), '');
  assert.equal(titleFromItems([{ name: 'Toast' }]), 'Toast');
  assert.equal(titleFromItems([{ name: 'Toast' }, { name: 'Banana' }]), 'Toast and banana');
  assert.equal(
    titleFromItems([{ name: 'Toast' }, { name: 'Banana' }, { name: 'Tea' }, { name: ' ' }]),
    'Toast, banana and 1 more',
  );
});
