import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOSE_MAX,
  FRESH_READING_MIN,
  HYPO,
  dailyInsulin,
  defaultDoseSettings,
  formatUnits,
  increments,
  insulinOnBoard,
  insulinRemaining,
  isDose,
  roundDose,
  suggestDose,
  validDoseSettings,
} from '../src/lib/insulin.ts';
import { fromUnit } from '../src/lib/glucose.ts';

const NOW = new Date(2026, 5, 10, 12, 0, 0).getTime();
const MIN = 60_000;
const dose = (minutesAgo, units, extra = {}) => ({
  id: `d${minutesAgo}-${units}`,
  at: new Date(NOW - minutesAgo * MIN).toISOString(),
  units,
  kind: 'bolus',
  ...extra,
});
// 1 u per 10 g, 1 u per 50 mg/dL, target 110, 0.5 u steps, 15 u cap.
const settings = (extra = {}) => ({
  ...defaultDoseSettings,
  enabled: true,
  icr: 10,
  isf: 50,
  ...extra,
});
const suggest = (input, extra) => suggestDose({ settings: settings(extra), ...input });
const near = (actual, expected, tolerance = 1e-9, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, message ?? `${actual} ≉ ${expected}`);

// ------------------------------------------------------------------------------------------------
// Doses and settings
// ------------------------------------------------------------------------------------------------

test('only well-formed doses are accepted', () => {
  const good = dose(10, 4.5, { reason: 'meal', mealId: 'm1', note: 'lunch' });
  assert.equal(isDose(good), true);
  assert.equal(isDose({ ...good, kind: 'basal', reason: undefined }), true);
  assert.equal(isDose({ ...good, units: DOSE_MAX }), true);
  for (const patch of [
    { units: 0 },
    { units: -1 },
    { units: NaN },
    { units: Infinity },
    { units: DOSE_MAX + 0.05 },
    { units: '4' },
    { kind: 'rapid' },
    { reason: 'snack' },
    { at: 'yesterday-ish' },
    { id: null },
    { note: 1 },
    { mealId: 1 },
  ])
    assert.equal(isDose({ ...good, ...patch }), false, JSON.stringify(patch));
  for (const value of [null, undefined, 4, 'dose']) assert.equal(isDose(value), false);
});

test('the helper is off by default and has no ratios of its own', () => {
  assert.equal(defaultDoseSettings.enabled, false);
  assert.equal(defaultDoseSettings.icr, null);
  assert.equal(defaultDoseSettings.isf, null);
  assert.deepEqual(defaultDoseSettings.icrByMeal, {});
  assert.equal(validDoseSettings(defaultDoseSettings), null);
  assert.equal(HYPO, 70);
  assert.equal(FRESH_READING_MIN, 20);
  assert.deepEqual(increments, [0.05, 0.1, 0.5, 1]);
});

test('settings outside safe bounds are rejected with a reason', () => {
  assert.equal(validDoseSettings(settings()), null);
  for (const patch of [
    { icr: 0 },
    { icr: 0.9 },
    { icr: 151 },
    { icr: NaN },
    { icr: '10' },
    { isf: 4 },
    { isf: 401 },
    { isf: 0 },
    { isf: -50 },
    { isf: Infinity },
    { target: 79 },
    { target: 181 },
    { target: NaN },
    { diaHours: 2.9 },
    { diaHours: 8.1 },
    { diaHours: NaN },
    { increment: 0.25 },
    { increment: 0 },
    { maxBolus: 0.5 },
    { maxBolus: 51 },
    { maxBolus: Infinity },
    { icrByMeal: { Breakfast: 0 } },
    { icrByMeal: { Dinner: 200 } },
    { icrByMeal: { Lunch: NaN } },
    { icrByMeal: { Lunch: null } },
  ])
    assert.equal(typeof validDoseSettings(settings(patch)), 'string', JSON.stringify(patch));
  assert.match(validDoseSettings(settings({ icr: null })), /carb ratio/);
  assert.equal(validDoseSettings(settings({ icr: null, enabled: false })), null);
  for (const edge of [
    { icr: 1 },
    { icr: 150 },
    { isf: 5 },
    { isf: 400 },
    { target: 80 },
    { target: 180 },
    { diaHours: 3 },
    { diaHours: 8 },
    { maxBolus: 1 },
    { maxBolus: 50 },
  ])
    assert.equal(validDoseSettings(settings(edge)), null, JSON.stringify(edge));
});

