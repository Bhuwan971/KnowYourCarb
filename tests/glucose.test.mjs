import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLUCOSE_MAX,
  GLUCOSE_MIN,
  MGDL_PER_MMOL,
  VERY_HIGH,
  VERY_LOW,
  contextLabels,
  defaultTargets,
  formatDelta,
  formatGlucose,
  fromUnit,
  glucoseStats,
  gmiFromMean,
  isReading,
  latestReading,
  parseGlucose,
  timeAgo,
  toUnit,
  trendOf,
  unitLabel,
  withinDays,
  zoneOf,
  zones,
} from '../src/lib/glucose.ts';

// Local wall-clock times, so the suite passes in any timezone.
const NOW = new Date(2026, 5, 10, 12, 0, 0).getTime();
const MIN = 60_000;
const reading = (minutesAgo, mgdl, extra = {}) => ({
  id: `r${minutesAgo}-${mgdl}`,
  at: new Date(NOW - minutesAgo * MIN).toISOString(),
  mgdl,
  source: 'manual',
  ...extra,
});
const tenths = (from, to) => {
  const list = [];
  for (let k = Math.round(from * 10); k <= Math.round(to * 10); k++) list.push(k / 10);
  return list;
};

test('mg/dL and mmol/L convert with the molar mass of glucose', () => {
  assert.equal(MGDL_PER_MMOL, 18.0156);
  assert.equal(toUnit(180, 'mmol'), 10);
  assert.equal(toUnit(70, 'mmol'), 3.9);
  assert.equal(toUnit(54, 'mmol'), 3);
  assert.equal(toUnit(250, 'mmol'), 13.9);
  assert.equal(toUnit(100, 'mmol'), 5.6);
  assert.equal(toUnit(99.6, 'mgdl'), 100);
  assert.equal(fromUnit(5.5, 'mmol'), 99.1);
  assert.equal(fromUnit(123, 'mgdl'), 123);
  assert.equal(unitLabel('mmol'), 'mmol/L');
  assert.equal(unitLabel('mgdl'), 'mg/dL');
});

test('every typed mmol/L value shows as the same value again', () => {
  for (const value of tenths(1.1, 33.3)) {
    const stored = fromUnit(value, 'mmol');
    assert.equal(toUnit(stored, 'mmol'), value, `${value} mmol/L`);
    assert.equal(formatGlucose(stored, 'mmol'), value.toFixed(1));
    // Stored with one decimal of mg/dL, never a long float.
    assert.equal(Math.round(stored * 10) / 10, stored);
  }
});

test('every whole mg/dL value shows as the same value again', () => {
  for (let value = GLUCOSE_MIN; value <= GLUCOSE_MAX; value++) {
    assert.equal(toUnit(fromUnit(value, 'mgdl'), 'mgdl'), value);
    assert.equal(formatGlucose(value, 'mgdl'), String(value));
  }
});

test('glucose is formatted with one decimal in mmol/L and none in mg/dL', () => {
  assert.equal(formatGlucose(90, 'mmol'), '5.0');
  assert.equal(formatGlucose(180.2, 'mgdl'), '180');
  assert.equal(formatGlucose(180.2, 'mmol'), '10.0');
});

test('differences are signed, and a change that rounds to nothing has no sign', () => {
  assert.equal(formatDelta(42, 'mgdl'), '+42');
  assert.equal(formatDelta(-42, 'mgdl'), '−42');
  assert.equal(formatDelta(0, 'mgdl'), '±0');
  assert.equal(formatDelta(-0.3, 'mgdl'), '±0');
  assert.equal(formatDelta(-23.4, 'mmol'), '−1.3');
  assert.equal(formatDelta(36, 'mmol'), '+2.0');
  assert.equal(formatDelta(-0.5, 'mmol'), '±0');
});

test('typed readings accept a decimal comma and reject anything a meter cannot show', () => {
  assert.equal(parseGlucose('104', 'mgdl'), 104);
  assert.equal(parseGlucose(' 104 ', 'mgdl'), 104);
  assert.equal(parseGlucose('5,8', 'mmol'), fromUnit(5.8, 'mmol'));
  assert.equal(parseGlucose('5.8', 'mmol'), 104.5);
  assert.equal(parseGlucose('20', 'mgdl'), 20);
  assert.equal(parseGlucose('600', 'mgdl'), 600);
  for (const text of ['', '   ', 'abc', '12abc', '1.2.3', 'NaN', 'Infinity', '-80', '19', '601'])
    assert.equal(parseGlucose(text, 'mgdl'), null, JSON.stringify(text));
});

