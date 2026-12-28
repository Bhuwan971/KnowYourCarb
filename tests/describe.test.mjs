import test from 'node:test';
import assert from 'node:assert/strict';
import { describeMeal, parseAmount } from '../server/describe.mjs';
import { estimate } from '../server/analysis.mjs';
import { fakeProvider, perception, perceptionItem } from './helpers.mjs';

const names = (text) => describeMeal(text).items.map((item) => item.name.toLowerCase());
const only = (text) => {
  const { items } = describeMeal(text);
  assert.equal(items.length, 1, `${text}: ${items.map((item) => item.name)}`);
  return items[0];
};
const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} vs ${expected}`);

test('amounts: digits, decimals, fractions, number words and vague quantities', () => {
  const amount = (text) => {
    const { quantity, unit, size, food } = parseAmount(text);
    return [quantity, unit, size, food];
  };
  assert.deepEqual(amount('2 eggs'), [2, null, null, 'eggs']);
  assert.deepEqual(amount('1.5 cups of cooked rice'), [1.5, 'cups', null, 'cooked rice']);
  assert.deepEqual(amount('1/2 cup oatmeal'), [0.5, 'cup', null, 'oatmeal']);
  assert.deepEqual(amount('1 1/2 cups milk'), [1.5, 'cups', null, 'milk']);
  assert.deepEqual(amount('two slices of toast'), [2, 'slices', null, 'toast']);
  assert.deepEqual(amount('half a banana'), [0.5, null, null, 'banana']);
  assert.deepEqual(amount('a couple of cookies'), [2, null, null, 'cookies']);
  assert.deepEqual(amount('a few strawberries'), [3, null, null, 'strawberries']);
  assert.deepEqual(amount('a dozen grapes'), [12, null, null, 'grapes']);
  assert.deepEqual(amount('200g chicken breast'), [200, 'g', null, 'chicken breast']);
  assert.deepEqual(amount('8 fl oz orange juice'), [8, 'fl oz', null, 'orange juice']);
  assert.deepEqual(amount('2 tbsp peanut butter'), [2, 'tbsp', null, 'peanut butter']);
  assert.deepEqual(amount('a large apple'), [1, null, 'large', 'apple']);
  assert.deepEqual(amount('3 small tortillas'), [3, null, 'small', 'tortillas']);
  assert.deepEqual(amount('a can of cola'), [1, 'can', null, 'cola']);
  assert.deepEqual(amount('rice 1 cup'), [1, 'cup', null, 'rice']);
  assert.deepEqual(amount('banana x2'), [2, null, null, 'banana']);
  assert.deepEqual(amount('I had some rice for lunch'), [null, null, null, 'rice']);
  // A container word is a unit only before "of"; otherwise it is part of the food's name.
  assert.deepEqual(amount('a bag of chips'), [1, 'bag', null, 'chips']);
  assert.deepEqual(amount('a granola bar'), [1, null, null, 'granola bar']);
  // Unicode fractions and "and a half" are normalized by describeMeal before parsing.
  near(only('½ cup cooked rice').portionGrams, 79, 3);
  near(only('1½ cups cooked rice').portionGrams, 237, 5);
  near(only('one and a half cups of cooked rice').portionGrams, 237, 5);
  near(only('a grande latte').portionGrams, 480, 15);
});

test('single dishes stay whole; separate foods are split', () => {
  for (const dish of [
    'mac and cheese',
    'peanut butter and jelly sandwich',
    'rice and beans',
    'spaghetti with meat sauce',
    'macaroni and cheese',
  ])
    assert.equal(describeMeal(dish).items.length, 1, dish);
  assert.match(only('mac and cheese').referenceDescription, /Macaroni or noodles with cheese/);
  assert.match(only('rice and beans').referenceDescription, /Beans and rice|Rice.*beans/i);

  assert.deepEqual(names('bagel with cream cheese'), ['bagel', 'cream cheese']);
  assert.deepEqual(names('pancakes with syrup'), ['pancakes', 'syrup']);
  assert.deepEqual(names('2 eggs and toast'), ['eggs', 'toast']);
  assert.deepEqual(names('coffee with milk and sugar'), ['coffee', 'milk', 'sugar']);
  assert.deepEqual(names('burger and fries'), ['burger', 'fries']);
  assert.deepEqual(names('2 eggs, 1 slice toast; 1 cup orange juice\nan apple'), [
    'eggs',
    'toast',
    'orange juice',
    'apple',
  ]);
  // "fish and chips" is two USDA foods: fried fish and fries (not potato chips).
  const [fish, chips] = describeMeal('fish and chips').items;
  assert.match(fish.referenceDescription, /^Fish.*fried/);
  assert.match(chips.referenceDescription, /french fries/);
});

test('a stated amount with a USDA weight gets a tight range', () => {
  const rice = only('1 cup cooked white rice');
  assert.equal(rice.nutritionBasis, 'reference');
  assert.equal(rice.visibility, 'clear');
  assert.match(rice.referenceDescription, /^Rice, white, cooked/);
  near(rice.portionGrams, 160, 4);
  near(rice.carbs, 45, 2);
  assert.equal(rice.confidence, 'high');
  assert.ok(rice.carbsRange.max - rice.carbsRange.min < 0.3 * rice.carbs);
  assert.deepEqual(rice.checks, []);

  const weighed = only('150 g cooked pasta');
  assert.equal(weighed.portionGrams, 150);
  assert.equal(weighed.confidence, 'high');
  assert.ok(weighed.carbsRange.max - weighed.carbsRange.min < 0.12 * weighed.carbs);

  const eggs = only('2 eggs');
  assert.equal(eggs.portionGrams, 100);
  assert.ok(eggs.carbs < 2);

  const tablets = only('3 glucose tablets');
  assert.equal(tablets.carbs, 12);
  assert.equal(tablets.dataset, 'extra');
  assert.equal(only('1 tube glucose gel').carbs, 15);
  near(only('a juice box').portionGrams, 209, 1);
});

test('no amount: USDA typical serving, marked assumed, with a wide range and a note', () => {
  const rice = only('cooked rice');
  assert.equal(rice.visibility, 'assumed');
  assert.match(rice.checks.join(' '), /No amount given — assumed a typical serving/);
  assert.notEqual(rice.confidence, 'high');
  near(rice.carbsRange.min, rice.carbs * 0.5, 0.2);
  near(rice.carbsRange.max, rice.carbs * 1.75, 0.2);
  assert.equal(rice.portion, 'typical serving');
  assert.match(describeMeal('cooked rice').uncertainty, /No amount was given for Cooked rice/);

  // Additions named without an amount ("with milk") may be far less than a serving.
  const [, milk] = describeMeal('1 cup oatmeal with milk').items;
  assert.equal(milk.visibility, 'assumed');
  assert.ok(milk.carbsRange.min <= milk.carbs * 0.2);
  assert.match(milk.checks.join(' '), /As an addition it may be much less/);

  // Vague containers get a default size, a wide range and a note.
  const juice = only('a glass of orange juice');
  near(juice.portionGrams, 248, 10);
  assert.match(juice.checks.join(' '), /glass is not a fixed measure/);
  assert.ok(juice.carbsRange.max - juice.carbsRange.min > 0.6 * juice.carbs);
  assert.notEqual(juice.confidence, 'high');

  // "large fries" is a large serving, not one large fry.
  assert.ok(only('large fries').portionGrams > 100);
});

test('items have the same shape as the AI path', async () => {
  const fake = fakeProvider({
    perceive: () =>
      perception([
        perceptionItem({
          name: 'Rice',
          search: 'rice, white, cooked',
          household: { quantity: 1, unit: 'cup' },
          portion: '1 cup',
          portionGrams: 158,
          portionRange: { min: 140, max: 176 },
          carbs: 44,
          calories: 205,
          protein: 4,
          fat: 0.4,
        }),
      ]),
  });
  const ai = (
    await estimate('image', {
      provider: 'openrouter',
      apiKey: 'test',
      model: 'm',
      fetchImpl: fake.fetchImpl,
    })
  ).items[0];
  const local = only('1 cup cooked white rice');
  const optional = new Set(['sizing', 'alternatives']);
  const keys = (item) =>
    Object.keys(item)
      .filter((key) => !optional.has(key))
      .sort();
  assert.deepEqual(keys(local), keys(ai));
  for (const key of ['fdcId', 'referenceDescription', 'dataset', 'nutritionPer100g', 'portions'])
    assert.ok(local[key] != null, key);
  // Fiber and sugar come through whenever USDA has them.
  assert.ok(local.nutritionPer100g.fiber >= 0 && local.fiber >= 0);
  assert.ok(local.nutritionPer100g.sugar >= 0 && local.sugar >= 0);
  const result = describeMeal('1 cup cooked white rice');
  assert.deepEqual(Object.keys(result).sort(), [
    'grounding',
    'items',
    'title',
    'uncertainty',
    'unmatched',
  ]);
  assert.deepEqual(result.grounding, { matched: 1, total: 1 });
});

test('look-alikes that differ in sugar become alternatives; other variants do not', () => {
  const cola = only('a can of cola');
  near(cola.carbs, 38.5, 2);
  assert.equal(cola.alternatives.length, 1);
  assert.match(cola.alternatives[0].name, /diet/);
  assert.match(cola.alternatives[0].referenceDescription, /diet/);
  assert.equal(cola.alternatives[0].portionGrams, cola.portionGrams);
  assert.ok(cola.alternatives[0].carbs < 2);
  assert.deepEqual(cola.alternatives[0].checks, []);

  const diet = only('a can of diet coke');
  assert.ok(diet.carbs < 2);
  assert.match(diet.alternatives[0].name, /regular/);
  assert.ok(diet.alternatives[0].carbs > 30);

  const tea = only('16 fl oz unsweetened iced tea');
  assert.ok(tea.carbs < 3);
  assert.ok(tea.alternatives.some((alt) => /sweetened/.test(alt.name) && alt.carbs > 15));

  // White vs brown rice, or whole vs skim milk, is not a carb-relevant look-alike.
  assert.equal(only('1 cup cooked white rice').alternatives, undefined);
  assert.equal(only('1 cup whole milk').alternatives, undefined);
});

test('unmatched phrases are reported, never guessed; nothing matched is a 422', () => {
  const mixed = describeMeal('2 eggs, poha, 1 slice toast');
  assert.deepEqual(
    mixed.items.map((item) => item.name),
    ['Eggs', 'Toast'],
  );
  assert.deepEqual(mixed.unmatched, ['poha']);
  assert.match(mixed.uncertainty, /Not recognised and not counted: poha/);
  // A known word next to an unknown food name is not a match for the unknown food.
  assert.deepEqual(describeMeal('1 cup rice, chicken xyzzy').unmatched, ['chicken xyzzy']);

  for (const nothing of ['poha', 'asdf qwerty', '!!!', '42'])
    assert.throws(
      () => describeMeal(nothing),
      (error) => error.status === 422 && /couldn’t match/.test(error.message),
      nothing,
    );

  // A stand-in for a dish USDA does not list is flagged and never better than low confidence.
  const chana = only('1 cup chana masala');
  assert.match(chana.checks.join(' '), /closest one/);
  assert.equal(chana.confidence, 'low');
  // Extra words USDA does not know are reported on the item.
  assert.match(only('grandma’s stew').checks.join(' '), /“grandma” was not part of the match/);
});

test('a whole meal is described in a few milliseconds', () => {
  describeMeal('rice');
  const started = performance.now();
  const meal = describeMeal(
    '2 scrambled eggs, 2 slices whole wheat toast with butter, a banana and a large coffee with milk',
  );
  const elapsed = performance.now() - started;
  assert.equal(meal.items.length, 6);
  assert.equal(meal.title, 'Scrambled eggs, whole wheat toast and butter');
  assert.ok(elapsed < 250, `${elapsed} ms`);
});
