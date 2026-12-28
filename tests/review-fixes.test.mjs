// Regression tests for bugs an independent review found in the glucose and insulin paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromUnit, settingText, settingValue } from '../src/lib/glucose.ts';
import {
  doseContext,
  FRESH_READING_MIN,
  insulinOnBoard,
  LOW_HOLD_MIN,
} from '../src/lib/insulin.ts';
import { demoData } from '../src/lib/demo.ts';
import { backupJson, parseBackup } from '../src/lib/exporting.ts';
import { reportData, reportHtml, reportText } from '../src/lib/report.ts';
import { defaultSettings } from '../src/lib/model.ts';
import { quantityText } from '../src/lib/portions.ts';

const NOW = Date.parse('2026-12-27T15:00:00');
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const reading = (id, mgdl, minutes) => ({ id, at: ago(minutes), mgdl, source: 'manual' });
const bolus = (id, units, minutes) => ({ id, at: ago(minutes), units, kind: 'bolus' });

test('sample readings and doses never feed the dose helper', () => {
  const sample = demoData(new Date(NOW));
  assert.ok(sample.readings.length > 0 && sample.doses.length > 0);
  const context = doseContext(sample.readings, sample.doses, 5, NOW);
  assert.equal(context.fresh, null);
  assert.equal(context.unresolvedLow, null);
  assert.equal(context.iob, 0);
  // The person's own entries beside the samples still count, and only they do.
  const own = doseContext(
    [...sample.readings, reading('r1', 200, 5)],
    [...sample.doses, bolus('d1', 4, 0)],
    5,
    NOW,
  );
  assert.equal(own.fresh?.id, 'r1');
  assert.equal(own.iob, insulinOnBoard([bolus('d1', 4, 0)], 5, NOW));
});

test('a reading is fresh for FRESH_READING_MIN and no longer', () => {
  assert.equal(doseContext([reading('a', 140, FRESH_READING_MIN)], [], 5, NOW).fresh?.id, 'a');
  assert.equal(doseContext([reading('a', 140, FRESH_READING_MIN + 1)], [], 5, NOW).fresh, null);
});

test('a low with no recheck stands until a newer reading or the hold runs out', () => {
  const low = reading('low', 58, 25);
  assert.equal(doseContext([low], [], 5, NOW).unresolvedLow?.id, 'low');
  // A newer reading, fresh or not, ends it.
  assert.equal(doseContext([low, reading('ok', 110, 5)], [], 5, NOW).unresolvedLow, null);
  assert.equal(
    doseContext([reading('low', 58, 90), reading('ok', 110, 60)], [], 5, NOW).unresolvedLow,
    null,
  );
  // A fresh low is handled by the helper itself, not by the hold.
  const freshLow = doseContext([reading('low', 58, 5)], [], 5, NOW);
  assert.equal(freshLow.fresh?.id, 'low');
  assert.equal(freshLow.unresolvedLow, null);
  assert.equal(doseContext([reading('low', 58, LOW_HOLD_MIN + 1)], [], 5, NOW).unresolvedLow, null);
});

test('a setting that was not edited is saved back exactly, in either unit', () => {
  for (const unit of ['mgdl', 'mmol'])
    for (const stored of [70, 180, 110, 100.9, 250.4, 59.5]) {
      const shown = settingText(stored, unit);
      assert.equal(settingValue(shown, unit, stored), stored, `${stored} in ${unit}`);
    }
  for (const isf of [50, 10, 15, 40.5, 9.9])
    assert.equal(settingValue(settingText(isf, 'mmol', true), 'mmol', isf, true), isf);
});

test('correction factors keep two decimals in mmol/L', () => {
  const stored = fromUnit(2.25, 'mmol');
  assert.equal(settingText(stored, 'mmol', true), '2.25');
  // Typing a new value still converts it, decimal comma included.
  assert.equal(settingValue('2,5', 'mmol', stored, true), fromUnit(2.5, 'mmol'));
  assert.equal(settingValue('60', 'mgdl', 50), 60);
  assert.ok(Number.isNaN(settingValue('', 'mgdl', 50)));
  assert.equal(settingText(null, 'mmol', true), '');
});

test('switching unit and back leaves an untouched setting as it was', () => {
  for (const stored of [80, 100, 70, 180]) {
    const inMmol = settingText(settingValue(settingText(stored, 'mgdl'), 'mgdl', stored), 'mmol');
    const back = settingText(settingValue(inMmol, 'mmol', stored), 'mgdl');
    assert.equal(back, String(stored));
  }
  assert.equal(settingText(settingValue('2.78', 'mmol', 50, true), 'mgdl', true), '50');
});

test('a backup hands its settings back, and drops ones that do not validate', () => {
  const settings = {
    ...defaultSettings,
    name: 'Sam',
    onboarded: true,
    diabetes: {
      ...defaultSettings.diabetes,
      unit: 'mmol',
      dose: { ...defaultSettings.diabetes.dose, enabled: true, icr: 9, isf: 40.5 },
    },
  };
  const raw = backupJson({ meals: [], readings: [], doses: [] }, settings, new Date(NOW));
  const backup = parseBackup(raw);
  assert.equal(backup.settings?.diabetes.unit, 'mmol');
  assert.equal(backup.settings?.diabetes.dose.icr, 9);
  assert.equal(backup.settings?.diabetes.dose.isf, 40.5);
  const broken = JSON.parse(raw);
  broken.settings.diabetes.dose.icr = 9999;
  assert.equal(parseBackup(JSON.stringify(broken)).settings, null);
  delete broken.settings;
  assert.equal(parseBackup(JSON.stringify(broken)).settings, null);
});

test('a report leaves sample entries out once there is anything real, and says so when there is not', () => {
  const sample = demoData(new Date(NOW));
  const settings = { ...defaultSettings, onboarded: true };
  const onlySample = reportData({ ...sample, settings, days: 14, now: new Date(NOW) });
  assert.equal(onlySample.sample, true);
  assert.match(reportHtml(onlySample), /Sample data\./);
  assert.match(reportText(onlySample), /SAMPLE DATA/);
  const mixed = reportData({
    meals: sample.meals,
    readings: [...sample.readings, reading('mine', 123, 30)],
    doses: sample.doses,
    settings,
    days: 14,
    now: new Date(NOW),
  });
  assert.equal(mixed.sample, false);
  assert.deepEqual(
    mixed.readings.map((r) => r.id),
    ['mine'],
  );
  assert.doesNotMatch(reportHtml(mixed), /Sample data\./);
});

test('quarter portions read as fractions, like halves do', () => {
  assert.equal(quantityText(1.25), '1¼');
  assert.equal(quantityText(0.75), '¾');
  assert.equal(quantityText(1.5), '1½');
  assert.equal(quantityText(2), '2');
  assert.equal(quantityText(1.3), '1.3');
});