test('a value typed in the wrong unit is refused rather than stored', () => {
  // A mmol/L number in a mg/dL field would read as a dangerous low; the reverse as off the scale.
  assert.equal(parseGlucose('5.5', 'mgdl'), null);
  assert.equal(parseGlucose('12', 'mgdl'), null);
  assert.equal(parseGlucose('100', 'mmol'), null);
  assert.equal(parseGlucose('180', 'mmol'), null);
});

test('the limits the screen shows in mmol/L are themselves accepted', () => {
  const low = toUnit(GLUCOSE_MIN, 'mmol');
  const high = toUnit(GLUCOSE_MAX, 'mmol');
  assert.equal(low, 1.1);
  assert.equal(high, 33.3);
  assert.equal(parseGlucose(String(low), 'mmol'), 19.8);
  assert.equal(parseGlucose(String(high), 'mmol'), 599.9);
  assert.equal(parseGlucose('1.0', 'mmol'), null);
  assert.equal(parseGlucose('33.4', 'mmol'), null);
  assert.equal(isReading(reading(0, 19.8)), true);
});

test('zones follow the consensus thresholds exactly at each boundary', () => {
  assert.equal(VERY_LOW, 54);
  assert.equal(VERY_HIGH, 250);
  assert.deepEqual(defaultTargets, { targetLow: 70, targetHigh: 180 });
  const expected = [
    [20, 'veryLow'],
    [53, 'veryLow'],
    [54, 'low'],
    [69, 'low'],
    [70, 'inRange'],
    [180, 'inRange'],
    [181, 'high'],
    [250, 'high'],
    [251, 'veryHigh'],
    [600, 'veryHigh'],
  ];
  for (const [mgdl, zone] of expected) assert.equal(zoneOf(mgdl), zone, `${mgdl} mg/dL`);
});

test('zones use the personal range, with level 2 thresholds fixed', () => {
  const targets = { targetLow: 80, targetHigh: 160 };
  assert.equal(zoneOf(79, targets), 'low');
  assert.equal(zoneOf(80, targets), 'inRange');
  assert.equal(zoneOf(160, targets), 'inRange');
  assert.equal(zoneOf(161, targets), 'high');
  assert.equal(zoneOf(53, targets), 'veryLow');
  assert.equal(zoneOf(251, targets), 'veryHigh');
  // A range that reaches the level 2 line leaves no plain "high" band.
  assert.equal(zoneOf(250, { targetLow: 70, targetHigh: 250 }), 'inRange');
  assert.equal(zoneOf(251, { targetLow: 70, targetHigh: 250 }), 'veryHigh');
});

test('a reading typed in mmol/L lands in the zone the mmol/L thresholds give it', () => {
  // Battelino et al. 2019: <3.0 level 2 low, <3.9 low, 3.9–10.0 in range, >13.9 level 2 high.
  const byMmol = (value) =>
    value < 3
      ? 'veryLow'
      : value < 3.9
        ? 'low'
        : value <= 10
          ? 'inRange'
          : value <= 13.9
            ? 'high'
            : 'veryHigh';
  for (const value of tenths(1.1, 33.3))
    assert.equal(zoneOf(fromUnit(value, 'mmol')), byMmol(value), `${value} mmol/L`);
});

test('a range set in mmol/L includes its own edges for readings typed in mmol/L', () => {
  for (const low of tenths(3.3, 5.6))
    for (const high of tenths(6.7, 13.9)) {
      const targets = { targetLow: fromUnit(low, 'mmol'), targetHigh: fromUnit(high, 'mmol') };
      const at = (value) => zoneOf(fromUnit(value, 'mmol'), targets);
      assert.equal(at(low), 'inRange', `${low} in ${low}–${high}`);
      assert.equal(at(high), 'inRange', `${high} in ${low}–${high}`);
      assert.equal(at(Math.round(low * 10 - 1) / 10), low - 0.1 < 3 ? 'veryLow' : 'low');
      assert.notEqual(at(Math.round(high * 10 + 1) / 10), 'inRange');
    }
});

test('the zone always agrees with the whole mg/dL number on screen', () => {
  for (let tenth = 500; tenth <= 2600; tenth++) {
    const mgdl = tenth / 10;
    assert.equal(zoneOf(mgdl), zoneOf(toUnit(mgdl, 'mgdl')), `${mgdl} mg/dL`);
  }
  assert.deepEqual(zones, ['veryLow', 'low', 'inRange', 'high', 'veryHigh']);
});

