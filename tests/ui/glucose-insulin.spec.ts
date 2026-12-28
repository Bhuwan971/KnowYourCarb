import type { Page } from '@playwright/test';
import {
  dose,
  expect,
  figure,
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

const logGlucose = (page: Page) =>
  page.getByRole('button', { name: 'Log glucose', exact: true }).first();
const logInsulin = (page: Page) => page.getByRole('button', { name: 'Log insulin', exact: true });
const save = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const today = (page: Page) => page.getByRole('heading', { name: 'Good afternoon, Sam' });

// The three figures under the chart on Today.
const insulinActive = (page: Page) => figure(page, 'Insulin').filter({ hasText: 'still active' });
const inRangeToday = (page: Page) => figure(page, 'In range').filter({ hasText: /checks?$/ });

test.describe('glucose', () => {
  test('a reading in range is saved and shows on Today', async ({ page }) => {
    await seed(page);
    await page.goto('/');
    await logGlucose(page).click();

    await expect(page.getByRole('heading', { name: 'Log glucose' })).toBeVisible();
    const value = page.getByRole('textbox', { name: 'Glucose in mg/dL' });
    await expect(text(page, 'Your reading')).toBeVisible();
    await value.fill('112');
    await expect(text(page, 'In range')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Before a meal', exact: true }).click();
    await page.getByRole('textbox', { name: 'Note (optional)' }).fill('Felt fine');
    await save(page, 'Save reading');

    await expect(toast(page, 'Reading saved.')).toBeVisible();
    await expect(today(page)).toBeVisible();
    await expect(text(page, '1 entry')).toBeVisible();
    const row = page.getByRole('button', { name: 'Glucose 112 mg/dL, In range, 2:30 PM' });
    await expect(row).toContainText('Before a meal');
    await expect(row).toContainText('Felt fine');
    // The headline catches up the moment Today is back on screen.
    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 112 mg/dL, In range, just now. Log a new reading',
      }),
    ).toBeVisible();
    await expect(inRangeToday(page)).toHaveText(/^In range\s*100\s*%\s*of 1 check$/);

    expect((await savedStore(page))?.readings).toMatchObject([
      { mgdl: 112, context: 'before-meal', note: 'Felt fine', source: 'manual' },
    ]);
  });

  test('a low shows what to do, and Today keeps asking for a recheck', async ({ page }) => {
    await seed(page);
    await page.goto('/');
    await logGlucose(page).click();
    const value = page.getByRole('textbox', { name: 'Glucose in mg/dL' });

    // Under 54 is treated as urgent, 54 to 69 as a low, and anything a meter can't show is refused.
    await value.fill('48');
    await expect(text(page, 'Very low')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Treat this low now');
    await value.fill('700');
    await expect(page.getByRole('alert')).toHaveText(
      'Enter a value between 20 and 600 mg/dL. Meters show LO or HI outside that.',
    );
    await expect(page.getByRole('button', { name: 'Save reading', exact: true })).toBeDisabled();

    await value.fill('62');
    await expect(text(page, 'Low')).toBeVisible();
    const guidance = page.getByRole('alert');
    await expect(guidance).toContainText('Treat the low first');
    await expect(guidance).toContainText(
      'Take about 15 g of fast-acting carbs, wait 15 minutes, then recheck.',
    );
    await save(page, 'Save reading');

    await expect(toast(page, 'Saved. Recheck in 15 minutes.')).toBeVisible();
    await expect(today(page)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Glucose 62 mg/dL, Low, 2:30 PM' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 62 mg/dL, Low, just now. Log a new reading',
      }),
    ).toBeVisible();
    await expect(inRangeToday(page)).toHaveText(/^In range\s*0\s*%\s*of 1 check$/);

    const nudge = page.getByRole('alert').filter({ hasText: 'Low · 62 mg/dL' });
    await expect(nudge).toBeVisible();
    await nudge.getByRole('button', { name: 'Log a recheck' }).click();
    await expect(page.getByRole('heading', { name: 'Log glucose' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Glucose in mg/dL' }).fill('96');
    await save(page, 'Save reading');

    // Back in range: the alarm goes away.
    await expect(today(page)).toBeVisible();
    await expect(text(page, '2 entries')).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 96 mg/dL, In range, just now. Log a new reading',
      }),
    ).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Low · 62 mg/dL' })).toHaveCount(0);
  });

  test('a low that was logged a while ago turns into a reminder to recheck', async ({ page }) => {
    await seed(page, { readings: [reading(64, 20)] });
    await page.goto('/');

    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 64 mg/dL, Low, 20 min ago. Log a new reading',
      }),
    ).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Time to recheck' })).toBeVisible();
  });

  test('a reading can be backdated', async ({ page }) => {
    await seed(page);
    await page.goto('/');
    await logGlucose(page).click();
    await page.getByRole('textbox', { name: 'Glucose in mg/dL' }).fill('140');
    await page.getByRole('button', { name: '30 min ago', exact: true }).click();
    await save(page, 'Save reading');

    await expect(
      page.getByRole('button', { name: 'Glucose 140 mg/dL, In range, 2:00 PM' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 140 mg/dL, In range, 30 min ago. Log a new reading',
      }),
    ).toBeVisible();
  });

  test('a reading can be given another day and time, but not one in the future', async ({
    page,
  }) => {
    await seed(page);
    await page.goto('/');
    await logGlucose(page).click();
    await page.getByRole('textbox', { name: 'Glucose in mg/dL' }).fill('104');
    await page.getByRole('button', { name: 'Another time', exact: true }).click();
    const when = page.getByLabel('Date and time');
    await expect(when).toHaveValue('2026-03-04T14:30');

    // Tomorrow morning has not happened yet.
    await when.fill('2026-03-05T09:00');
    await expect(warning(page, 'That time hasn’t happened yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save reading', exact: true })).toBeDisabled();

    await when.fill('2026-03-03T07:45');
    await expect(warning(page, 'That time hasn’t happened yet.')).toHaveCount(0);
    await save(page, 'Save reading');
    await expect(toast(page, 'Reading saved.')).toBeVisible();

    // It belongs to yesterday, so Today stays empty and the Journal files it under Yesterday.
    await expect(today(page)).toBeVisible();
    await expect(text(page, '0 entries')).toBeVisible();
    await tab(page, 'Journal').click();
    await expect(page.getByRole('heading', { name: 'Yesterday', exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Glucose 104 mg/dL, In range, 7:45 AM' }),
    ).toBeVisible();
  });

  test('after switching to mmol/L in Settings, readings are entered and shown in mmol/L', async ({
    page,
  }) => {
    await seed(page, { readings: [reading(180, 90)] });
    await page.goto('/settings');
    await page
      .getByRole('tablist', { name: 'Glucose unit' })
      .getByRole('tab', { name: 'mmol/L' })
      .click();
    // The range follows the unit.
    await expect(page.getByRole('textbox', { name: 'In range from' })).toHaveValue('3.9');
    await expect(page.getByRole('textbox', { name: 'Up to' })).toHaveValue('10');
    await page.getByRole('button', { name: 'Save settings' }).first().click();
    await expect(toast(page, 'Settings saved.')).toBeVisible();

    await tab(page, 'Today').click();
    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 10.0 mmol/L, In range, 1 h 30 min ago. Log a new reading',
      }),
    ).toBeVisible();
    await logGlucose(page).click();
    const value = page.getByRole('textbox', { name: 'Glucose in mmol/L' });
    await value.fill('3.4');
    await expect(warning(page, 'Treat the low first')).toBeVisible();
    await value.fill('40');
    await expect(
      warning(
        page,
        'Enter a value between 1.1 and 33.3 mmol/L. Meters show LO or HI outside that.',
      ),
    ).toBeVisible();
    await value.fill('5.6');
    await expect(text(page, 'In range')).toBeVisible();
    await expect(warning(page, /Treat the low|Enter a value/)).toHaveCount(0);
    await save(page, 'Save reading');

    await expect(today(page)).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Latest glucose 5.6 mmol/L, In range, just now. Log a new reading',
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Glucose 5.6 mmol/L, In range, 2:30 PM' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Glucose 10.0 mmol/L, In range, 1:00 PM' }),
    ).toBeVisible();

    // Stored in mg/dL whatever the display unit: 5.6 × 18.0156 = 100.9.
    const stored = (await savedStore(page))!;
    expect(stored.settings.diabetes.unit).toBe('mmol');
    expect(stored.readings[0].mgdl).toBeCloseTo(100.9, 1);
  });

  test('a reading can be edited and deleted from the Journal', async ({ page }) => {
    await seed(page, {
      readings: [reading(145, 60, { context: 'after-meal' }), reading(101, 240)],
    });
    await page.goto('/journal');
    await expect(text(page, '2 entries')).toBeVisible();
    await page.getByRole('tablist', { name: 'Show' }).getByRole('tab', { name: 'Glucose' }).click();

    await page.getByRole('button', { name: 'Glucose 145 mg/dL, In range, 1:30 PM' }).click();
    await expect(page.getByRole('heading', { name: 'Edit reading' })).toBeVisible();
    const value = page.getByRole('textbox', { name: 'Glucose in mg/dL' });
    await expect(value).toHaveValue('145');
    await value.fill('190');
    await expect(text(page, 'High')).toBeVisible();
    await save(page, 'Save changes');

    await expect(toast(page, 'Reading updated.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
    const edited = page.getByRole('button', { name: 'Glucose 190 mg/dL, High, 1:30 PM' });
    await expect(edited).toBeVisible();
    await expect(page.getByRole('button', { name: /^Glucose 145/ })).toHaveCount(0);
    await expect(text(page, '2 entries')).toBeVisible();

    // Deleting takes two taps on the same button.
    await edited.click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Edit reading' })).toBeVisible();
    await page.getByRole('button', { name: 'Tap again to delete', exact: true }).click();

    await expect(toast(page, 'Reading deleted.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Glucose 190/ })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Glucose 101 mg/dL, In range, 10:30 AM' }),
    ).toBeVisible();
    await expect(text(page, '1 entry')).toBeVisible();
    expect((await savedStore(page))?.readings.map((r) => r.mgdl)).toEqual([101]);
  });
});

