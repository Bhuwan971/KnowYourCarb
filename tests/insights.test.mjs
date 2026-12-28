import test from 'node:test';
import assert from 'node:assert/strict';
import {
  byDayPart,
  dayParts,
  describeImpact,
  lastTime,
  mealImpact,
  mealPace,
  nudges,
  patterns,
  similarMeal,
  timeline,
} from '../src/lib/insights.ts';
import { defaultSettings } from '../src/lib/model.ts';
import { defaultTargets, fromUnit } from '../src/lib/glucose.ts';
import { demoData } from '../src/lib/demo.ts';

// Local wall-clock times, so the suite passes in any timezone. Wednesday 10 June 2026, 14:00.
const at = (hour, minute = 0, day = 10) => new Date(2026, 5, day, hour, minute, 0).getTime();
const NOW = at(14);
const MIN = 60_000;
const iso = (t) => new Date(t).toISOString();

let serial = 0;
const reading = (t, mgdl, extra = {}) => ({
  id: `r${serial++}`,
  at: iso(t),
  mgdl,
  source: 'manual',
  ...extra,
});
const ago = (minutes, mgdl, extra) => reading(NOW - minutes * MIN, mgdl, extra);
const dose = (t, units, extra = {}) => ({
  id: `d${serial++}`,
  at: iso(t),
  units,
  kind: 'bolus',
  ...extra,
});
const item = (name, carbs, extra = {}) => ({
  id: `i${serial++}`,
  name,
  portion: '1 serving',
  carbs,
  servings: 1,
  ...extra,
});
const meal = (t, extra = {}) => ({
  id: `m${serial++}`,
  title: 'Rice bowl',
  createdAt: iso(t),
  mealType: 'Lunch',
  items: [item('White rice', 45), item('Chicken', 0)],
  note: '',
  source: 'manual',
  reviewed: true,
  ...extra,
});
const settings = (diabetes = {}) => ({
  ...defaultSettings,
  diabetes: { ...defaultSettings.diabetes, mode: 'type1', ...diabetes },
});
const run = (input, diabetes) =>
  nudges({ now: NOW, meals: [], readings: [], settings: settings(diabetes), ...input });
const ids = (list) => list.map((entry) => entry.id.replace(/-.*/, ''));

// Emergency first aid is fine; telling someone to alter their therapy is not.
const therapyAdvice = [
  /\b(change|adjust|increase|decrease|raise|lower|reduce|tweak|cut|up|drop)\b[^.]*\b(ratio|basal|dose|doses|insulin|correction factor|bolus)\b/i,
  /\b(take|give|inject)\b[^.]*\b(units?|insulin|bolus)\b/i,
  /\byou (should|need to|must)\b/i,
  /\b(more|less|extra) insulin\b/i,
];
const assertObservational = (text) => {
  for (const pattern of therapyAdvice) assert.doesNotMatch(text, pattern, text);
};

// ------------------------------------------------------------------------------------------------
// Timeline
// ------------------------------------------------------------------------------------------------

test('the timeline merges meals, readings and doses newest first and leaves samples out', () => {
  const lunch = meal(at(12, 30));
  const sample = meal(at(12, 45), { source: 'sample' });
  const events = timeline(
    [lunch, sample],
    [reading(at(12, 20), 104), reading(at(13, 50), 162)],
    [dose(at(12, 28), 4.5)],
  );
  assert.deepEqual(
    events.map((e) => e.kind),
    ['glucose', 'meal', 'insulin', 'glucose'],
  );
  assert.deepEqual(
    events.map((e) => e.at),
    [at(13, 50), at(12, 30), at(12, 28), at(12, 20)],
  );
  assert.equal(events[1].meal.id, lunch.id);
});

test('a day filter keeps only that local day, right up to midnight', () => {
  const readings = [
    reading(at(0, 0), 100),
    reading(at(23, 59), 110),
    reading(at(23, 59, 9), 120),
    reading(at(0, 0, 11), 130),
  ];
  const events = timeline(
    [meal(at(8)), meal(at(8, 0, 9))],
    readings,
    [dose(at(0, 0, 11), 2)],
    new Date(at(15)),
  );
  assert.equal(events.length, 3);
  assert.deepEqual(
    events.map((e) => e.at),
    [at(23, 59), at(8), at(0, 0)],
  );
});

// ------------------------------------------------------------------------------------------------
// What a meal did
// ------------------------------------------------------------------------------------------------

const T = at(12, 30);
const off = (minutes, mgdl) => reading(T + minutes * MIN, mgdl);