test('only well-formed readings are accepted', () => {
  const good = reading(0, 104, { context: 'fasting', note: 'ok', mealId: 'm1' });
  assert.equal(isReading(good), true);
  assert.equal(isReading({ ...good, source: 'cgm', context: undefined }), true);
  for (const context of Object.keys(contextLabels))
    assert.equal(isReading({ ...good, context }), true);
  for (const patch of [
    { mgdl: NaN },
    { mgdl: Infinity },
    { mgdl: 19 },
    { mgdl: 601 },
    { mgdl: '104' },
    { at: 'not a date' },
    { at: 1765000000000 },
    { id: 7 },
    { source: 'pump' },
    { source: undefined },
    { context: 'party' },
    { context: 'toString' },
    { context: 'constructor' },
    { context: null },
    { note: 5 },
    { mealId: 5 },
  ])
    assert.equal(isReading({ ...good, ...patch }), false, JSON.stringify(patch));
  for (const value of [null, undefined, 'reading', 5, []]) assert.equal(isReading(value), false);
});

test('GMI follows Bergenstal 2018 and matches the published table', () => {
  // 3.31 + 0.02392 × mean mg/dL; table values from the paper.
  const table = [
    [100, 5.7],
    [125, 6.3],
    [150, 6.9],
    [175, 7.5],
    [200, 8.1],
    [225, 8.7],
    [250, 9.3],
    [275, 9.9],
    [300, 10.5],
    [350, 11.7],
  ];
  for (const [mean, gmi] of table) assert.equal(gmiFromMean(mean), gmi, `mean ${mean}`);
  assert.equal(gmiFromMean(154), 7);
});

test('statistics of no readings are empty, not zero', () => {
  const stats = glucoseStats([]);
  assert.equal(stats.count, 0);
  assert.equal(stats.days, 0);
  for (const key of ['mean', 'sd', 'cv', 'gmi', 'lowest', 'highest'])
    assert.equal(stats[key], null);
  assert.equal(stats.continuous, false);
  assert.deepEqual(stats.share, { veryLow: 0, low: 0, inRange: 0, high: 0, veryHigh: 0 });
});

test('mean, sample SD and CV are computed the textbook way', () => {
  const stats = glucoseStats([reading(30, 100), reading(20, 120), reading(10, 140)]);
  assert.equal(stats.count, 3);
  assert.equal(stats.mean, 120);
  // Sample SD: sqrt(((−20)² + 0² + 20²) / (3 − 1)) = 20, not the population 16.33.
  assert.equal(stats.sd, 20);
  assert.ok(Math.abs(stats.cv - (20 / 120) * 100) < 1e-9);
  assert.equal(stats.lowest, 100);
  assert.equal(stats.highest, 140);
  const two = glucoseStats([reading(20, 90), reading(10, 110)]);
  assert.ok(Math.abs(two.sd - Math.sqrt(200)) < 1e-9);
});

test('one reading has a mean but no spread', () => {
  const stats = glucoseStats([reading(5, 104)]);
  assert.equal(stats.mean, 104);
  assert.equal(stats.sd, null);
  assert.equal(stats.cv, null);
  assert.equal(stats.gmi, null);
  assert.equal(stats.days, 1);
});

test('zone counts and shares add up, using the personal range', () => {
  const values = [40, 60, 100, 150, 200, 300, 110, 120];
  const stats = glucoseStats(values.map((mgdl, i) => reading(i, mgdl)));
  assert.deepEqual(stats.counts, { veryLow: 1, low: 1, inRange: 4, high: 1, veryHigh: 1 });
  assert.equal(stats.share.inRange, 50);
  assert.equal(stats.share.veryLow, 12.5);
  const total = Object.values(stats.share).reduce((sum, share) => sum + share, 0);
  assert.ok(Math.abs(total - 100) < 1e-9);
  const tight = glucoseStats(
    values.map((mgdl, i) => reading(i, mgdl)),
    { targetLow: 70, targetHigh: 140 },
  );
  assert.deepEqual(tight.counts, { veryLow: 1, low: 1, inRange: 3, high: 2, veryHigh: 1 });
});

// `perDay` readings on each of `days` consecutive local days, all at 150 mg/dL.
const spreadOver = (days, perDay) => {
  const list = [];
  for (let day = 0; day < days; day++)
    for (let i = 0; i < perDay; i++) {
      const at =
        new Date(2026, 5, 1 + day, 0, 0).getTime() + i * Math.floor((24 * 60) / perDay) * MIN;
      list.push({ id: `d${day}-${i}`, at: new Date(at).toISOString(), mgdl: 150, source: 'cgm' });
    }
  return list;
};

test('GMI needs at least 20 readings on at least 7 days', () => {
  // 3 a day for 7 days = 21 readings.
  const enough = glucoseStats(spreadOver(7, 3));
  assert.equal(enough.days, 7);
  assert.equal(enough.gmi, 6.9);
  // Exactly 20 on exactly 7 days.
  assert.equal(glucoseStats(spreadOver(7, 3).slice(0, 20)).gmi, 6.9);
  // 19 readings on 7 days.
  const few = glucoseStats(spreadOver(7, 3).slice(0, 19));
  assert.equal(few.days, 7);
  assert.equal(few.gmi, null);
  // 24 readings on only 6 days.
  const short = glucoseStats(spreadOver(6, 4));
  assert.equal(short.count, 24);
  assert.equal(short.gmi, null);
  // Mean is still reported when GMI is withheld.
  assert.equal(short.mean, 150);
});