test.describe('insulin', () => {
  test('a mealtime dose counts as active insulin until it has worn off', async ({ page }) => {
    await seed(page);
    await page.goto('/');
    await expect(insulinActive(page)).toHaveText(/^Insulin\s*0\s*u\s*still active$/);
    await logInsulin(page).click();

    await expect(page.getByRole('heading', { name: 'Log insulin' })).toBeVisible();
    const units = page.getByRole('textbox', { name: 'Insulin units' });
    // The stepper moves by the dose step from Settings, half a unit by default.
    await page.getByRole('button', { name: 'Increase by 0.5 units' }).click();
    await page.getByRole('button', { name: 'Increase by 0.5 units' }).click();
    await page.getByRole('button', { name: 'Increase by 0.5 units' }).click();
    await page.getByRole('button', { name: 'Decrease by 0.5 units' }).click();
    await expect(units).toHaveValue('1');
    await units.fill('4');
    await page.getByRole('button', { name: 'For a meal', exact: true }).click();
    await save(page, 'Save dose');

    await expect(toast(page, '4 u logged.')).toBeVisible();
    await expect(today(page)).toBeVisible();
    await expect(insulinActive(page)).toHaveText(/^Insulin\s*4\s*u\s*still active$/);
    const row = page.getByRole('button', { name: 'Bolus insulin 4 units, 2:30 PM' });
    await expect(row).toContainText('For a meal');
    expect((await savedStore(page))?.doses).toMatchObject([
      { units: 4, kind: 'bolus', reason: 'meal' },
    ]);

    // The next dose is warned about what is still working.
    await logInsulin(page).click();
    await expect(figure(page, 'Still active')).toContainText(
      'About 4 u from earlier doses is still working (you took 4 u just now).',
    );
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(today(page)).toBeVisible();

    // Insulin is set to act for 5 hours. Once they have passed, none of the dose is left.
    await page.clock.fastForward('05:00:00');
    await expect(insulinActive(page)).toHaveText(/^Insulin\s*0\s*u\s*still active$/);
  });

  test('a long-acting dose is logged as basal and does not count as active insulin', async ({
    page,
  }) => {
    await seed(page);
    await page.goto('/');
    await logInsulin(page).click();
    await page
      .getByRole('tablist', { name: 'Kind of insulin' })
      .getByRole('tab', { name: 'Long-acting' })
      .click();
    // A basal dose is not for a meal or a correction.
    await expect(page.getByRole('button', { name: 'For a meal', exact: true })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Insulin units' }).fill('18');
    await save(page, 'Save dose');

    await expect(toast(page, '18 u logged.')).toBeVisible();
    await expect(today(page)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Basal insulin 18 units, 2:30 PM' }),
    ).toBeVisible();
    await expect(insulinActive(page)).toHaveText(/^Insulin\s*0\s*u\s*still active$/);
    expect((await savedStore(page))?.doses).toMatchObject([{ units: 18, kind: 'basal' }]);
  });

  test('a dose outside what a pen can deliver is refused, and one over the largest dose is flagged', async ({
    page,
  }) => {
    await seed(page, { settings: settings({ diabetes: { dose: { maxBolus: 10 } } }) });
    await page.goto('/insulin');
    const units = page.getByRole('textbox', { name: 'Insulin units' });

    await units.fill('120');
    await expect(page.getByRole('alert')).toHaveText('Enter a dose between 0 and 100 units.');
    await expect(page.getByRole('button', { name: 'Save dose', exact: true })).toBeDisabled();

    await units.fill('12');
    await expect(page.getByRole('alert')).toHaveText(
      'That’s above the largest single dose in your settings (10 u). Check the number before saving.',
    );
    await expect(page.getByRole('button', { name: 'Save dose', exact: true })).toBeEnabled();
  });

  test('a dose can be edited and deleted from the Journal', async ({ page }) => {
    await seed(page, {
      doses: [dose(4, 45, { reason: 'meal' }), dose(18, 16.5 * 60, { kind: 'basal' })],
    });
    await page.goto('/journal');
    await page.getByRole('tablist', { name: 'Show' }).getByRole('tab', { name: 'Insulin' }).click();
    await expect(page.getByRole('heading', { name: 'Yesterday', exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Basal insulin 18 units, 10:00 PM' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Bolus insulin 4 units, 1:45 PM' }).click();
    await expect(page.getByRole('heading', { name: 'Edit dose' })).toBeVisible();
    const units = page.getByRole('textbox', { name: 'Insulin units' });
    await expect(units).toHaveValue('4');
    await units.fill('5.5');
    await save(page, 'Save changes');

    await expect(toast(page, 'Dose updated.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
    const edited = page.getByRole('button', { name: 'Bolus insulin 5.5 units, 1:45 PM' });
    await expect(edited).toBeVisible();
    await expect(text(page, '5.5 u')).toBeVisible();

    await edited.click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Tap again to delete', exact: true }).click();

    await expect(toast(page, 'Dose deleted.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Bolus insulin/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toHaveCount(0);
    expect((await savedStore(page))?.doses).toMatchObject([{ units: 18, kind: 'basal' }]);
  });
});