test('the "before" reading is the latest from 60 minutes before to 10 minutes after', () => {
  const lunch = meal(T);
  assert.equal(mealImpact(lunch, [off(-61, 100)], []).before, null);
  assert.equal(mealImpact(lunch, [off(-60, 100)], []).before.mgdl, 100);
  assert.equal(mealImpact(lunch, [off(10, 100)], []).before.mgdl, 100);
  assert.equal(mealImpact(lunch, [off(11, 100)], []).before, null);
  assert.equal(mealImpact(lunch, [off(-50, 90), off(-5, 104), off(-30, 95)], []).before.mgdl, 104);
  assert.equal(mealImpact(lunch, [off(-5, 104), off(8, 110)], []).before.mgdl, 110);
});

test('the "after" reading is the one nearest two hours, within 75 to 210 minutes', () => {
  const lunch = meal(T);
  assert.equal(mealImpact(lunch, [off(74, 150)], []).after, null);
  assert.equal(mealImpact(lunch, [off(75, 150)], []).after.mgdl, 150);
  assert.equal(mealImpact(lunch, [off(210, 150)], []).after.mgdl, 150);
  assert.equal(mealImpact(lunch, [off(211, 150)], []).after, null);
  assert.equal(mealImpact(lunch, [off(80, 190), off(130, 160), off(200, 120)], []).after.mgdl, 160);
  assert.equal(
    mealImpact(lunch, [off(200, 120), off(105, 170), off(140, 150)], []).after.mgdl,
    170,
  );
});

test('the peak is the highest reading from just after eating to four hours on', () => {
  const lunch = meal(T);
  assert.equal(mealImpact(lunch, [off(15, 300)], []).peak, null);
  assert.equal(mealImpact(lunch, [off(16, 300)], []).peak.mgdl, 300);
  assert.equal(mealImpact(lunch, [off(240, 300)], []).peak.mgdl, 300);
  assert.equal(mealImpact(lunch, [off(241, 300)], []).peak, null);
  assert.equal(
    mealImpact(lunch, [off(60, 180), off(95, 212), off(180, 140), off(-5, 250)], []).peak.mgdl,
    212,
  );
});

test('rise is after minus before, and missing without both', () => {
  const lunch = meal(T);
  const both = mealImpact(lunch, [off(-6, 104), off(118, 162)], []);
  assert.equal(both.rise, 58);
  assert.equal(both.carbs, 45);
  assert.equal(both.meal, lunch);
  assert.equal(mealImpact(lunch, [off(-6, 160), off(118, 110)], []).rise, -50);
  assert.equal(mealImpact(lunch, [off(-6, 104)], []).rise, null);
  assert.equal(mealImpact(lunch, [off(118, 162)], []).rise, null);
  assert.equal(mealImpact(lunch, [], []).rise, null);
});

test('boluses count when linked to the meal or taken from 30 minutes before to 45 after', () => {
  const lunch = meal(T);
  const units = (doses) => mealImpact(lunch, [], doses).units;
  assert.equal(units([]), null);
  assert.equal(units([dose(T - 31 * MIN, 4)]), null);
  assert.equal(units([dose(T - 30 * MIN, 4)]), 4);
  assert.equal(units([dose(T + 45 * MIN, 4)]), 4);
  assert.equal(units([dose(T + 46 * MIN, 4)]), null);
  assert.equal(units([dose(T - 2 * MIN, 4.5), dose(T + 40 * MIN, 1.05)]), 5.55);
  // Linked by id, however far away in time.
  assert.equal(units([dose(T - 90 * MIN, 3, { mealId: lunch.id })]), 3);
  // Linked to a different meal: not this meal's insulin even when close.
  assert.equal(units([dose(T - 2 * MIN, 3, { mealId: 'another-meal' })]), null);
  // Background insulin is never meal insulin.
  assert.equal(units([dose(T - 2 * MIN, 18, { kind: 'basal' })]), null);
  assert.equal(units([dose(T - 2 * MIN, 18, { kind: 'basal', mealId: lunch.id })]), null);
});

test('an impact is described in the chosen unit', () => {
  const lunch = meal(T);
  const impact = mealImpact(lunch, [off(-6, 104), off(118, 162)], [dose(T, 4.5)]);
  assert.equal(describeImpact(impact, 'mgdl'), '104 → 162 mg/dL (+58) with 4.5 u');
  assert.equal(describeImpact(impact, 'mmol'), '5.8 → 9.0 mmol/L (+3.2) with 4.5 u');
  assert.equal(
    describeImpact(mealImpact(lunch, [off(-6, 104), off(118, 162)], []), 'mgdl'),
    '104 → 162 mg/dL (+58)',
  );
  assert.equal(describeImpact(mealImpact(lunch, [off(-6, 104)], []), 'mgdl'), null);
});

