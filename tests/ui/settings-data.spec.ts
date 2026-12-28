import { readFile } from 'node:fs/promises';
import type { FileChooser, Page } from '@playwright/test';
import {
  dose,
  expect,
  figure,
  food,
  meal,
  NOW,
  RATIOS,
  reading,
  savedStore,
  seed,
  settings,
  tab,
  test,
  text,
  toast,
  warning,
} from './helpers';

// Each card that has unsaved changes in view shows the same Save button; any of them saves it all.
const saveSettings = (page: Page) => page.getByRole('button', { name: 'Save settings' }).first();
const heading = (page: Page) => page.getByRole('heading', { name: 'Settings', exact: true });

// A day with one of everything, and a basal dose the night before.
const aDay = () => ({
  meals: [
    meal('Toast', [food('Toast', 30, { portion: '2 slices' })], 120, { note: 'With butter' }),
  ],
  readings: [reading(112, 125, { context: 'before-meal' }), reading(168, 15)],
  doses: [dose(3, 122, { reason: 'meal' }), dose(18, 16.5 * 60, { kind: 'basal' })],
});

test.describe('settings', () => {
  test('changes are kept after a reload and used across the app', async ({ page }) => {
    await seed(page, { settings: settings({ diabetes: { dose: RATIOS } }), ...aDay() });
    await page.goto('/settings');
    await expect(heading(page)).toBeVisible();
    // Nothing to save until something changes.
    await expect(page.getByRole('button', { name: 'Save settings' })).toHaveCount(0);

    await page.getByRole('textbox', { name: 'What should we call you?' }).fill('Alex');
    await page.getByRole('textbox', { name: 'Daily carb reference (optional)' }).fill('180');
    await page.getByRole('switch', { name: 'Enable haptics' }).click();
    await page.getByRole('textbox', { name: 'In range from' }).fill('80');
    await page.getByRole('textbox', { name: 'Up to' }).fill('160');
    await page.getByRole('textbox', { name: 'Insulin acts for' }).fill('4');
    await page.getByRole('textbox', { name: 'Largest single dose' }).fill('12');
    await page.getByRole('button', { name: '1 u', exact: true }).click();
    await page.getByRole('textbox', { name: 'Dinner', exact: true }).fill('12');
    await page
      .getByRole('tablist', { name: 'Carbs the helper counts' })
      .getByRole('tab', { name: 'Minus fiber' })
      .click();
    await saveSettings(page).click();

    await expect(toast(page, 'Settings saved.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save settings' })).toHaveCount(0);
    const expected = {
      name: 'Alex',
      goal: 180,
      haptics: false,
      diabetes: {
        targetLow: 80,
        targetHigh: 160,
        carbBasis: 'net',
        dose: { ...RATIOS, diaHours: 4, maxBolus: 12, increment: 1, icrByMeal: { Dinner: 12 } },
      },
    };
    expect((await savedStore(page))?.settings).toMatchObject(expected);

    await page.reload();
    await expect(page.getByRole('textbox', { name: 'What should we call you?' })).toHaveValue(
      'Alex',
    );
    await expect(
      page.getByRole('textbox', { name: 'Daily carb reference (optional)' }),
    ).toHaveValue('180');
    await expect(page.getByRole('switch', { name: 'Enable haptics' })).not.toBeChecked();
    await expect(page.getByRole('textbox', { name: 'In range from' })).toHaveValue('80');
    await expect(page.getByRole('textbox', { name: 'Up to' })).toHaveValue('160');
    await expect(page.getByRole('textbox', { name: 'Insulin acts for' })).toHaveValue('4');
    await expect(page.getByRole('textbox', { name: 'Largest single dose' })).toHaveValue('12');
    await expect(page.getByRole('textbox', { name: 'Dinner', exact: true })).toHaveValue('12');
    await expect(page.getByRole('button', { name: 'Save settings' })).toHaveCount(0);
    expect((await savedStore(page))?.settings).toMatchObject(expected);

    // Today greets by the new name, counts carbs against the reference, and judges the 168 from
    // fifteen minutes ago against the new, narrower range.
    await tab(page, 'Today').click();
    await expect(page.getByRole('heading', { name: 'Good afternoon, Alex' })).toBeVisible();
    await expect(figure(page, 'Carbs').filter({ hasText: 'today' })).toHaveText(
      /^Carbs\s*30\s*\/ 180 g\s*1 meal today$/,
    );
    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 168 mg/dL, High, 15 min ago. Log a new reading',
      }),
    ).toBeVisible();
    await expect(page.getByRole('img', { name: /Target range 80 to 160 mg\/dL\.$/ })).toBeVisible();
  });

  test('a target range that makes no sense is refused with the reason', async ({ page }) => {
    await seed(page);
    await page.goto('/settings');

    await page.getByRole('textbox', { name: 'In range from' }).fill('40');
    await saveSettings(page).click();
    await expect(
      warning(page, 'The bottom of your range should be between 60 and 100 mg/dL.').first(),
    ).toBeVisible();

    await page.getByRole('textbox', { name: 'In range from' }).fill('70');
    await page.getByRole('textbox', { name: 'Up to' }).fill('300');
    await saveSettings(page).click();
    await expect(
      warning(page, 'The top of your range should be between 120 and 250 mg/dL.').first(),
    ).toBeVisible();
    await expect(toast(page, 'Settings saved.')).toHaveCount(0);
    expect((await savedStore(page))?.settings.diabetes).toMatchObject({
      targetLow: 70,
      targetHigh: 180,
    });

    // Nothing was kept from the refused attempts.
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'In range from' })).toHaveValue('70');
    await expect(page.getByRole('textbox', { name: 'Up to' })).toHaveValue('180');

    await page.getByRole('textbox', { name: 'Up to' }).fill('200');
    await saveSettings(page).click();
    await expect(toast(page, 'Settings saved.')).toBeVisible();
    expect((await savedStore(page))?.settings.diabetes).toMatchObject({
      targetLow: 70,
      targetHigh: 200,
    });
  });

  test('other values out of bounds are refused too', async ({ page }) => {
    await seed(page, { settings: settings({ diabetes: { dose: RATIOS } }) });
    await page.goto('/settings');

    await page.getByRole('textbox', { name: 'Daily carb reference (optional)' }).fill('5000');
    await saveSettings(page).click();
    await expect(
      warning(
        page,
        'Enter a daily carb reference between 1 and 2,000 g, or leave it blank.',
      ).first(),
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Daily carb reference (optional)' }).fill('');

    await page.getByRole('textbox', { name: 'Carb ratio' }).fill('0');
    await saveSettings(page).click();
    await expect(
      warning(page, 'The carb ratio should be between 1 and 150 g per unit.').first(),
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Carb ratio' }).fill('10');

    await page.getByRole('textbox', { name: 'Insulin acts for' }).fill('1');
    await saveSettings(page).click();
    await expect(
      warning(page, 'Insulin action time should be between 3 and 8 hours.').first(),
    ).toBeVisible();
    expect((await savedStore(page))?.settings.diabetes.dose).toMatchObject(RATIOS);
  });

  test('switching to “just carbs” in Settings takes glucose and insulin off Today', async ({
    page,
  }) => {
    await seed(page, { settings: settings({ diabetes: { dose: RATIOS } }), ...aDay() });
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Just carbs', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Enable the dose helper' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'In range from' })).toHaveCount(0);
    await saveSettings(page).click();
    await expect(toast(page, 'Settings saved.')).toBeVisible();

    await tab(page, 'Today').click();
    await expect(text(page, 'Carbs today')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open Toast' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^(Glucose|Bolus insulin|Latest glucose) / }),
    ).toHaveCount(0);
    await expect(text(page, '1 entry')).toBeVisible();

    // The readings and doses are hidden, not deleted, and the helper is switched off with them.
    const stored = (await savedStore(page))!;
    expect(stored.settings.diabetes).toMatchObject({ mode: 'none', dose: { enabled: false } });
    expect(stored.readings).toHaveLength(2);
    expect(stored.doses).toHaveLength(2);
  });
});