test('shares only mean time when readings are as frequent as a sensor', () => {
  assert.equal(glucoseStats(spreadOver(2, 48)).continuous, true);
  assert.equal(glucoseStats(spreadOver(2, 47)).continuous, false);
  assert.equal(glucoseStats(spreadOver(7, 6)).continuous, false);
});

test('a period covers whole local days back from today and never the future', () => {
  const at = (y, m, d, h, min = 0) => ({ at: new Date(y, m, d, h, min).toISOString() });
  const items = [
    at(2026, 5, 10, 11, 59),
    at(2026, 5, 10, 0, 0),
    at(2026, 5, 9, 23, 59),
    at(2026, 5, 4, 0, 0),
    at(2026, 5, 3, 23, 59),
    at(2026, 5, 10, 12, 1),
  ];
  const now = new Date(NOW);
  assert.equal(withinDays(items, 1, now).length, 2);
  assert.equal(withinDays(items, 2, now).length, 3);
  assert.equal(withinDays(items, 7, now).length, 4);
  assert.equal(withinDays(items, 8, now).length, 5);
  assert.equal(now.getTime(), NOW, 'the date passed in is not modified');
});

test('the latest reading ignores anything dated after the moment asked about', () => {
  const list = [reading(60, 100), reading(5, 140), reading(-10, 300), reading(30, 120)];
  assert.equal(latestReading(list, NOW).mgdl, 140);
  assert.equal(latestReading(list, NOW - 20 * MIN).mgdl, 120);
  assert.equal(latestReading(list, NOW - 61 * MIN), null);
  assert.equal(latestReading([], NOW), null);
});

test('trend compares the two newest readings per minute', () => {
  const trend = (previous, last, gap = 10) =>
    trendOf([reading(gap + 2, previous), reading(2, last)], NOW);
  assert.equal(trend(100, 120), 'rising-fast');
  assert.equal(trend(100, 119), 'rising');
  assert.equal(trend(100, 110), 'rising');
  assert.equal(trend(100, 109), 'steady');
  assert.equal(trend(100, 91), 'steady');
  assert.equal(trend(100, 90), 'falling');
  assert.equal(trend(100, 81), 'falling');
  assert.equal(trend(100, 80), 'falling-fast');
  // Order in the list does not matter.
  assert.equal(trendOf([reading(2, 120), reading(12, 100)], NOW), 'rising-fast');
});

test('no trend from readings too close, too far apart, stale or in the future', () => {
  assert.equal(trendOf([], NOW), null);
  assert.equal(trendOf([reading(2, 100)], NOW), null);
  assert.equal(trendOf([reading(5, 100), reading(2, 130)], NOW), null, '3 minutes apart');
  assert.equal(trendOf([reading(6, 100), reading(2, 130)], NOW), 'rising-fast', '4 minutes apart');
  assert.equal(trendOf([reading(47, 100), reading(2, 130)], NOW), 'steady', '45 minutes apart');
  assert.equal(trendOf([reading(48, 100), reading(2, 130)], NOW), null, '46 minutes apart');
  assert.equal(
    trendOf([reading(41, 100), reading(31, 130)], NOW),
    null,
    'newest is 31 minutes old',
  );
  assert.equal(trendOf([reading(40, 100), reading(30, 130)], NOW), 'rising-fast');
  // A reading dated ahead of the clock is ignored rather than used as "latest".
  assert.equal(trendOf([reading(12, 100), reading(2, 110), reading(-5, 300)], NOW), 'rising');
});

test('time since a reading reads naturally', () => {
  const ago = (minutes) => timeAgo(NOW - minutes * MIN, NOW);
  assert.equal(ago(0), 'just now');
  assert.equal(ago(0.4), 'just now');
  assert.equal(ago(1), '1 min ago');
  assert.equal(ago(59), '59 min ago');
  assert.equal(ago(60), '1 h ago');
  assert.equal(ago(125), '2 h 5 min ago');
  assert.equal(ago(23 * 60 + 59), '23 h 59 min ago');
  assert.equal(ago(24 * 60), 'yesterday');
  assert.equal(ago(72 * 60), '3 days ago');
  // A timestamp ahead of the clock never shows a negative age.
  assert.equal(ago(-30), 'just now');
  assert.equal(timeAgo(new Date(NOW - 15 * MIN).toISOString(), NOW), '15 min ago');
});