test('meals are "the same again" by name or by mostly the same foods', () => {
  const a = meal(T, {
    title: 'Dal bhat',
    items: [item('White rice, cooked', 56), item('Lentil curry', 30)],
  });
  assert.equal(similarMeal(a, a), false);
  assert.equal(
    similarMeal(a, meal(T, { title: ' dal BHAT ', items: [item('Something else', 5)] })),
    true,
  );
  assert.equal(
    similarMeal(
      a,
      meal(T, {
        title: 'Lunch',
        items: [item('Lentil curry', 28), item('white rice (cooked)', 50)],
      }),
    ),
    true,
  );
  assert.equal(
    similarMeal(a, meal(T, { title: 'Lunch', items: [item('White bread', 30)] })),
    false,
  );
  assert.equal(
    similarMeal(meal(T, { title: '', items: [] }), meal(T, { title: '', items: [] })),
    false,
  );
});

test('"last time" is the most recent earlier similar meal with readings on both sides', () => {
  const around = (t, before, after) => [
    reading(t - 5 * MIN, before),
    reading(t + 120 * MIN, after),
  ];
  const today = meal(at(12, 30, 10));
  const yesterday = meal(at(12, 30, 9));
  const noReadings = meal(at(12, 30, 8));
  const older = meal(at(12, 30, 7));
  const oldest = meal(at(12, 30, 5));
  const sample = meal(at(12, 30, 9), { source: 'sample' });
  const different = meal(at(19, 0, 9), { title: 'Pizza', items: [item('Pepperoni pizza', 99)] });
  const later = meal(at(12, 30, 11));
  const readings = [
    ...around(at(12, 30, 5), 100, 150),
    ...around(at(12, 30, 7), 100, 170),
    ...around(at(12, 30, 9), 100, 190),
    ...around(at(19, 0, 9), 100, 240),
    ...around(at(12, 30, 11), 100, 260),
  ];
  const newestFirst = [later, today, sample, different, yesterday, noReadings, older, oldest];
  assert.equal(lastTime(today, newestFirst, readings, []).meal.id, yesterday.id);
  assert.equal(lastTime(today, newestFirst, readings, []).rise, 90);
  // The answer does not depend on the order the journal is held in.
  assert.equal(lastTime(today, [...newestFirst].reverse(), readings, []).meal.id, yesterday.id);
  assert.equal(
    lastTime(today, [oldest, later, older, yesterday, today], readings, []).meal.id,
    yesterday.id,
  );
  // Skips the similar meal that has no readings and falls back to the one before it.
  assert.equal(lastTime(yesterday, newestFirst, readings, []).meal.id, older.id);
  assert.equal(lastTime(oldest, newestFirst, readings, []), null);
  assert.equal(lastTime(today, [today, sample, different], readings, []), null);
});

test('heavy fat and protein is flagged as slow, mostly sugar as fast, with no dosing advice', () => {
  const full = (carbs, fat, protein, fiber, sugar, calories) =>
    meal(T, { items: [item('Food', carbs, { fat, protein, fiber, sugar, calories })] });
  const pizza = mealPace(full(99, 36, 36, 6, 11, 870));
  assert.equal(pizza.kind, 'slow');
  assert.match(pizza.body, /36 g of fat/);
  assert.equal(mealPace(full(60, 20, 45, 5, 5, 800)).kind, 'slow');
  const juice = mealPace(full(26, 0, 0.5, 0.5, 22, 110));
  assert.equal(juice.kind, 'fast');
  assert.equal(mealPace(full(45, 5, 10, 4, 6, 300)), null);
  assert.equal(mealPace(full(10, 40, 40, 0, 0, 600)), null, 'too few carbs to matter');
  // Unknown nutrients never produce a guess.
  assert.equal(mealPace(meal(T, { items: [item('Mystery', 60)] })), null);
  assert.equal(mealPace(meal(T, { items: [item('Mystery', NaN)] })), null);
  for (const pace of [pizza, juice]) assertObservational(`${pace.title}. ${pace.body}`);
});

// ------------------------------------------------------------------------------------------------
// What needs attention now
// ------------------------------------------------------------------------------------------------

test('nothing is shown when glucose tracking is off', () => {
  assert.deepEqual(run({ readings: [ago(5, 45)] }, { mode: 'none' }), []);
});

test('a fresh low gives first-aid guidance, in the person’s unit', () => {
  const [nudge, ...rest] = run({ readings: [ago(5, 62), ago(60, 110)] });
  assert.equal(rest.length, 0);
  assert.equal(nudge.tone, 'danger');
  assert.equal(nudge.title, 'Low · 62 mg/dL');
  assert.match(nudge.body, /15 g of fast-acting carbs/);
  assert.match(nudge.body, /recheck in 15 minutes/);
  assert.deepEqual(nudge.action, { label: 'Log a recheck', target: 'glucose' });
  assert.equal(run({ readings: [ago(5, 62)] }, { unit: 'mmol' })[0].title, 'Low · 3.4 mmol/L');
});

