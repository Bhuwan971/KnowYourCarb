import test from 'node:test';
import assert from 'node:assert/strict';
import { backupJson, entriesCsv, parseBackup } from '../src/lib/exporting.ts';
import { escapeHtml, reportData, reportHtml, reportText } from '../src/lib/report.ts';
import { demoData } from '../src/lib/demo.ts';
import { defaultSettings } from '../src/lib/model.ts';

// Local wall-clock moments, so the suite passes in any timezone.
const now = new Date(2026, 5, 15, 20, 30, 0);
const iso = (day, hour, minute = 0) => new Date(2026, 5, day, hour, minute, 0).toISOString();
const type1 = (dose = {}, diabetes = {}) => ({
  ...defaultSettings,
  onboarded: true,
  diabetes: {
    ...defaultSettings.diabetes,
    mode: 'type1',
    ...diabetes,
    dose: { ...defaultSettings.diabetes.dose, ...dose },
  },
});
const meal = (over = {}) => ({
  id: 'm1',
  title: 'Toast',
  mealType: 'Breakfast',
  createdAt: iso(15, 8),
  note: '',
  source: 'manual',
  reviewed: true,
  items: [{ id: 'i1', name: 'Toast', portion: '2 slices', servings: 1, carbs: 30 }],
  ...over,
});

test('a backup round-trips every kind of entry and leaves photos behind', () => {
  const entries = {
    meals: [meal({ photo: 'data:image/jpeg;base64,AAAA' })],
    readings: [
      { id: 'r1', at: iso(15, 7, 50), mgdl: 112, context: 'before-meal', source: 'manual' },
    ],
    doses: [{ id: 'd1', at: iso(15, 7, 55), units: 3, kind: 'bolus', reason: 'meal' }],
  };
  const text = backupJson(entries, type1(), now);
  assert.equal(text.includes('base64'), false);
  const back = parseBackup(text);
  assert.equal(back.skipped, 0);
  assert.equal(back.meals.length, 1);
  assert.equal(back.meals[0].photo, undefined);
  assert.deepEqual(back.readings, entries.readings);
  assert.deepEqual(back.doses, entries.doses);
});

test('sample meals are not written to a backup', () => {
  const text = backupJson(
    { meals: [meal({ source: 'sample' })], readings: [], doses: [] },
    type1(),
  );
  assert.equal(parseBackup(text).meals.length, 0);
});

test('a file that is not a Carbsy backup is refused, not half-read', () => {
  for (const bad of ['', 'not json', '[]', '{}', 'null', '{"app":"Other","meals":[]}'])
    assert.throws(() => parseBackup(bad), /isn’t a Carbsy backup/, JSON.stringify(bad));
});

test('entries that do not validate are counted and dropped', () => {
  const text = JSON.stringify({
    app: 'Carbsy',
    meals: [meal(), { id: 'broken' }],
    readings: [
      { id: 'r1', at: iso(15, 7), mgdl: 100, source: 'manual' },
      { id: 'r2', at: iso(15, 7), mgdl: 'high', source: 'manual' },
      { id: 'r3', at: 'never', mgdl: 100, source: 'manual' },
    ],
    doses: [{ id: 'd1', at: iso(15, 7), units: -2, kind: 'bolus' }],
  });
  const back = parseBackup(text);
  assert.equal(back.meals.length, 1);
  assert.equal(back.readings.length, 1);
  assert.equal(back.doses.length, 0);
  assert.equal(back.skipped, 4);
});

test('the spreadsheet has one row per entry, oldest first, in the chosen unit', () => {
  const csv = entriesCsv(
    {
      meals: [meal()],
      readings: [
        { id: 'r1', at: iso(15, 7, 50), mgdl: 180, context: 'before-meal', source: 'manual' },
      ],
      doses: [{ id: 'd1', at: iso(15, 7, 55), units: 3.5, kind: 'bolus', reason: 'meal' }],
    },
    'mmol',
  );
  const rows = csv.split('\r\n');
  assert.equal(rows[0], 'Date,Time,Type,Value,Unit,Detail,Note');
  assert.equal(rows.length, 4);
  assert.equal(rows[1], '2026-06-15,07:50,Glucose,10.0,mmol/L,Before a meal,');
  assert.equal(rows[2], '2026-06-15,07:55,Bolus insulin,3.5,units,meal,');
  assert.equal(rows[3], '2026-06-15,08:00,Meal,30,g carbs,Breakfast: Toast,');
});

