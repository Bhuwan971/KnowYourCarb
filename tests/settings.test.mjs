import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultDiabetes,
  defaultSettings,
  doseCarbs,
  normalizeSettings,
  totalCarbs,
  tracksGlucose,
} from '../src/lib/model.ts';
import { defaultDoseSettings, suggestDose, validDoseSettings } from '../src/lib/insulin.ts';
import { defaultTargets, fromUnit, toUnit } from '../src/lib/glucose.ts';

const withDiabetes = (diabetes) => ({
  ...defaultSettings,
  diabetes: { ...defaultDiabetes, ...diabetes },
});
const withDose = (dose) => withDiabetes({ dose: { ...defaultDoseSettings, ...dose } });
const item = (carbs, extra = {}) => ({
  id: 'i',
  name: 'Food',
  portion: '1',
  carbs,
  servings: 1,
  ...extra,
});

test('diabetes tracking is off by default, with the consensus range and no ratios', () => {
  assert.equal(defaultDiabetes.mode, 'none');
  assert.equal(defaultDiabetes.unit, 'mgdl');
  assert.equal(defaultDiabetes.carbBasis, 'total');
  assert.equal(defaultDiabetes.targetLow, defaultTargets.targetLow);
  assert.equal(defaultDiabetes.targetHigh, defaultTargets.targetHigh);
  assert.equal(defaultDiabetes.dose.enabled, false);
  assert.equal(defaultDiabetes.dose.icr, null);
  assert.equal(defaultDiabetes.dose.isf, null);
  assert.equal(validDoseSettings(defaultDiabetes.dose), null);
  assert.deepEqual(normalizeSettings(defaultSettings), defaultSettings);
});

test('glucose tracking follows the diabetes mode', () => {
  assert.equal(tracksGlucose(defaultSettings), false);
  for (const mode of ['type1', 'type2', 'other'])
    assert.equal(tracksGlucose(withDiabetes({ mode })), true);
  assert.equal(tracksGlucose(withDiabetes({ mode: 'none' })), false);
});

test('a journal saved before diabetes tracking existed gains the defaults', () => {
  const old = { haptics: false, goal: 150, name: 'Asha', onboarded: true };
  const settings = normalizeSettings(old);
  assert.deepEqual(settings, { ...old, diabetes: defaultDiabetes });
  assert.equal(tracksGlucose(settings), false);
  for (const nothing of [undefined, null, {}, 'settings', 7])
    assert.deepEqual(normalizeSettings(nothing), defaultSettings);
});

test('partly saved diabetes and dose settings are filled in, keeping what was saved', () => {
  const settings = normalizeSettings({
    name: 'Asha',
    diabetes: {
      mode: 'type1',
      unit: 'mmol',
      dose: { enabled: true, icr: 12, icrByMeal: { Breakfast: 8 } },
    },
  });
  assert.equal(settings.name, 'Asha');
  assert.equal(settings.haptics, true);
  assert.deepEqual(settings.diabetes, {
    ...defaultDiabetes,
    mode: 'type1',
    unit: 'mmol',
    dose: { ...defaultDoseSettings, enabled: true, icr: 12, icrByMeal: { Breakfast: 8 } },
  });
  assert.equal(
    normalizeSettings({ diabetes: { mode: 'type2', dose: null } }).diabetes.dose.target,
    110,
  );
});

test('normalizing never shares or mutates the defaults', () => {
  const before = JSON.stringify([defaultSettings, defaultDiabetes, defaultDoseSettings]);
  const saved = { diabetes: { mode: 'type1', dose: { icrByMeal: { Lunch: 9 } } } };
  const first = normalizeSettings(saved);
  first.diabetes.targetLow = 99;
  first.diabetes.dose.icr = 3;
  first.diabetes.dose.icrByMeal.Dinner = 4;
  assert.equal(JSON.stringify([defaultSettings, defaultDiabetes, defaultDoseSettings]), before);
  assert.deepEqual(saved.diabetes.dose.icrByMeal, { Lunch: 9 }, 'the saved object is not modified');
  const second = normalizeSettings({});
  assert.notEqual(second.diabetes, defaultDiabetes);
  assert.notEqual(second.diabetes.dose, defaultDoseSettings);
  assert.notEqual(second.diabetes.dose.icrByMeal, defaultDoseSettings.icrByMeal);
  assert.equal(second.diabetes.dose.icr, null);
});

test('settings that could not have been saved by the app are rejected whole', () => {
  for (const patch of [
    { name: 5 },
    { haptics: 'yes' },
    { onboarded: 1 },
    { goal: 0 },
    { goal: -20 },
    { goal: NaN },
    { goal: '150' },
  ])
    assert.equal(normalizeSettings({ ...defaultSettings, ...patch }), null, JSON.stringify(patch));
  for (const diabetes of [
    { mode: 'type3' },
    { mode: undefined },
    { unit: 'mg' },
    { carbBasis: 'keto' },
    { targetLow: 59 },
    { targetLow: 101 },
    { targetLow: NaN },
    { targetLow: '70' },
    { targetHigh: 119 },
    { targetHigh: 251 },
    { targetHigh: Infinity },
    { targetHigh: null },
  ])
    assert.equal(normalizeSettings(withDiabetes(diabetes)), null, JSON.stringify(diabetes));
});