test('a very low reading adds when to get help', () => {
  const [nudge] = run({ readings: [ago(2, 48)] });
  assert.equal(nudge.tone, 'danger');
  assert.equal(nudge.title, 'Very low · 48 mg/dL');
  assert.match(nudge.body, /15–20 g of fast-acting carbs/);
  assert.match(nudge.body, /recheck in 15 minutes/);
  assert.match(nudge.body, /glucagon and emergency services/);
  // 54 itself is low, not very low.
  assert.equal(run({ readings: [ago(2, 54)] })[0].title, 'Low · 54 mg/dL');
  assert.equal(run({ readings: [ago(2, 53)] })[0].title, 'Very low · 53 mg/dL');
});

test('the low threshold is 70 mg/dL exactly', () => {
  assert.deepEqual(ids(run({ readings: [ago(5, 69)] })), ['low']);
  assert.deepEqual(ids(run({ readings: [ago(5, 70)] })), []);
  assert.deepEqual(ids(run({ readings: [ago(5, fromUnit(3.9, 'mmol'))] }, { unit: 'mmol' })), []);
  assert.deepEqual(ids(run({ readings: [ago(5, fromUnit(3.8, 'mmol'))] }, { unit: 'mmol' })), [
    'low',
  ]);
});

test('fifteen minutes after a low it is time to recheck, until four hours have passed', () => {
  assert.deepEqual(ids(run({ readings: [ago(14, 62)] })), ['low']);
  const [nudge] = run({ readings: [ago(15, 62)] });
  assert.equal(nudge.id.startsWith('recheck-'), true);
  assert.equal(nudge.tone, 'danger');
  assert.equal(nudge.title, 'Time to recheck');
  assert.match(nudge.body, /15 minutes since your low of 62 mg\/dL, with no reading since/);
  assert.match(nudge.body, /still under 70 mg\/dL, treat again with 15 g/);
  // An unchecked low is not a resolved one: it stays up well past the first recheck window.
  assert.deepEqual(ids(run({ readings: [ago(91, 62)] })), ['recheck']);
  assert.match(run({ readings: [ago(150, 62)] })[0].body, /about 3 hours since your low/);
  assert.deepEqual(ids(run({ readings: [ago(240, 62)] })), ['recheck']);
  assert.equal(ids(run({ readings: [ago(241, 62)] })).includes('recheck'), false);
  assert.match(
    run({ readings: [ago(40, 50)] }, { unit: 'mmol' })[0].body,
    /low of 2\.8 mmol\/L.*under 3\.9 mmol\/L/,
  );
});

test('a recheck that came back in range clears the low', () => {
  assert.deepEqual(ids(run({ readings: [ago(20, 62), ago(3, 96)] })), []);
  // Still low on the recheck: back to treating, for the newer reading.
  const [again] = run({ readings: [ago(20, 62), ago(3, 66)] });
  assert.equal(again.title, 'Low · 66 mg/dL');
});

test('readings dated ahead of the clock are ignored', () => {
  // A future low must not raise an alarm, and a future normal must not hide a real low.
  assert.deepEqual(ids(run({ readings: [ago(-30, 50), ago(200, 110)] })), []);
  assert.deepEqual(ids(run({ readings: [ago(-30, 110), ago(5, 60)] })), ['low']);
  // Only future readings: there is no "last check" to talk about.
  assert.deepEqual(run({ readings: [ago(-30, 110)] }), []);
  assert.deepEqual(
    nudges({ now: at(22), meals: [], readings: [reading(at(23), 110)], settings: settings() }),
    [],
  );
});

test('two very high readings hours apart, with nothing lower between, bring up ketones', () => {
  const [nudge] = run({ readings: [ago(10, 290), ago(150, 275)] });
  assert.equal(nudge.id.startsWith('high-'), true);
  assert.equal(nudge.tone, 'warn');
  assert.match(nudge.body, /over 250 mg\/dL/);
  assert.match(nudge.body, /checking ketones/);
  assert.match(nudge.body, /sick-day plan/);
  assert.match(nudge.body, /get medical help/);
  assert.match(
    run({ readings: [ago(10, 290), ago(150, 275)] }, { unit: 'mmol' })[0].body,
    /over 13\.9 mmol\/L/,
  );
  // All still high in between.
  assert.deepEqual(ids(run({ readings: [ago(10, 290), ago(70, 300), ago(150, 275)] })), ['high']);
});