test('the correction target limits quoted in mmol/L are accepted when typed in mmol/L', () => {
  // The message says 4.4–10 mmol/L; those store as 79.3 and 180.2 mg/dL.
  assert.equal(validDoseSettings(settings({ target: fromUnit(4.4, 'mmol') })), null);
  assert.equal(validDoseSettings(settings({ target: fromUnit(10, 'mmol') })), null);
  assert.ok(validDoseSettings(settings({ target: fromUnit(4.3, 'mmol') })));
  assert.ok(validDoseSettings(settings({ target: fromUnit(10.1, 'mmol') })));
});

// ------------------------------------------------------------------------------------------------
// Insulin action curve
// ------------------------------------------------------------------------------------------------

// The published Loop / oref0 exponential model, written out independently of the app code
// (LoopKit ExponentialInsulinModel.percentEffectRemaining, without Loop's 10 minute delay).
function loopRemaining(t, td, tp = 75) {
  if (t <= 0) return 1;
  if (t >= td) return 0;
  const tau = (tp * (1 - tp / td)) / (1 - (2 * tp) / td);
  const a = (2 * tau) / td;
  const S = 1 / (1 - a + (1 + a) * Math.exp(-td / tau));
  return 1 - S * (1 - a) * ((t ** 2 / (tau * td * (1 - a)) - t / tau - 1) * Math.exp(-t / tau) + 1);
}
// The model's activity curve, whose area is the insulin used so far.
function loopActivity(t, td, tp = 75) {
  const tau = (tp * (1 - tp / td)) / (1 - (2 * tp) / td);
  const a = (2 * tau) / td;
  const S = 1 / (1 - a + (1 + a) * Math.exp(-td / tau));
  return (S / tau ** 2) * t * (1 - t / td) * Math.exp(-t / tau);
}

test('insulin remaining matches the published Loop exponential model', () => {
  for (const dia of [3, 3.5, 4, 5, 6, 7, 8])
    for (let t = 0; t <= dia * 60 + 30; t += 1)
      near(insulinRemaining(t, dia), loopRemaining(t, dia * 60), 1e-12, `DIA ${dia} h at ${t} min`);
});

test('insulin remaining matches values integrated numerically from the activity curve', () => {
  // Simpson's rule over the activity curve, computed outside the app (no closed form involved).
  const reference = {
    3: { 30: 0.904267, 60: 0.687831, 75: 0.561994, 120: 0.210963 },
    4: { 30: 0.917285, 60: 0.737367, 75: 0.634618, 120: 0.341696, 180: 0.080833 },
    5: { 30: 0.92497, 60: 0.764006, 75: 0.67264, 120: 0.41058, 180: 0.158796 },
    6: { 30: 0.929521, 60: 0.779296, 75: 0.694263, 120: 0.449752, 180: 0.208171 },
    8: { 30: 0.934083, 60: 0.794382, 75: 0.715497, 120: 0.488202, 180: 0.258904 },
  };
  for (const [dia, points] of Object.entries(reference))
    for (const [t, expected] of Object.entries(points))
      near(insulinRemaining(Number(t), Number(dia)), expected, 1e-6, `DIA ${dia} h at ${t} min`);
});

test('the fall in insulin remaining is the activity curve, which peaks at 75 minutes', () => {
  for (const dia of [3, 4, 6, 8]) {
    let steepest = 0;
    let steepestAt = 0;
    for (let t = 1; t < dia * 60; t++) {
      const used = insulinRemaining(t - 0.5, dia) - insulinRemaining(t + 0.5, dia);
      near(used, loopActivity(t, dia * 60), 1e-6, `activity at ${t} min, DIA ${dia} h`);
      if (used > steepest) [steepest, steepestAt] = [used, t];
    }
    assert.equal(steepestAt, 75, `peak for DIA ${dia} h`);
  }
});