test.describe('your data', () => {
  test('a backup downloads as JSON and restores into a fresh browser', async ({
    page,
    browser,
    baseURL,
    viewport,
    isMobile,
    hasTouch,
  }, testInfo) => {
    await seed(page, {
      settings: settings({ name: 'Riley', diabetes: { dose: RATIOS } }),
      ...aDay(),
    });
    await page.goto('/settings');
    await expect(text(page, /^5 entries saved on this device\./)).toBeVisible();

    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Back up everything' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^carbsy-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const file = testInfo.outputPath('carbsy-backup.json');
    await download.saveAs(file);

    const backup = JSON.parse(await readFile(file, 'utf8'));
    expect(backup).toMatchObject({
      app: 'Carbsy',
      version: 2,
      settings: { name: 'Riley', diabetes: { dose: RATIOS } },
      meals: [{ title: 'Toast', note: 'With butter', items: [{ name: 'Toast', carbs: 30 }] }],
      readings: [{ mgdl: 168 }, { mgdl: 112, context: 'before-meal' }],
      doses: [
        { units: 3, kind: 'bolus' },
        { units: 18, kind: 'basal' },
      ],
    });
    expect(Date.parse(backup.exportedAt)).toBeGreaterThanOrEqual(NOW);

    // Someone else's browser: nothing in it but a finished onboarding.
    const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch });
    try {
      const fresh = await context.newPage();
      await fresh.clock.install({ time: NOW });
      await seed(fresh, { settings: settings({ name: 'Jo' }) });
      await fresh.goto('/settings');
      await expect(text(fresh, /^0 entries saved on this device\./)).toBeVisible();
      // With nothing to back up or erase, those buttons are off.
      await expect(fresh.getByRole('button', { name: 'Back up everything' })).toBeDisabled();
      await expect(fresh.getByRole('button', { name: 'Erase all entries' })).toBeDisabled();

      const restore = async (files: Parameters<FileChooser['setFiles']>[0]) => {
        const choosing = fresh.waitForEvent('filechooser');
        await fresh.getByRole('button', { name: 'Restore a backup' }).click();
        await (await choosing).setFiles(files);
      };
      // The bytes that were downloaded are handed over, not the path to them: the browser cannot
      // open a path longer than Windows allows, and test output folders in a deep checkout are.
      const downloaded = {
        name: download.suggestedFilename(),
        mimeType: 'application/json',
        buffer: await readFile(file),
      };
      // Into an empty journal the settings come back too, as after a reinstall.
      await restore(downloaded);
      await expect(toast(fresh, 'Added 5 entries and your settings.')).toBeVisible();
      await expect(text(fresh, /^5 entries saved on this device\./)).toBeVisible();
      await expect(fresh.getByRole('textbox', { name: 'What should we call you?' })).toHaveValue(
        'Riley',
      );
      await expect(fresh.getByRole('switch', { name: 'Enable the dose helper' })).toBeChecked();
      await expect(fresh.getByRole('textbox', { name: 'Carb ratio' })).toHaveValue('10');

      // Restoring the same file again adds nothing.
      await restore(downloaded);
      await expect(toast(fresh, 'Everything in that backup is already here.')).toBeVisible();
      await expect(text(fresh, /^5 entries saved on this device\./)).toBeVisible();

      // And a file from somewhere else is turned away.
      await restore({
        name: 'notes.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{"shopping":["oats","milk"]}'),
      });
      await expect(toast(fresh, 'That file isn’t a Carbsy backup.')).toBeVisible();

      await tab(fresh, 'Journal').click();
      await expect(text(fresh, '5 entries')).toBeVisible();
      await expect(fresh.getByRole('button', { name: 'Open Toast' })).toContainText('12:30 PM');
      await expect(
        fresh.getByRole('button', { name: 'Glucose 168 mg/dL, In range, 2:15 PM' }),
      ).toBeVisible();
      await expect(
        fresh.getByRole('button', { name: 'Glucose 112 mg/dL, In range, 12:25 PM' }),
      ).toBeVisible();
      await expect(
        fresh.getByRole('button', { name: 'Bolus insulin 3 units, 12:28 PM' }),
      ).toBeVisible();
      await expect(
        fresh.getByRole('button', { name: 'Basal insulin 18 units, 10:00 PM' }),
      ).toBeVisible();

      const restored = (await savedStore(fresh))!;
      expect(restored.meals).toEqual(backup.meals);
      expect(restored.readings).toEqual(backup.readings);
      expect(restored.doses).toEqual(backup.doses);
      expect(restored.settings).toMatchObject({
        name: 'Riley',
        onboarded: true,
        diabetes: { dose: RATIOS },
      });
    } finally {
      await context.close();
    }
  });

  test('restoring into a journal that is in use adds entries but leaves its settings alone', async ({
    page,
  }) => {
    const backup = {
      app: 'Carbsy',
      version: 2,
      exportedAt: new Date(NOW).toISOString(),
      settings: settings({ name: 'Riley', diabetes: { unit: 'mmol', dose: RATIOS } }),
      ...aDay(),
    };
    await seed(page, { settings: settings({ name: 'Jo' }), readings: [reading(95, 40)] });
    await page.goto('/settings');
    await expect(text(page, /^1 entry saved on this device\./)).toBeVisible();

    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Restore a backup' }).click();
    await (
      await choosing
    ).setFiles({
      name: 'carbsy-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    });

    await expect(toast(page, 'Added 5 entries.')).toBeVisible();
    await expect(text(page, /^6 entries saved on this device\./)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'What should we call you?' })).toHaveValue('Jo');
    const stored = (await savedStore(page))!;
    expect(stored.readings.map((r) => r.mgdl)).toEqual([168, 95, 112]);
    expect(stored.settings).toMatchObject({
      name: 'Jo',
      diabetes: { unit: 'mgdl', dose: { enabled: false } },
    });
  });

  test('the spreadsheet export has one row per entry, oldest first', async ({ page }, testInfo) => {
    await seed(page, aDay());
    await page.goto('/settings');

    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export a spreadsheet' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^carbsy-entries-\d{4}-\d{2}-\d{2}\.csv$/);
    const file = testInfo.outputPath('carbsy-entries.csv');
    await download.saveAs(file);

    expect((await readFile(file, 'utf8')).split('\r\n')).toEqual([
      'Date,Time,Type,Value,Unit,Detail,Note',
      '2026-03-03,22:00,Basal insulin,18,units,,',
      '2026-03-04,12:25,Glucose,112,mg/dL,Before a meal,',
      '2026-03-04,12:28,Bolus insulin,3,units,meal,',
      '2026-03-04,12:30,Meal,30,g carbs,Lunch: Toast,With butter',
      '2026-03-04,14:15,Glucose,168,mg/dL,,',
    ]);
  });

  test('erasing everything takes a second tap, and keeps the settings', async ({ page }) => {
    await seed(page, { settings: settings({ name: 'Riley' }), ...aDay() });
    await page.goto('/settings');
    const erase = page.getByRole('button', { name: 'Erase all entries' });
    const confirm = page.getByRole('button', { name: 'Tap again to erase everything' });

    // One tap only arms the button, and it stands down again after four seconds.
    await erase.click();
    await expect(confirm).toBeVisible();
    await expect(text(page, /^5 entries saved on this device\./)).toBeVisible();
    expect((await savedStore(page))?.readings).toHaveLength(2);
    await page.clock.fastForward(4_000);
    await expect(erase).toBeVisible();
    await expect(confirm).toHaveCount(0);
    expect((await savedStore(page))?.readings).toHaveLength(2);

    await erase.click();
    await confirm.click();
    await expect(toast(page, 'All entries erased. Settings were kept.')).toBeVisible();
    await expect(text(page, /^0 entries saved on this device\./)).toBeVisible();
    await expect(erase).toBeDisabled();
    expect(await savedStore(page)).toMatchObject({
      meals: [],
      readings: [],
      doses: [],
      settings: { name: 'Riley', onboarded: true },
    });

    await tab(page, 'Journal').click();
    await expect(text(page, 'Your journal is empty')).toBeVisible();
    await page.reload();
    await expect(text(page, 'Your journal is empty')).toBeVisible();
  });

  test('sample data can be loaded and removed without touching your own entries', async ({
    page,
  }) => {
    await seed(page, aDay());
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Load two weeks of sample data' }).click();
    await expect(toast(page, 'Sample data loaded.')).toBeVisible();
    // 218 sample entries on top of the five seeded ones.
    await expect(text(page, /^223 entries saved on this device\./)).toBeVisible();

    await page.getByRole('button', { name: 'Remove sample data' }).click();
    await expect(toast(page, 'Sample data removed. Your own entries are untouched.')).toBeVisible();
    await expect(text(page, /^5 entries saved on this device\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Load two weeks of sample data' })).toBeVisible();
    const stored = (await savedStore(page))!;
    expect(stored.meals.map((m) => m.title)).toEqual(['Toast']);
    expect(stored.readings.map((r) => r.mgdl)).toEqual([168, 112]);
    expect(stored.doses.map((d) => d.units)).toEqual([3, 18]);
  });
});