test('the persistent-high note needs the right timing and readings truly over 250', () => {
  const high = (readings) => ids(run({ readings })).includes('high');
  assert.equal(high([ago(10, 290)]), false, 'one reading');
  assert.equal(high([ago(10, 290), ago(129, 275)]), false, 'under two hours apart');
  assert.equal(high([ago(10, 290), ago(130, 275)]), true, 'two hours apart');
  assert.equal(high([ago(10, 290), ago(490, 275)]), true, 'eight hours apart');
  assert.equal(high([ago(10, 290), ago(491, 275)]), false, 'more than eight hours apart');
  assert.equal(high([ago(180, 290), ago(330, 275)]), true, 'last reading three hours old');
  assert.equal(high([ago(181, 290), ago(330, 275)]), false, 'last reading too old');
  assert.equal(high([ago(10, 250), ago(150, 275)]), false, '250 is not over 250');
  assert.equal(high([ago(10, 251), ago(150, 250)]), false);
  assert.equal(high([ago(10, 251), ago(150, 251)]), true);
  assert.equal(high([ago(10, 290), ago(150, 240)]), false, 'earlier reading was not very high');
  // The most recent reading at least two hours back decides, not an older one.
  assert.equal(high([ago(10, 290), ago(150, 200), ago(300, 310)]), false);
  // A dip into range and a new spike is not a persistent high.
  assert.equal(high([ago(10, 290), ago(60, 120), ago(150, 300)]), false);
  // 13.9 mmol/L is the threshold itself, stored as 250.4 mg/dL.
  const edge = fromUnit(13.9, 'mmol');
  assert.equal(
    ids(run({ readings: [ago(10, edge), ago(150, edge)] }, { unit: 'mmol' })).includes('high'),
    false,
  );
});

test('about two hours after a carb meal with no check since, a reading is suggested', () => {
  const lunch = meal(NOW - 120 * MIN, { title: 'Dal bhat' });
  const [nudge] = run({ meals: [lunch], readings: [reading(NOW - 126 * MIN, 104)] });
  assert.equal(nudge.id, `after-${lunch.id}`);
  assert.equal(nudge.tone, 'info');
  assert.equal(nudge.title, 'Two hours since Dal bhat');
  assert.deepEqual(nudge.action, { label: 'Log glucose', target: 'glucose' });
  const shown = (minutesSince, extra = {}, readings = []) =>
    ids(run({ meals: [meal(NOW - minutesSince * MIN, extra)], readings })).includes('after');
  assert.equal(shown(99), false);
  assert.equal(shown(100), true);
  assert.equal(shown(210), true);
  assert.equal(shown(211), false);
  assert.equal(shown(-30), false, 'a meal dated ahead of the clock');
  assert.equal(shown(120, { source: 'sample' }), false);
  assert.equal(shown(120, { items: [item('Salad', 14)] }), false, 'under 15 g of carbs');
  assert.equal(shown(120, { items: [item('Toast', 15)] }), true);
  assert.equal(shown(120, { items: [item('Blank', NaN)] }), false, 'carbs not filled in');
  // A check more than an hour after the meal already answers it; an earlier one does not.
  assert.equal(shown(120, {}, [ago(50, 150)]), false);
  assert.equal(shown(120, {}, [ago(70, 150)]), true);
  assert.equal(shown(120, {}, [ago(-10, 150)]), true, 'a future reading does not count');
  assert.equal(
    run({ meals: [meal(NOW - 120 * MIN, { title: '', mealType: 'Dinner' })] })[0].title,
    'Two hours since dinner',
  );
});

test('only one meal is asked about at a time', () => {
  const list = run({ meals: [meal(NOW - 110 * MIN), meal(NOW - 190 * MIN)] });
  assert.deepEqual(ids(list), ['after']);
});

test('a long gap is mentioned during the day, not at night and not alongside anything else', () => {
  const gapAt = (now, minutesAgo) =>
    ids(
      nudges({
        now,
        meals: [],
        readings: [reading(now - minutesAgo * MIN, 110)],
        settings: settings(),
      }),
    );
  assert.deepEqual(gapAt(at(14), 361), ['gap']);
  assert.deepEqual(gapAt(at(14), 360), []);
  assert.deepEqual(gapAt(at(7), 600), ['gap']);
  assert.deepEqual(gapAt(at(6, 59), 600), []);
  assert.deepEqual(gapAt(at(3), 600), [], 'no nagging overnight');
  assert.deepEqual(gapAt(at(22, 59), 600), ['gap']);
  const body = (minutesAgo) => run({ readings: [ago(minutesAgo, 110)] })[0].body;
  assert.equal(body(7 * 60), 'Your last check was 7 hours ago.');
  assert.equal(body(47 * 60), 'Your last check was 47 hours ago.');
  assert.equal(body(48 * 60), 'Your last check was a few days ago.');
  assert.equal(body(30 * 24 * 60), 'Your last check was a few days ago.');
  // Never with no readings at all: nothing to be "a while" since.
  assert.deepEqual(run({ readings: [] }), []);
});