test('insulin remaining is 1 until injection, 0 from the action time on, and never outside 0–1', () => {
  for (const dia of [3, 4, 5, 6, 8]) {
    for (const t of [0, -0, -0.001, -1, -30, -100000, -Infinity])
      assert.equal(insulinRemaining(t, dia), 1, `t=${t}`);
    for (const t of [dia * 60, dia * 60 + 0.001, dia * 60 + 1, 100000, Infinity])
      assert.equal(insulinRemaining(t, dia), 0, `t=${t}`);
    let previous = 1;
    for (let t = 0; t <= dia * 60; t += 0.25) {
      const value = insulinRemaining(t, dia);
      assert.ok(value >= 0 && value <= 1, `in range at ${t}`);
      assert.ok(value <= previous, `not rising at ${t} min (DIA ${dia} h)`);
      previous = value;
    }
    // No cliff at the end: almost nothing is left in the final minute.
    assert.ok(insulinRemaining(dia * 60 - 1, dia) < 0.001);
    // Half of a dose is still active well after the first hour.
    assert.ok(insulinRemaining(60, dia) > 0.65);
  }
});

test('a longer action time always leaves at least as much insulin on board', () => {
  for (let t = 5; t <= 480; t += 5)
    for (const [shorter, longer] of [
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 8],
    ])
      assert.ok(insulinRemaining(t, longer) >= insulinRemaining(t, shorter), `${t} min`);
});

test('the curve stays sane with a peak that does not fit the action time', () => {
  // Peak is pulled in to just under half the action time, where the model is still defined.
  for (const [dia, peak] of [
    [2, 75],
    [1, 75],
    [3, 120],
    [4, 240],
  ]) {
    let previous = 1;
    for (let t = 0; t <= dia * 60; t += 1) {
      const value = insulinRemaining(t, dia, peak);
      assert.ok(Number.isFinite(value) && value >= 0 && value <= previous, `DIA ${dia}, t ${t}`);
      previous = value;
    }
  }
  // An action time that is not a positive number falls back to the default rather than
  // reporting that nothing is active.
  assert.equal(insulinRemaining(10, 0), insulinRemaining(10, 5));
  assert.equal(insulinRemaining(10, NaN), insulinRemaining(10, 5));
  // A time that cannot be read counts as nothing rather than poisoning the total.
  assert.equal(insulinRemaining(NaN, 4), 0);
});

// ------------------------------------------------------------------------------------------------
// Insulin on board
// ------------------------------------------------------------------------------------------------

test('insulin on board sums what is left of each bolus', () => {
  assert.equal(insulinOnBoard([], 4, NOW), 0);
  assert.equal(insulinOnBoard([dose(0, 6)], 4, NOW), 6);
  const expected = 4 * loopRemaining(60, 240) + 2 * loopRemaining(120, 240);
  assert.equal(
    insulinOnBoard([dose(60, 4), dose(120, 2)], 4, NOW),
    Math.round(expected * 100) / 100,
  );
  assert.equal(insulinOnBoard([dose(60, 4)], 4, NOW), 2.95);
  // The same doses leave more on board with a longer action time.
  assert.equal(insulinOnBoard([dose(60, 4)], 6, NOW), 3.12);
});

test('basal doses never count towards insulin on board', () => {
  assert.equal(insulinOnBoard([dose(30, 18, { kind: 'basal' })], 4, NOW), 0);
  assert.equal(insulinOnBoard([dose(30, 18, { kind: 'basal' }), dose(0, 2)], 4, NOW), 2);
});

test('a bolus older than the action time is gone, one just inside it is nearly gone', () => {
  assert.equal(insulinOnBoard([dose(240, 10)], 4, NOW), 0);
  assert.equal(insulinOnBoard([dose(241, 10)], 4, NOW), 0);
  assert.equal(insulinOnBoard([dose(3000, 10)], 4, NOW), 0);
  assert.ok(insulinOnBoard([dose(200, 10)], 4, NOW) > 0);
  assert.ok(insulinOnBoard([dose(200, 10)], 4, NOW) < 0.5);
  // Still counted under a longer action time.
  assert.ok(insulinOnBoard([dose(241, 10)], 6, NOW) > 0.5);
});

test('a bolus timed just ahead of the clock counts in full, not as zero', () => {
  // The time picker allows up to a minute ahead; leaving the dose out would hide it from the helper.
  assert.equal(insulinOnBoard([dose(-0.5, 5)], 4, NOW), 5);
  assert.equal(insulinOnBoard([dose(-1, 5), dose(60, 4)], 4, NOW), 7.95);
});

test('insulin on board uses the current time by default', () => {
  const fresh = { id: 'x', at: new Date().toISOString(), units: 3, kind: 'bolus' };
  near(insulinOnBoard([fresh], 4), 3, 0.01);
});

// ------------------------------------------------------------------------------------------------
// Rounding
// ------------------------------------------------------------------------------------------------