test('spreadsheet cells cannot start a formula or break out of their column', () => {
  const csv = entriesCsv(
    {
      meals: [
        meal({ title: '=HYPERLINK("http://x","y")', note: 'line one\nline two, with a comma' }),
      ],
      readings: [{ id: 'r1', at: iso(15, 7), mgdl: 100, note: '@SUM(A1)', source: 'manual' }],
      doses: [{ id: 'd1', at: iso(15, 7, 5), units: 1, kind: 'basal', note: '-2+3' }],
    },
    'mgdl',
  );
  assert.match(csv, /,'@SUM\(A1\)/);
  assert.match(csv, /,'-2\+3/);
  // A title sits behind the meal slot, so it can't lead the cell; its quotes are still doubled.
  assert.match(csv, /"Breakfast: =HYPERLINK\(""http:\/\/x"",""y""\)"/);
  assert.match(csv, /"line one\nline two, with a comma"/);
});

test('the report covers the period it says and nothing after now', () => {
  const { meals, readings, doses } = demoData(now.getTime());
  const data = reportData({ meals, readings, doses, settings: type1(), days: 7, now });
  assert.equal(data.days, 7);
  assert.equal(data.daily.length, 7);
  assert.equal(data.from.getHours(), 0);
  assert.equal(Math.round((now - data.from) / 86_400_000), 7);
  assert.ok(data.readings.every((r) => Date.parse(r.at) >= data.from.getTime()));
  assert.ok(data.readings.every((r) => Date.parse(r.at) <= now.getTime()));
  // Each day's readings add up to the period's.
  assert.equal(
    data.daily.reduce((sum, day) => sum + day.readings, 0),
    data.stats.count,
  );
  assert.equal(
    data.daily.reduce((sum, day) => sum + day.lows, 0),
    data.lows.length,
  );
  assert.equal(data.lows.length, data.stats.counts.low + data.stats.counts.veryLow);
  assert.ok(data.carbsPerDay > 100 && data.carbsPerDay < 400, String(data.carbsPerDay));
});

test('an evening basal dose not taken yet does not drag down the daily average', () => {
  const { meals, readings, doses } = demoData(now.getTime());
  const data = reportData({ meals, readings, doses, settings: type1(), days: 14, now });
  // The sample person takes the same basal dose every night.
  const nightly = doses.find((dose) => dose.kind === 'basal').units;
  assert.equal(data.insulin.basal, nightly);
});

// The sample journal re-keyed as someone's own entries: a report leaves real sample data out.
const ownJournal = () => {
  const own = (entry) => ({
    ...entry,
    id: entry.id.replace(/^demo-/, 'mine-'),
    ...(entry.mealId ? { mealId: entry.mealId.replace(/^demo-/, 'mine-') } : {}),
  });
  const sample = demoData(now.getTime());
  return {
    meals: sample.meals.map(own),
    readings: sample.readings.map(own),
    doses: sample.doses.map(own),
  };
};

test('the printable report is a whole page with every section and no raw user markup', () => {
  const { meals, readings, doses } = ownJournal();
  const hostile = '<script>alert(1)</script>';
  meals[0] = { ...meals[0], title: hostile };
  readings.push({
    id: 'low-note',
    at: iso(15, 15),
    mgdl: 58,
    note: `"><img src=x onerror=1>`,
    source: 'manual',
  });
  const settings = { ...type1({ enabled: true, icr: 10, isf: 45 }), name: `Sam ${hostile}` };
  const html = reportHtml(reportData({ meals, readings, doses, settings, days: 14, now }));
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<\/html>$/);
  for (const heading of [
    'Glucose ranges',
    'By time of day',
    'Meals',
    'Dose settings in the app',
    'Low readings',
    'Day by day',
  ])
    assert.ok(html.includes(`<h2>${heading}`), heading);
  assert.equal(html.includes('<script'), false);
  assert.equal(html.includes('<img'), false);
  assert.ok(html.includes('Sam &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('1 u per 10 g'));
  assert.ok(html.includes('<svg'));
});

test('the report speaks the chosen unit and skips what was not tracked', () => {
  const { meals, readings, doses } = demoData(now.getTime());
  const mmol = reportHtml(
    reportData({ meals, readings, doses, settings: type1({}, { unit: 'mmol' }), days: 14, now }),
  );
  assert.ok(mmol.includes('3.9–10.0 mmol/L'));
  assert.equal(mmol.includes('mg/dL'), false);
  // Dose settings are private until the helper is switched on.
  assert.equal(mmol.includes('Dose settings in the app'), false);

  const carbsOnly = { ...defaultSettings, onboarded: true };
  const plain = reportHtml(
    reportData({ meals, readings, doses, settings: carbsOnly, days: 14, now }),
  );
  assert.equal(plain.includes('Glucose ranges'), false);
  assert.equal(plain.includes('Low readings'), false);
  assert.ok(plain.includes('Carbs a day'));
});

test('an empty period still makes a report', () => {
  const data = reportData({ meals: [], readings: [], doses: [], settings: type1(), days: 30, now });
  assert.equal(data.stats.count, 0);
  assert.equal(data.insulin, null);
  assert.equal(data.carbsPerDay, null);
  const html = reportHtml(data);
  assert.equal(html.includes('NaN'), false);
  assert.equal(html.includes('undefined'), false);
  assert.match(reportText(data), /no readings in this period/);
});

test('the text summary carries the headline numbers', () => {
  const { meals, readings, doses } = demoData(now.getTime());
  const data = reportData({ meals, readings, doses, settings: type1(), days: 14, now });
  const text = reportText(data);
  assert.match(text, /^Carbsy report\n/);
  assert.ok(text.includes(`Glucose: ${data.stats.count} readings`));
  assert.match(text, /In range \(70-180\): \d+%/);
  assert.match(text, /Carbs: \d+ g a day/);
  assert.match(text, /Insulin: [\d.]+ u a day/);
  assert.equal(text.includes('NaN'), false);
});

test('escapeHtml neutralises every character that can open markup', () => {
  assert.equal(
    escapeHtml(`<a href="x" onclick='y'>&</a>`),
    '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
  );
});