test('a bedtime check is suggested late in the evening, up to midnight', () => {
  const lateAt = (hour, minute, minutesAgo) => {
    const now = at(hour, minute);
    return ids(
      nudges({
        now,
        meals: [],
        readings: [reading(now - minutesAgo * MIN, 110)],
        settings: settings(),
      }),
    );
  };
  assert.deepEqual(lateAt(21, 0, 121), ['bedtime']);
  assert.deepEqual(lateAt(21, 0, 120), []);
  assert.deepEqual(lateAt(20, 59, 200), []);
  assert.deepEqual(lateAt(23, 59, 200), ['bedtime']);
  assert.deepEqual(
    lateAt(23, 30, 900),
    ['bedtime'],
    'after 23:00 the gap note gives way to bedtime',
  );
  // Just past midnight the reading from 21:30 is "yesterday" but still only hours old: no nudge.
  const afterMidnight = at(0, 10, 11);
  assert.deepEqual(
    nudges({
      now: afterMidnight,
      meals: [],
      readings: [reading(at(21, 30, 10), 110)],
      settings: settings(),
    }),
    [],
  );
});

test('a day of in-range readings is celebrated only when nothing needs attention', () => {
  const steady = run({ readings: [ago(10, 110), ago(120, 140), ago(300, 95)] });
  assert.deepEqual(ids(steady), ['steady']);
  assert.equal(steady[0].tone, 'good');
  assert.match(steady[0].body, /All 3 of today’s readings/);
  assert.deepEqual(ids(run({ readings: [ago(10, 110), ago(120, 140)] })), [], 'two is not a day');
  assert.deepEqual(ids(run({ readings: [ago(10, 110), ago(120, 181), ago(300, 95)] })), []);
  // Yesterday's readings do not count towards today, on either side of midnight.
  const now = at(0, 30, 11);
  const split = [
    reading(at(0, 20, 11), 110),
    reading(at(23, 50, 10), 110),
    reading(at(23, 40, 10), 110),
  ];
  assert.deepEqual(nudges({ now, meals: [], readings: split, settings: settings() }), []);
  // The personal range decides what "in range" means.
  assert.deepEqual(
    ids(run({ readings: [ago(10, 110), ago(120, 150), ago(300, 95)] }, { targetHigh: 140 })),
    [],
  );
});

test('at most two nudges, most urgent first', () => {
  // A low 50 minutes after lunch, not rechecked, and lunch itself now two hours ago.
  const lunch = meal(NOW - 120 * MIN);
  const recheck = run({
    meals: [lunch, meal(NOW - 150 * MIN)],
    readings: [ago(70, 60), ago(125, 110)],
  });
  assert.deepEqual(
    recheck.map((n) => n.tone),
    ['danger', 'info'],
  );
  assert.deepEqual(ids(recheck), ['recheck', 'after']);
  // A fresh low is itself the check after the meal, so it stands alone.
  assert.deepEqual(ids(run({ meals: [lunch], readings: [ago(5, 60), ago(125, 110)] })), ['low']);
  const high = run({ meals: [meal(NOW - 200 * MIN)], readings: [ago(150, 300), ago(290, 280)] });
  assert.deepEqual(
    high.map((n) => n.tone),
    ['warn', 'info'],
  );
  assert.deepEqual(ids(high), ['high', 'after']);
  // Exhaustive-ish sweep: never more than two, never a calmer note ahead of an urgent one.
  const rank = { danger: 0, warn: 1, info: 2, good: 3 };
  for (const hour of [0, 3, 7, 12, 21, 23])
    for (const last of [45, 62, 110, 260, 320])
      for (const age of [1, 20, 95, 200, 500])
        for (const earlier of [60, 110, 300]) {
          const now = at(hour, 30);
          const list = nudges({
            now,
            meals: [meal(now - 130 * MIN), meal(now - 140 * MIN)],
            readings: [
              reading(now - age * MIN, last),
              reading(now - (age + 150) * MIN, earlier),
              reading(now + 5 * MIN, 50),
            ],
            settings: settings(),
          });
          assert.ok(list.length <= 2);
          assert.deepEqual(
            list.map((n) => rank[n.tone]),
            list.map((n) => rank[n.tone]).sort(),
          );
          assert.equal(new Set(list.map((n) => n.id)).size, list.length);
        }
});

test('nudges stay observational apart from first aid for lows', () => {
  const texts = new Set();
  for (const unit of ['mgdl', 'mmol'])
    for (const hour of [3, 9, 14, 21, 23])
      for (const last of [40, 60, 100, 200, 260, 400])
        for (const age of [2, 30, 100, 400, 3000])
          for (const earlier of [60, 150, 300]) {
            const now = at(hour, 15);
            const list = nudges({
              now,
              meals: [meal(now - 125 * MIN)],
              readings: [
                reading(now - age * MIN, last),
                reading(now - (age + 140) * MIN, earlier),
                reading(now - (age + 300) * MIN, 100),
              ],
              settings: settings({ unit }),
            });
            for (const nudge of list) texts.add(`${nudge.title}. ${nudge.body}`);
          }
  assert.ok(texts.size >= 8, `only ${texts.size} distinct nudges exercised`);
  for (const text of texts) {
    // "Take 15 g of fast-acting carbs" is first aid; nothing may say to take or change insulin.
    assertObservational(text.replace(/Take 15(–20)? g of fast-acting carbs/g, ''));
    assert.doesNotMatch(text, /\b(ratio|basal|bolus|correction factor)\b/i, text);
    assert.doesNotMatch(text, /NaN|undefined|Infinity/, text);
  }
});