test('doses round to the nearest step without floating-point residue', () => {
  for (const increment of increments) {
    const decimals = increment === 0.05 ? 2 : increment === 1 ? 0 : 1;
    for (let step = 0; step * increment <= 30; step++) {
      const exact = Number((step * increment).toFixed(2));
      // Arrived at three ways, as real arithmetic would: a literal, a product and a running sum.
      for (const value of [exact, step * increment, exact + 1e-12, exact - 1e-12]) {
        const rounded = roundDose(value, increment);
        assert.equal(rounded, exact, `${value} at ${increment}`);
        assert.equal(String(rounded), String(Number(exact.toFixed(decimals))));
      }
    }
  }
});

test('rounding goes to the nearest step, halves up', () => {
  assert.equal(roundDose(0.15, 0.05), 0.15);
  assert.equal(roundDose(0.1 + 0.2, 0.05), 0.3);
  assert.equal(roundDose(1.024, 0.05), 1);
  assert.equal(roundDose(1.025, 0.05), 1.05);
  assert.equal(roundDose(1.026, 0.05), 1.05);
  assert.equal(roundDose(2.74, 0.5), 2.5);
  assert.equal(roundDose(2.75, 0.5), 3);
  assert.equal(roundDose(2.34, 0.1), 2.3);
  assert.equal(roundDose(2.35, 0.1), 2.4);
  assert.equal(roundDose(2.49, 1), 2);
  assert.equal(roundDose(2.5, 1), 3);
  assert.equal(roundDose(0, 0.5), 0);
  assert.equal(roundDose(0.2, 0.5), 0);
  assert.equal(roundDose((4.6 / 0.1) * 0.1, 0.1), 4.6);
});

test('units print without trailing float noise', () => {
  assert.equal(formatUnits(4), '4');
  assert.equal(formatUnits(4.5), '4.5');
  assert.equal(formatUnits(0.05), '0.05');
  assert.equal(formatUnits(0.1 + 0.2), '0.3');
  assert.equal(formatUnits(2.999999), '3');
});

// ------------------------------------------------------------------------------------------------
// Dose helper
// ------------------------------------------------------------------------------------------------

test('no suggestion until the helper is switched on with a carb ratio and valid settings', () => {
  for (const extra of [
    { enabled: false },
    { icr: null },
    { icr: 0 },
    { isf: 2 },
    { target: 300 },
    { increment: 0.3 },
    { maxBolus: 500 },
    { diaHours: 1 },
  ]) {
    const result = suggest({ carbs: 60, glucose: 150 }, extra);
    assert.equal(result.status, 'setup', JSON.stringify(extra));
    assert.equal('suggested' in result, false);
  }
  // A meal ratio alone does not stand in for the missing main ratio.
  assert.equal(
    suggest({ carbs: 60, mealType: 'Breakfast' }, { icr: null, icrByMeal: { Breakfast: 8 } })
      .status,
    'setup',
  );
});

test('carbs are covered at the carb ratio', () => {
  const result = suggest({ carbs: 60 });
  assert.equal(result.status, 'ok');
  assert.equal(result.icr, 10);
  assert.equal(result.carbUnits, 6);
  assert.equal(result.correctionUnits, 0);
  assert.equal(result.iobUsed, 0);
  assert.equal(result.exact, 6);
  assert.equal(result.suggested, 6);
  assert.equal(result.capped, false);
  assert.equal(result.range, null);
  assert.equal(suggest({ carbs: 45 }, { icr: 15 }).suggested, 3);
  assert.equal(suggest({ carbs: 45 }, { icr: 12, increment: 0.05 }).suggested, 3.75);
});

test('a ratio set for the meal replaces the main ratio for that meal only', () => {
  const extra = { icrByMeal: { Breakfast: 8 } };
  const breakfast = suggest({ carbs: 60, mealType: 'Breakfast' }, extra);
  assert.equal(breakfast.icr, 8);
  assert.equal(breakfast.carbUnits, 7.5);
  assert.equal(breakfast.suggested, 7.5);
  assert.equal(suggest({ carbs: 60, mealType: 'Lunch' }, extra).icr, 10);
  assert.equal(suggest({ carbs: 60 }, extra).icr, 10);
});

