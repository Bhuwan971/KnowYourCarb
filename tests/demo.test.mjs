import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PREFIX, demoData, isDemoId } from '../src/lib/demo.ts';
import { isMeal, totalCarbs, validateMeal } from '../src/lib/model.ts';
import { glucoseStats, isReading, zoneOf } from '../src/lib/glucose.ts';
import { dailyInsulin, insulinOnBoard, isDose } from '../src/lib/insulin.ts';
import { lastTime, mealImpact, patterns } from '../src/lib/insights.ts';

// Local wall-clock moments, so the suite passes in any timezone.
const at = (hour, minute = 0, day = 15, month = 5) =>
  new Date(2026, month, day, hour, minute, 0).getTime();
const moments = {
  evening: at(20, 30),
  'just after midnight': at(0, 5),
  'before breakfast': at(7, 0),
  'mid-morning': at(10, 15),
  'during lunch': at(12, 41),
  'late night': at(23, 59),
  'first of the month': at(9, 0, 1),
  'new year': at(13, 0, 1, 0),
  'end of February': at(18, 0, 1, 2),
};

for (const [name, now] of Object.entries(moments)) {
  test(`demo data is valid, demo-tagged and never in the future (${name})`, () => {
    const { meals, readings, doses } = demoData(now);
    assert.ok(meals.length >= 39, `${meals.length} meals`);
    assert.ok(readings.length >= 80, `${readings.length} readings`);
    assert.ok(doses.length >= 50, `${doses.length} doses`);
    for (const meal of meals) {
      assert.equal(validateMeal(meal), null, meal.title);
      assert.equal(isMeal(meal), true, meal.title);
      assert.ok(Date.parse(meal.createdAt) <= now, `${meal.title} is in the future`);
      assert.notEqual(meal.source, 'sample');
      assert.ok(meal.items.every((item) => isDemoId(item.id)));
    }
    for (const reading of readings) {
      assert.equal(isReading(reading), true, JSON.stringify(reading));
      assert.ok(Date.parse(reading.at) <= now, 'reading in the future');
      assert.equal(Number.isInteger(reading.mgdl), true);
    }
    for (const dose of doses) {
      assert.equal(isDose(dose), true, JSON.stringify(dose));
      assert.ok(Date.parse(dose.at) <= now, 'dose in the future');
      assert.equal((dose.units * 2) % 1, 0, 'half-unit doses');
    }
    const ids = [...meals, ...readings, ...doses, ...meals.flatMap((meal) => meal.items)].map(
      (entry) => entry.id,
    );
    assert.ok(ids.every((id) => id.startsWith(DEMO_PREFIX) && isDemoId(id)));
    assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  });
}

test('demo ids are recognisable and real ids are not', () => {
  assert.equal(DEMO_PREFIX, 'demo-');
  assert.equal(isDemoId('demo-1a'), true);
  assert.equal(isDemoId('lx3k9-demo-1'), false);
  assert.equal(isDemoId(''), false);
});

test('the same moment always produces the same journal', () => {
  const now = moments.evening;
  assert.deepEqual(demoData(now), demoData(now));
  assert.equal(JSON.stringify(demoData(now)), JSON.stringify(demoData(now)));
  // Earlier days do not change as today goes on; the journal only grows.
  const morning = demoData(at(9, 0));
  const evening = demoData(now);
  const byId = new Map(
    [...evening.meals, ...evening.readings, ...evening.doses].map((entry) => [entry.id, entry]),
  );
  for (const entry of [...morning.meals, ...morning.readings, ...morning.doses].filter(
    (e) => Date.parse(e.at ?? e.createdAt) < at(0, 0),
  ))
    assert.deepEqual(byId.get(entry.id), entry);
  assert.ok(evening.readings.length > morning.readings.length);
});

test('demo data survives a save and reload', () => {
  const data = demoData(moments.evening);
  const reloaded = JSON.parse(JSON.stringify(data));
  assert.ok(reloaded.meals.every(isMeal));
  assert.ok(reloaded.readings.every(isReading));
  assert.ok(reloaded.doses.every(isDose));
});