// ------------------------------------------------------------------------------------------------
// Patterns over time
// ------------------------------------------------------------------------------------------------

test('day parts cover the whole day without overlap', () => {
  assert.equal(dayParts[0].from, 0);
  assert.equal(dayParts.at(-1).to, 24);
  for (let i = 1; i < dayParts.length; i++) assert.equal(dayParts[i].from, dayParts[i - 1].to);
});

test('readings are grouped by local time of day, boundaries going to the later part', () => {
  const readings = [
    reading(at(0, 0), 60),
    reading(at(5, 59), 66),
    reading(at(6, 0), 100),
    reading(at(10, 59), 120),
    reading(at(11, 0), 200),
    reading(at(15, 59), 260),
    reading(at(16, 0), 181),
    reading(at(20, 59), 180),
    reading(at(21, 0), 69),
    reading(at(23, 59), 70),
  ];
  const parts = byDayPart(readings, defaultTargets);
  assert.deepEqual(
    parts.map((p) => p.key),
    ['overnight', 'morning', 'midday', 'evening', 'night'],
  );
  assert.deepEqual(
    parts.map((p) => p.count),
    [2, 2, 2, 2, 2],
  );
  assert.deepEqual(
    parts.map((p) => p.mean),
    [63, 110, 230, 180.5, 69.5],
  );
  assert.deepEqual(
    parts.map((p) => p.lows),
    [2, 0, 0, 0, 1],
  );
  assert.deepEqual(
    parts.map((p) => p.highs),
    [0, 0, 2, 1, 0],
  );
  const empty = byDayPart([], defaultTargets);
  assert.deepEqual(
    empty.map((p) => p.mean),
    [null, null, null, null, null],
  );
});

test('lows and highs by time of day agree with the zones at the edges of a mmol/L range', () => {
  const targets = { targetLow: fromUnit(3.9, 'mmol'), targetHigh: fromUnit(10, 'mmol') };
  const typed = [3.8, 3.9, 10.0, 10.1].map((value, i) =>
    reading(at(12, i), fromUnit(value, 'mmol')),
  );
  for (const t of [targets, defaultTargets]) {
    const midday = byDayPart(typed, t).find((p) => p.key === 'midday');
    assert.equal(midday.lows, 1);
    assert.equal(midday.highs, 1);
  }
});

const pattern = (input) =>
  patterns({ meals: [], readings: [], doses: [], targets: defaultTargets, unit: 'mgdl', ...input });

test('lows that cluster at one time of day are pointed out', () => {
  const readings = [
    reading(at(2, 0, 3), 60),
    reading(at(3, 0, 5), 58),
    reading(at(4, 0, 7), 65),
    reading(at(15, 0, 6), 66),
    reading(at(12, 0, 6), 110),
  ];
  const [lows] = pattern({ readings });
  assert.equal(lows.id, 'lows');
  assert.equal(lows.tone, 'warn');
  assert.equal(lows.title, 'Lows cluster overnight');
  assert.match(lows.body, /3 of your 4 low readings happened overnight \(0:00–6:00\)/);
  assert.match(lows.body, /worth raising with your care team/);
  // Spread evenly, or just one: no pattern claimed.
  assert.deepEqual(
    pattern({
      readings: [reading(at(2), 60), reading(at(8), 60), reading(at(13), 60), reading(at(18), 60)],
    }),
    [],
  );
  assert.deepEqual(pattern({ readings: [reading(at(2), 60)] }), []);
});

test('a time of day that averages above range is pointed out', () => {
  const readings = [
    reading(at(7, 0, 1), 210),
    reading(at(8, 0, 2), 190),
    reading(at(9, 0, 3), 200),
    reading(at(13, 0, 3), 120),
  ];
  const [highs] = pattern({ readings });
  assert.equal(highs.id, 'highs');
  assert.equal(highs.title, 'Morning runs high');
  assert.match(highs.body, /average 200 mg\/dL across 3 checks, above your range/);
  assert.match(highs.body, /worth raising with your care team/);
  assert.match(pattern({ readings, unit: 'mmol' })[0].body, /average 11\.1 mmol\/L/);
  assert.deepEqual(pattern({ readings: readings.slice(1) }), [], 'two checks are not a pattern');
});