test('a reading above target adds (glucose − target) ÷ correction factor', () => {
  const result = suggest({ carbs: 60, glucose: 210 });
  assert.equal(result.correctionUnits, 2);
  assert.equal(result.exact, 8);
  assert.equal(result.suggested, 8);
  assert.equal(suggest({ carbs: 0, glucose: 210 }).suggested, 2);
  assert.equal(suggest({ carbs: 0, glucose: 185 }, { target: 100, isf: 34 }).exact, 2.5);
  assert.deepEqual(result.notes, []);
});

test('above target, insulin on board comes off the correction only', () => {
  const partial = suggest({ carbs: 60, glucose: 210, iob: 1.5 });
  assert.equal(partial.iobUsed, 1.5);
  assert.equal(partial.exact, 6.5);
  // More on board than the correction: the correction is gone but carbs are still covered in full.
  const swamped = suggest({ carbs: 60, glucose: 210, iob: 9 });
  assert.equal(swamped.iobUsed, 2);
  assert.equal(swamped.exact, 6);
  assert.equal(swamped.suggested, 6);
  // Correction alone can never go below zero.
  const alone = suggest({ carbs: 0, glucose: 210, iob: 9 });
  assert.equal(alone.exact, 0);
  assert.equal(alone.suggested, 0);
});

test('at or under target, the negative correction and insulin on board reduce the whole dose', () => {
  // 90 is 20 under target: −0.4 u. 60 g = 6 u. 2 u on board. 6 − 0.4 − 2 = 3.6.
  const under = suggest({ carbs: 60, glucose: 90, iob: 2 }, { increment: 0.1 });
  near(under.correctionUnits, -0.4);
  assert.equal(under.iobUsed, 2);
  near(under.exact, 3.6);
  assert.equal(under.suggested, 3.6);
  assert.ok(under.notes.some((note) => /under your target/.test(note.text)));
  // Exactly at target counts as "at or under".
  const at = suggest({ carbs: 60, glucose: 110, iob: 2 });
  assert.equal(at.correctionUnits, 0);
  assert.equal(at.exact, 4);
  // Without insulin on board only the negative correction applies.
  near(suggest({ carbs: 60, glucose: 90 }).exact, 5.6);
});

test('the dose is never negative, however much insulin is on board', () => {
  for (const glucose of [70, 80, 110, 111, 150, 300, null])
    for (const iob of [0, 1, 5, 50, 1000, Infinity])
      for (const carbs of [0, 1, 10, 60]) {
        const result = suggest({ carbs, glucose, iob });
        assert.equal(result.status, 'ok');
        assert.ok(result.exact >= 0, `exact ${result.exact}`);
        assert.ok(result.suggested >= 0, `suggested ${result.suggested}`);
        assert.ok(result.iobUsed >= 0);
        assert.ok(Number.isFinite(result.suggested));
      }
  assert.equal(suggest({ carbs: 5, glucose: 75, iob: 3 }).suggested, 0);
});

test('negative or missing insulin on board never increases the dose', () => {
  const plain = suggest({ carbs: 60, glucose: 210 }).exact;
  assert.equal(suggest({ carbs: 60, glucose: 210, iob: -5 }).exact, plain);
  assert.equal(suggest({ carbs: 60, glucose: 210, iob: -Infinity }).exact, plain);
  assert.equal(
    suggest({ carbs: 60, glucose: 90, iob: -5 }).exact,
    suggest({ carbs: 60, glucose: 90 }).exact,
  );
});

test('more insulin on board, lower glucose or fewer carbs never raise the dose', () => {
  const carbsList = [0, 15, 60, 120];
  const glucoseList = [70, 90, 109, 110, 150, 250, 400];
  const iobList = [0, 0.5, 2, 6, 20];
  for (const carbs of carbsList)
    for (let g = 0; g < glucoseList.length; g++)
      for (let i = 0; i < iobList.length; i++) {
        const exact = suggest({ carbs, glucose: glucoseList[g], iob: iobList[i] }).exact;
        if (i > 0)
          assert.ok(
            exact <= suggest({ carbs, glucose: glucoseList[g], iob: iobList[i - 1] }).exact + 1e-9,
            `more IOB raised the dose at ${glucoseList[g]} mg/dL, ${carbs} g`,
          );
        if (g > 0)
          assert.ok(
            suggest({ carbs, glucose: glucoseList[g - 1], iob: iobList[i] }).exact <= exact + 1e-9,
            `lower glucose raised the dose below ${glucoseList[g]} mg/dL, ${carbs} g`,
          );
        assert.ok(
          exact <=
            suggest({ carbs: carbs + 10, glucose: glucoseList[g], iob: iobList[i] }).exact + 1e-9,
        );
      }
});