test('the requested number of days is covered, ending today', () => {
  const now = moments.evening;
  for (const days of [1, 3, 14, 30]) {
    const { meals, readings } = demoData(now, days);
    const first = new Date(now);
    first.setHours(0, 0, 0, 0);
    first.setDate(first.getDate() - (days - 1));
    const times = [
      ...meals.map((meal) => Date.parse(meal.createdAt)),
      ...readings.map((r) => Date.parse(r.at)),
    ];
    assert.ok(Math.min(...times) >= first.getTime(), `${days} days: nothing before the first day`);
    assert.ok(
      Math.min(...times) < first.getTime() + 24 * 3_600_000,
      `${days} days: first day has entries`,
    );
    assert.equal(new Set(readings.map((r) => new Date(r.at).toDateString())).size, days);
  }
  assert.deepEqual(demoData(now, 0), { meals: [], readings: [], doses: [] });
});

test('doses and readings point at meals that exist, close to the meal', () => {
  const { meals, readings, doses } = demoData(moments.evening);
  const byId = new Map(meals.map((meal) => [meal.id, meal]));
  for (const dose of doses.filter((d) => d.kind === 'bolus')) {
    const meal = byId.get(dose.mealId);
    assert.ok(meal, 'bolus linked to a meal');
    assert.equal(Date.parse(meal.createdAt) - Date.parse(dose.at), 2 * 60_000);
    assert.equal(mealImpact(meal, readings, doses).units, dose.units);
  }
  for (const reading of readings.filter((r) => r.mealId)) assert.ok(byId.has(reading.mealId));
  assert.ok(
    doses.filter((d) => d.kind === 'basal').every((d) => d.units === 18 && d.mealId === undefined),
  );
  // Every meal has its own bolus.
  assert.equal(doses.filter((d) => d.kind === 'bolus').length, meals.length);
});

test('the sample is rich enough to light up every screen', () => {
  const now = moments.evening;
  const { meals, readings, doses } = demoData(now);
  const stats = glucoseStats(readings);
  assert.equal(stats.days, 14);
  assert.notEqual(stats.gmi, null, 'enough readings for a GMI');
  assert.ok(stats.gmi > 5.5 && stats.gmi < 8.5, `GMI ${stats.gmi}`);
  assert.ok(stats.share.inRange > 50, `time in range ${stats.share.inRange}`);
  assert.ok(stats.counts.low + stats.counts.veryLow >= 3, 'some lows to learn from');
  assert.ok(stats.counts.high + stats.counts.veryHigh >= 3, 'some highs to learn from');
  assert.ok(readings.every((r) => r.mgdl >= 48 && r.mgdl <= 330));
  assert.ok(readings.some((r) => zoneOf(r.mgdl) === 'low'));
  // Complete days only: today's basal is not due until 22:00.
  const daily = dailyInsulin(doses.filter((d) => Date.parse(d.at) < at(0, 0)));
  assert.equal(daily.days, 13);
  assert.equal(daily.basal, 18);
  assert.ok(daily.bolus > 10 && daily.bolus < 40, `daily bolus ${daily.bolus}`);
  assert.ok(insulinOnBoard(doses, 4, now) > 0, 'dinner bolus still active in the evening');
  // Most meals have a before and after reading, so impacts and patterns have something to say.
  const impacts = meals.map((meal) => mealImpact(meal, readings, doses));
  assert.ok(impacts.filter((impact) => impact.rise !== null).length >= 30);
  assert.ok(impacts.every((impact) => impact.carbs === totalCarbs(impact.meal.items)));
  const found = patterns({
    meals,
    readings,
    doses,
    targets: { targetLow: 70, targetHigh: 180 },
    unit: 'mgdl',
  });
  assert.ok(
    found.some((p) => p.id === 'slot' && /Breakfast/.test(p.title)),
    'breakfast stands out',
  );
  // A repeated dish finds its previous outing whichever way the journal is ordered.
  const latest = meals.at(-1);
  const previous = lastTime(latest, meals, readings, doses);
  assert.ok(previous && previous.meal.title === latest.title);
  assert.equal(lastTime(latest, [...meals].reverse(), readings, doses).meal.id, previous.meal.id);
  const earlierSame = meals
    .filter((m) => m.title === latest.title && m.id !== latest.id)
    .map((m) => Date.parse(m.createdAt));
  assert.equal(Date.parse(previous.meal.createdAt), Math.max(...earlierSame));
});