// Lunches on consecutive days, each with a reading 5 minutes before and 2 hours after.
const mealsWithRises = (mealType, hour, rises) => {
  const meals = [];
  const readings = [];
  rises.forEach((rise, i) => {
    const t = at(hour, 0, 1 + i);
    meals.push(meal(t, { mealType, title: `${mealType} ${i}` }));
    readings.push(reading(t - 5 * MIN, 110), reading(t + 120 * MIN, 110 + rise));
  });
  return { meals, readings };
};

test('the meal slot with the biggest average rise is pointed out as an observation', () => {
  const breakfast = mealsWithRises('Breakfast', 7, [80, 60, 70]);
  const lunch = mealsWithRises('Lunch', 12, [55, 51]);
  const result = pattern({
    meals: [...breakfast.meals, ...lunch.meals],
    readings: [...breakfast.readings, ...lunch.readings],
  });
  const slot = result.find((p) => p.id === 'slot');
  assert.equal(slot.tone, 'info');
  assert.equal(slot.title, 'Breakfast lifts you most');
  assert.match(
    slot.body,
    /Across 3 breakfasts with readings before and after, glucose changed \+70 mg\/dL on average/,
  );
  assert.match(slot.body, /worth raising with your care team/);
  assert.equal(result.filter((p) => p.id === 'slot').length, 1);
  // Under 50 mg/dL on average, or a single meal: nothing claimed.
  const mild = mealsWithRises('Breakfast', 7, [49, 49]);
  assert.equal(
    pattern(mild).some((p) => p.id === 'slot'),
    false,
  );
  assert.equal(
    pattern(mealsWithRises('Breakfast', 7, [120])).some((p) => p.id === 'slot'),
    false,
  );
  // Sample meals never feed a pattern.
  const samples = mealsWithRises('Breakfast', 7, [80, 90]);
  assert.deepEqual(
    pattern({ ...samples, meals: samples.meals.map((m) => ({ ...m, source: 'sample' })) }).filter(
      (p) => p.id === 'slot',
    ),
    [],
  );
});

test('"dialled in" needs each meal to stay close, not swings that average out', () => {
  const steady = pattern(mealsWithRises('Lunch', 12, [10, -20, 25])).find(
    (p) => p.id === 'steady-slot',
  );
  assert.equal(steady.tone, 'good');
  assert.equal(steady.title, 'Lunch is dialled in');
  assert.match(steady.body, /within 30 mg\/dL of where it started/);
  // +100 and −95 average out to +2.5: that is not steady.
  assert.equal(
    pattern(mealsWithRises('Lunch', 12, [100, -95])).some((p) => p.id === 'steady-slot'),
    false,
  );
  assert.equal(
    pattern(mealsWithRises('Lunch', 12, [31, 31])).some((p) => p.id === 'steady-slot'),
    false,
  );
  assert.match(
    pattern({ ...mealsWithRises('Lunch', 12, [10, 5]), unit: 'mmol' }).find(
      (p) => p.id === 'steady-slot',
    ).body,
    /within 1\.7 mmol\/L/,
  );
});

test('no data means no patterns', () => {
  assert.deepEqual(pattern({}), []);
});

test('every pattern is an observation: nothing about changing ratios, basal or doses', () => {
  const breakfast = mealsWithRises('Breakfast', 7, [90, 80, 100]);
  const lunch = mealsWithRises('Lunch', 12, [5, -10]);
  const extra = [
    reading(at(2, 0, 3), 60),
    reading(at(3, 0, 5), 58),
    reading(at(17, 0, 1), 260),
    reading(at(18, 0, 2), 240),
    reading(at(19, 0, 3), 220),
  ];
  const demo = demoData(at(20, 0, 28));
  const scenarios = [
    {
      meals: [...breakfast.meals, ...lunch.meals],
      readings: [...breakfast.readings, ...lunch.readings, ...extra],
    },
    { meals: demo.meals, readings: demo.readings, doses: demo.doses },
  ];
  const seen = new Set();
  for (const scenario of scenarios)
    for (const unit of ['mgdl', 'mmol'])
      for (const p of pattern({ ...scenario, unit })) {
        seen.add(p.id);
        const text = `${p.title}. ${p.body}`;
        assertObservational(text);
        assert.doesNotMatch(
          text,
          /\b(ratio|basal|bolus|dose|insulin|correction factor|units?)\b/i,
          text,
        );
        assert.doesNotMatch(text, /NaN|undefined|Infinity/, text);
        // Anything that is not plain good news points to the care team rather than to a fix.
        if (p.tone !== 'good') assert.match(p.body, /worth raising with your care team\.$/, text);
      }
  assert.deepEqual([...seen].sort(), ['highs', 'lows', 'slot', 'steady-slot']);
});