test('insulin is refused on a low reading', () => {
  for (const glucose of [69.9, 69, 54, 40, 20, 5.5, 0, -10, -Infinity]) {
    const result = suggest({ carbs: 60, glucose, iob: 0 });
    assert.equal(result.status, 'low', `${glucose} mg/dL`);
    assert.equal('suggested' in result, false);
    assert.equal(result.notes[0].tone, 'danger');
    assert.match(result.notes[0].text, /Treat the low first/);
  }
  assert.equal(suggest({ carbs: 60, glucose: 70 }).status, 'ok');
  // 3.9 mmol/L is the threshold itself, not a low; 3.8 is.
  assert.equal(suggest({ carbs: 60, glucose: fromUnit(3.9, 'mmol') }).status, 'ok');
  assert.equal(suggest({ carbs: 60, glucose: fromUnit(3.8, 'mmol') }).status, 'low');
  // The refusal does not depend on a correction factor being set.
  assert.equal(suggest({ carbs: 60, glucose: 60 }, { isf: null }).status, 'low');
});

test('without a reading the dose covers carbs only and says so', () => {
  const result = suggest({ carbs: 60, glucose: null, iob: 3 });
  assert.equal(result.exact, 6);
  assert.equal(result.iobUsed, 0);
  assert.match(result.notes[0].text, /No fresh glucose reading/);
  assert.match(result.notes[0].text, /3 u is still active/);
  assert.doesNotMatch(suggest({ carbs: 60 }).notes[0].text, /still active/);
});

test('with a reading but no correction factor there is no correction, and a prompt to add one', () => {
  const result = suggest({ carbs: 60, glucose: 250, iob: 2 }, { isf: null });
  assert.equal(result.status, 'ok');
  assert.equal(result.correctionUnits, 0);
  assert.equal(result.iobUsed, 0);
  assert.equal(result.exact, 6);
  assert.match(result.notes[0].text, /correction factor/);
});

test('zero carbs gives a correction-only dose, or nothing', () => {
  assert.equal(suggest({ carbs: 0 }).suggested, 0);
  assert.equal(suggest({ carbs: 0, glucose: 110 }).suggested, 0);
  assert.equal(suggest({ carbs: 0, glucose: 90 }).suggested, 0);
  assert.equal(suggest({ carbs: 0, glucose: 260 }).suggested, 3);
  assert.equal(suggest({ carbs: 0, glucose: 260, iob: 1 }).suggested, 2);
  assert.equal(suggest({ carbs: -20, glucose: 260 }).suggested, 3, 'negative carbs count as none');
});

test('the suggestion is rounded to the dose step', () => {
  // 47 g ÷ 10 = 4.7 u exactly.
  assert.equal(suggest({ carbs: 47 }, { increment: 0.05 }).suggested, 4.7);
  assert.equal(suggest({ carbs: 47 }, { increment: 0.1 }).suggested, 4.7);
  assert.equal(suggest({ carbs: 47 }, { increment: 0.5 }).suggested, 4.5);
  assert.equal(suggest({ carbs: 47 }, { increment: 1 }).suggested, 5);
  // 33 g ÷ 12 = 2.75 u.
  assert.equal(suggest({ carbs: 33 }, { icr: 12, increment: 0.05 }).suggested, 2.75);
  assert.equal(suggest({ carbs: 33 }, { icr: 12, increment: 0.1 }).suggested, 2.8);
  assert.equal(suggest({ carbs: 33 }, { icr: 12, increment: 0.5 }).suggested, 3);
  assert.equal(suggest({ carbs: 33 }, { icr: 12, increment: 1 }).suggested, 3);
});

test('every suggestion is a whole number of steps and within half a step of the exact dose', () => {
  for (const increment of increments)
    for (const icr of [4, 7, 10, 13.5])
      for (let carbs = 0; carbs <= 120; carbs += 3.7)
        for (const glucose of [null, 95, 163, 287]) {
          const result = suggest(
            { carbs, glucose, iob: 0.35 },
            { icr, isf: 37, increment, maxBolus: 50 },
          );
          const steps = result.suggested / increment;
          near(
            steps,
            Math.round(steps),
            1e-6,
            `${result.suggested} is not a multiple of ${increment}`,
          );
          assert.ok(Math.abs(result.suggested - result.exact) <= increment / 2 + 1e-9);
          assert.equal(result.suggested, Number(result.suggested.toFixed(2)));
        }
});