test('the target range limits are accepted at their edges, in either unit', () => {
  for (const diabetes of [
    { targetLow: 60 },
    { targetLow: 100 },
    { targetHigh: 120 },
    { targetHigh: 250 },
  ])
    assert.notEqual(normalizeSettings(withDiabetes(diabetes)), null, JSON.stringify(diabetes));
  // The same limits as a person using mmol/L sees and types them.
  for (const [key, limit] of [
    ['targetLow', 60],
    ['targetLow', 100],
    ['targetHigh', 120],
    ['targetHigh', 250],
  ]) {
    const typed = fromUnit(toUnit(limit, 'mmol'), 'mmol');
    assert.notEqual(
      normalizeSettings(withDiabetes({ unit: 'mmol', [key]: typed })),
      null,
      `${key} ${typed}`,
    );
  }
  // One step beyond the displayed limit is still refused.
  for (const [key, value] of [
    ['targetLow', 3.2],
    ['targetLow', 5.7],
    ['targetHigh', 6.5],
    ['targetHigh', 14],
  ])
    assert.equal(
      normalizeSettings(withDiabetes({ unit: 'mmol', [key]: fromUnit(value, 'mmol') })),
      null,
      `${key} ${value}`,
    );
});

test('unsafe dose settings make the saved settings unreadable rather than silently used', () => {
  for (const dose of [
    { icr: 0 },
    { icr: 0.5 },
    { icr: 500 },
    { icr: '10' },
    { isf: 1 },
    { isf: 1000 },
    { isf: -40 },
    { target: 60 },
    { target: 300 },
    { diaHours: 1 },
    { diaHours: 24 },
    { increment: 0.25 },
    { increment: 2 },
    { maxBolus: 0 },
    { maxBolus: 100 },
    { enabled: 'true' },
    { icrByMeal: { Breakfast: 0 } },
    { icrByMeal: { Breakfast: '8' } },
  ])
    assert.equal(normalizeSettings(withDose(dose)), null, JSON.stringify(dose));
});

test('the helper can be saved switched on before a carb ratio exists, and then stays silent', () => {
  const settings = normalizeSettings(withDose({ enabled: true, icr: null }));
  assert.notEqual(settings, null);
  assert.equal(suggestDose({ carbs: 60, settings: settings.diabetes.dose }).status, 'setup');
});

test('normalized settings survive a save and reload unchanged', () => {
  const settings = normalizeSettings({
    name: 'Asha',
    goal: 180,
    diabetes: {
      mode: 'type1',
      unit: 'mmol',
      targetLow: fromUnit(4, 'mmol'),
      targetHigh: fromUnit(9, 'mmol'),
      carbBasis: 'net',
      dose: {
        enabled: true,
        icr: 9.5,
        isf: fromUnit(2.5, 'mmol'),
        target: fromUnit(5.8, 'mmol'),
        diaHours: 5,
        increment: 0.05,
        maxBolus: 12,
        icrByMeal: { Breakfast: 7 },
      },
    },
  });
  assert.notEqual(settings, null);
  assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(settings))), settings);
  const result = suggestDose({
    carbs: 57,
    glucose: fromUnit(8.3, 'mmol'),
    settings: settings.diabetes.dose,
    mealType: 'Breakfast',
  });
  // 57 ÷ 7 = 8.14 u; (149.5 − 104.5) ÷ 45 = 1 u.
  assert.equal(result.status, 'ok');
  assert.equal(result.suggested, 9.15);
});

test('dose carbs are total carbs, or total minus fiber for people who count net carbs', () => {
  const items = [item(30, { fiber: 4 }), item(12.5, { fiber: 2.5, servings: 2 }), item(20)];
  assert.equal(doseCarbs(items, 'total'), 75);
  assert.equal(doseCarbs(items, 'total'), totalCarbs(items));
  assert.equal(doseCarbs(items, 'net'), 66);
  assert.equal(doseCarbs([], 'net'), 0);
  assert.equal(doseCarbs([], 'total'), 0);
});

test('net carbs never go below zero for a food and never exceed total carbs', () => {
  // Fiber above carbs (label rounding) must not cancel carbs from another food.
  assert.equal(doseCarbs([item(2, { fiber: 5 }), item(40)], 'net'), 40);
  assert.equal(
    doseCarbs(
      [item(0.3, { fiber: 0.1 }), item(0.3, { fiber: 0.1 }), item(0.3, { fiber: 0.1 })],
      'net',
    ),
    0.6,
  );
  for (const items of [
    [item(45, { fiber: 0.6 }), item(20, { fiber: 7.5, servings: 1.5 })],
    [item(27, { fiber: 3 }), item(0), item(11, { servings: 0.5 })],
  ])
    assert.ok(doseCarbs(items, 'net') <= doseCarbs(items, 'total'));
});