test('a dose over the largest single dose is capped and flagged', () => {
  const result = suggest({ carbs: 200 });
  assert.equal(result.exact, 20);
  assert.equal(result.suggested, 15);
  assert.equal(result.capped, true);
  assert.ok(
    result.notes.some(
      (note) => note.tone === 'warn' && /capped/.test(note.text) && /15 u/.test(note.text),
    ),
  );
  // Exactly at the cap is not capped.
  const edge = suggest({ carbs: 150 });
  assert.equal(edge.suggested, 15);
  assert.equal(edge.capped, false);
  assert.equal(suggest({ carbs: 151 }).capped, true);
});

test('rounding never lifts a dose over the cap', () => {
  // A 7.5 u cap with 1 u steps: 9 u is capped to 7, not rounded up to 8.
  const over = suggest({ carbs: 90 }, { maxBolus: 7.5, increment: 1 });
  assert.equal(over.capped, true);
  assert.equal(over.suggested, 7);
  assert.equal(suggest({ carbs: 75 }, { maxBolus: 7.5, increment: 1 }).suggested, 7);
  assert.equal(suggest({ carbs: 74 }, { maxBolus: 7.5, increment: 1 }).suggested, 7);
  for (const increment of increments)
    for (const maxBolus of [1, 1.03, 2.25, 7.5, 9.99, 12.3, 15, 49.97, 50])
      for (const carbs of [0, 9, 10, 22.4, 74, 75, 76, 99.9, 123, 500, 5000]) {
        const result = suggest(
          { carbs, glucose: 240, carbsRange: { min: carbs * 0.8, max: carbs * 1.3 } },
          { maxBolus, increment },
        );
        assert.ok(
          result.suggested <= maxBolus,
          `${result.suggested} > cap ${maxBolus} (step ${increment})`,
        );
        if (result.range) assert.ok(result.range.max <= maxBolus);
        assert.equal(result.capped, result.exact > maxBolus);
      }
});

test('a carb range gives a dose range around the suggestion', () => {
  const result = suggest({ carbs: 60, carbsRange: { min: 45, max: 80 }, glucose: 160 });
  assert.equal(result.suggested, 7);
  assert.deepEqual(result.range, { min: 5.5, max: 9 });
  assert.ok(result.notes.some((note) => note.tone === 'warn' && /5\.5 to 9 u/.test(note.text)));
  // A tight estimate still reports its range, without the warning.
  const tight = suggest({ carbs: 60, carbsRange: { min: 57, max: 64 } });
  assert.deepEqual(tight.range, { min: 5.5, max: 6.5 });
  assert.equal(
    tight.notes.some((note) => /rough/.test(note.text)),
    false,
  );
  // The range respects the cap too.
  assert.deepEqual(suggest({ carbs: 140, carbsRange: { min: 100, max: 300 } }).range, {
    min: 10,
    max: 15,
  });
});

test('a carb range that rounds to one dose, or is unusable, gives no dose range', () => {
  assert.equal(suggest({ carbs: 60, carbsRange: { min: 59, max: 61 } }).range, null);
  assert.equal(suggest({ carbs: 60, carbsRange: { min: 60, max: 60 } }).range, null);
  assert.equal(suggest({ carbs: 60, carbsRange: { min: 80, max: 40 } }).range, null);
  assert.equal(suggest({ carbs: 60, carbsRange: null }).range, null);
  for (const carbsRange of [
    { min: NaN, max: 80 },
    { min: 40, max: NaN },
    { min: 40, max: Infinity },
    { min: -Infinity, max: 80 },
  ]) {
    const result = suggest({ carbs: 60, carbsRange });
    assert.equal(result.range, null, JSON.stringify(carbsRange));
    assert.equal(result.suggested, 6);
  }
});

test('carbs that are not a number give no dose at all', () => {
  for (const carbs of [NaN, Infinity, -Infinity, undefined]) {
    const result = suggest({ carbs, glucose: 150 });
    assert.equal(result.status, 'setup', String(carbs));
    assert.equal('suggested' in result, false);
    assert.match(result.notes[0].text, /carbs/i);
  }
  // A low still comes first.
  assert.equal(suggest({ carbs: NaN, glucose: 60 }).status, 'low');
});

test('a glucose value that is not a usable reading is never corrected from', () => {
  for (const glucose of [NaN, Infinity, 601, 5000, 1e9]) {
    const result = suggest({ carbs: 60, glucose, iob: 1 });
    assert.equal(result.status, 'ok');
    assert.equal(result.correctionUnits, 0, String(glucose));
    assert.equal(result.exact, 6);
    assert.equal(result.suggested, 6);
    assert.match(result.notes[0].text, /No fresh glucose reading/);
  }
  // The highest value a meter shows still corrects, and the cap applies.
  const top = suggest({ carbs: 0, glucose: 600 }, { isf: 20 });
  assert.equal(top.exact, 24.5);
  assert.equal(top.suggested, 15);
  assert.equal(top.capped, true);
});

test('unknown insulin on board is called out instead of producing NaN', () => {
  const result = suggest({ carbs: 60, glucose: 210, iob: NaN });
  assert.equal(result.status, 'ok');
  assert.equal(result.iobUsed, 0);
  assert.equal(result.suggested, 8);
  assert.ok(
    result.notes.some((note) => note.tone === 'warn' && /Insulin on board/.test(note.text)),
  );
});

test('huge inputs end at the cap, never beyond it', () => {
  for (const input of [
    { carbs: 1e6 },
    { carbs: 1e300 },
    { carbs: Number.MAX_VALUE },
    { carbs: 60, glucose: 600 },
    { carbs: 2000, glucose: 600, iob: 0 },
  ]) {
    const result = suggest(input, { isf: 5, icr: 1 });
    assert.equal(result.status, 'ok');
    assert.equal(result.suggested, 15);
    assert.equal(result.capped, true);
  }
});

test('no input combination produces NaN, a negative dose or a dose over the cap', () => {
  const odd = [NaN, Infinity, -Infinity, -1, 0, 0.001, 69.99, 70, 110, 600, 601, 1e12];
  for (const carbs of odd)
    for (const glucose of [null, ...odd])
      for (const iob of [undefined, ...odd]) {
        const result = suggest({
          carbs,
          glucose,
          iob,
          carbsRange: { min: carbs, max: glucose ?? 0 },
        });
        if (result.status !== 'ok') continue;
        for (const key of ['carbUnits', 'correctionUnits', 'iobUsed', 'exact', 'suggested'])
          assert.ok(!Number.isNaN(result[key]), `${key} is NaN for ${carbs}/${glucose}/${iob}`);
        assert.ok(result.suggested >= 0 && result.suggested <= 15, `${result.suggested}`);
        if (result.range) assert.ok(result.range.min >= 0 && result.range.max <= 15);
      }
});

test('the helper’s own notes never tell anyone to change a setting or a ratio', () => {
  const texts = [];
  for (const carbs of [0, 60, 500, NaN])
    for (const glucose of [null, 50, 90, 110, 300])
      for (const iob of [0, 3, NaN])
        for (const extra of [{}, { isf: null }, { enabled: false }])
          for (const note of suggest(
            { carbs, glucose, iob, carbsRange: { min: carbs / 2, max: carbs * 2 } },
            extra,
          ).notes)
            texts.push(note.text);
  assert.ok(texts.length > 50);
  for (const text of new Set(texts))
    assert.doesNotMatch(
      text,
      /(change|adjust|increase|decrease|raise|lower|tweak)\b.*\b(ratio|basal|factor|target)/i,
      text,
    );
});

// ------------------------------------------------------------------------------------------------
// Daily totals
// ------------------------------------------------------------------------------------------------

test('daily insulin averages over the days that have insulin logged', () => {
  assert.equal(dailyInsulin([]), null);
  const on = (day, hour, units, kind = 'bolus') => ({
    id: `${day}-${hour}`,
    at: new Date(2026, 5, day, hour, 0).toISOString(),
    units,
    kind,
  });
  const result = dailyInsulin([
    on(1, 8, 5),
    on(1, 13, 6.5),
    on(1, 22, 18, 'basal'),
    on(2, 8, 4),
    on(2, 22, 18, 'basal'),
    // Day 3 has nothing; day 4 has a bolus just after local midnight.
    on(4, 0, 2.5),
  ]);
  assert.deepEqual(result, { days: 3, bolus: 6, basal: 12, total: 18 });
  assert.deepEqual(dailyInsulin([on(1, 23, 1.25), on(2, 0, 1.25)]), {
    days: 2,
    bolus: 1.3,
    basal: 0,
    total: 1.3,
  });
});
