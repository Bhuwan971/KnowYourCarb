import type { Page } from '@playwright/test';
import {
  dose,
  expect,
  figure,
  RATIOS,
  reading,
  savedStore,
  seed,
  settings,
  startManualMeal,
  tab,
  test,
  text,
  toast,
  warning,
} from './helpers';

// Every sum below uses the ratios in RATIOS: 1 u per 10 g of carbs, 1 u lowers glucose by
// 50 mg/dL, corrections aim for 100 mg/dL, doses round to 0.5 u, and no dose goes above 15 u.
const helperOn = () => settings({ diabetes: { dose: RATIOS } });

// A new meal with a single food of known carbs.
async function mealWithCarbs(page: Page, carbs: number) {
  await startManualMeal(page);
  await page.getByRole('textbox', { name: 'Search foods' }).fill('Rice');
  await page.getByRole('button', { name: 'Add Enter “Rice” myself' }).click();
  await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill(String(carbs));
  await expect(text(page, 'Glucose & insulin')).toBeVisible();
}

// The working shown beside a meal: one line per step, then the result.
const working = (page: Page) => text(page, 'From your ratios').locator('xpath=..');
const line = (page: Page, label: string) =>
  working(page).getByText(label, { exact: true }).locator('xpath=../..');
const suggestion = (page: Page) => line(page, 'Works out to');
const glucoseNow = (page: Page) => page.getByRole('textbox', { name: 'Glucose now' });
const insulinTaken = (page: Page) => page.getByRole('textbox', { name: 'Insulin taken' });

test('it is off until it is set up in Settings with your own ratios', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await mealWithCarbs(page, 60);

  // Glucose and insulin can still be written down beside the meal, but nothing is worked out.
  await expect(glucoseNow(page)).toBeVisible();
  await expect(text(page, 'From your ratios')).toHaveCount(0);
  await page.getByRole('button', { name: 'Set up the dose helper with your own ratios' }).click();

  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  const helper = page.getByRole('switch', { name: 'Enable the dose helper' });
  await expect(helper).not.toBeChecked();

  // It can't be switched on without a carb ratio.
  await helper.click();
  await page.getByRole('button', { name: 'Save settings' }).first().click();
  await expect(warning(page, 'Add your carb ratio to use the dose helper.').first()).toBeVisible();
  expect((await savedStore(page))?.settings.diabetes.dose.enabled).toBe(false);

  await page.getByRole('textbox', { name: 'Carb ratio' }).fill('10');
  await page.getByRole('textbox', { name: 'Correction factor' }).fill('50');
  await page.getByRole('textbox', { name: 'Correct down to' }).fill('100');
  await page.getByRole('button', { name: 'Save settings' }).first().click();
  await expect(toast(page, 'Settings saved.')).toBeVisible();
  expect((await savedStore(page))?.settings.diabetes.dose).toMatchObject(RATIOS);

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Enable the dose helper' })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Carb ratio' })).toHaveValue('10');
  await expect(page.getByRole('textbox', { name: 'Correction factor' })).toHaveValue('50');
  await expect(page.getByRole('textbox', { name: 'Correct down to' })).toHaveValue('100');
});

test('above target with no insulin active: carbs plus a correction, logged with the meal', async ({
  page,
}) => {
  await seed(page, { settings: helperOn() });
  await page.goto('/');
  await mealWithCarbs(page, 60);

  // Without a reading only the carbs are covered: 60 g ÷ 10 g per unit = 6 u.
  await expect(line(page, 'Carbs')).toHaveText(/^Carbs\s*60 g ÷ 10 g per unit\s*6 u$/);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*6\s*u$/);
  await expect(text(page, 'No fresh glucose reading, so this covers carbs only.')).toBeVisible();

  // At 200 mg/dL: (200 − 100) ÷ 50 = 2 u of correction. 6 + 2 = 8 u.
  await glucoseNow(page).fill('200');
  await expect(line(page, 'Carbs')).toHaveText(/^Carbs\s*60 g ÷ 10 g per unit\s*6 u$/);
  await expect(line(page, 'Correction')).toHaveText(/^Correction\s*200 to 100 mg\/dL\s*\+2 u$/);
  await expect(working(page).getByText('Insulin still active', { exact: true })).toHaveCount(0);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*8\s*u$/);

  // Nothing is logged until it is asked for.
  await expect(insulinTaken(page)).toHaveValue('');
  await page.getByRole('button', { name: 'Log 8 u with this meal' }).click();
  await expect(insulinTaken(page)).toHaveValue('8');
  await expect(page.getByRole('button', { name: /^Log .* u with this meal$/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save meal', exact: true }).click();

  await expect(toast(page, '60 g carbs saved with 8 u.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Good afternoon, Sam' })).toBeVisible();
  await expect(text(page, '3 entries')).toBeVisible();
  await expect(figure(page, 'Insulin').filter({ hasText: 'still active' })).toHaveText(
    /^Insulin\s*8\s*u\s*still active$/,
  );

  // The meal, the reading and the dose are three entries in the Journal, tied together.
  await tab(page, 'Journal').click();
  await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
  await expect(text(page, '60 g · avg 200 mg/dL · 8 u')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Rice' })).toContainText(/60\s*g carbs/);
  await expect(
    page.getByRole('button', { name: 'Glucose 200 mg/dL, High, 2:30 PM' }),
  ).toContainText('Before a meal');
  await expect(page.getByRole('button', { name: 'Bolus insulin 8 units, 2:30 PM' })).toContainText(
    'For a meal',
  );
  const stored = (await savedStore(page))!;
  const mealId = stored.meals[0].id;
  expect(stored.readings).toMatchObject([{ mgdl: 200, context: 'before-meal', mealId }]);
  expect(stored.doses).toMatchObject([{ units: 8, kind: 'bolus', reason: 'meal', mealId }]);

  // The meal remembers what happened around it.
  await page.getByRole('button', { name: 'Open Rice' }).click();
  await expect(figure(page, 'Before')).toHaveText(/^Before\s*200$/);
  await expect(figure(page, 'Insulin')).toHaveText(/^Insulin\s*8 u$/);
});

test('under target the dose is reduced, and under 70 there is no suggestion at all', async ({
  page,
}) => {
  await seed(page, { settings: helperOn() });
  await page.goto('/');
  await mealWithCarbs(page, 60);

  // At 80 mg/dL: (80 − 100) ÷ 50 = −0.4 u. 6 − 0.4 = 5.6 u, which rounds to 5.5 u.
  await glucoseNow(page).fill('80');
  await expect(line(page, 'Correction')).toHaveText(/^Correction\s*80 to 100 mg\/dL\s*−0\.4 u$/);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*5\.5\s*u$/);
  await expect(text(page, 'Glucose is under your target, so the dose is reduced.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log 5.5 u with this meal' })).toBeVisible();

  // At 65 mg/dL the low comes first.
  await glucoseNow(page).fill('65');
  await expect(
    warning(
      page,
      'Your glucose is low. Treat the low first and recheck in 15 minutes before taking insulin for food.',
    ),
  ).toBeVisible();
  await expect(text(page, 'From your ratios')).toHaveCount(0);
  await expect(text(page, 'Works out to')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Log .* u with this meal$/ })).toHaveCount(0);

  // The meal and the reading can still be saved, with no insulin.
  await page.getByRole('button', { name: 'Save meal', exact: true }).click();
  await expect(toast(page, '60 g carbs saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Glucose 65 mg/dL, Low, 2:30 PM' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Low · 65 mg/dL' })).toBeVisible();
  const stored = (await savedStore(page))!;
  expect(stored.readings).toMatchObject([{ mgdl: 65 }]);
  expect(stored.doses).toEqual([]);
});

test('a recent reading is used without retyping it, and active insulin comes off the correction', async ({
  page,
}) => {
  // A reading of 200 ten minutes ago, and 1 u taken this minute, so all of it is still active.
  await seed(page, {
    settings: helperOn(),
    readings: [reading(200, 10)],
    doses: [dose(1, 0, { reason: 'correction' })],
  });
  await page.goto('/');
  await mealWithCarbs(page, 60);

  await expect(text(page, 'Using your reading from 10 min ago.')).toBeVisible();
  await expect(text(page, '1 U ACTIVE')).toBeVisible();
  // 6 u for carbs + 2 u of correction − 1 u already working on the high = 7 u.
  await expect(line(page, 'Correction')).toHaveText(/^Correction\s*200 to 100 mg\/dL\s*\+2 u$/);
  await expect(line(page, 'Insulin still active')).toHaveText(/^Insulin still active\s*−1 u$/);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*7\s*u$/);

  // A reading older than 20 minutes is not trusted for a correction.
  await page.clock.fastForward('00:15:00');
  await expect(text(page, 'Optional. Adds a before-meal reading.')).toBeVisible();
  await expect(working(page).getByText('Correction', { exact: true })).toHaveCount(0);
});

test('a low that was never rechecked holds the suggestion back until there is a newer reading', async ({
  page,
}) => {
  await seed(page, { settings: helperOn(), readings: [reading(62, 45)] });
  await page.goto('/');
  await mealWithCarbs(page, 60);

  await expect(
    warning(
      page,
      'Your last reading was 62 mg/dL 45 min ago and nothing newer is logged. Recheck before taking insulin for food.',
    ),
  ).toBeVisible();
  await expect(text(page, 'From your ratios')).toHaveCount(0);

  // A new number settles it. At 110 mg/dL: 6 u + (110 − 100) ÷ 50 = 6.2 u, which rounds to 6 u.
  await glucoseNow(page).fill('110');
  await expect(warning(page, /Your last reading was 62/)).toHaveCount(0);
  await expect(line(page, 'Correction')).toHaveText(/^Correction\s*110 to 100 mg\/dL\s*\+0\.2 u$/);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*6\s*u$/);
});

test('a meal written down after the fact gets no suggestion, only a record of what was taken', async ({
  page,
}) => {
  await seed(page, { settings: helperOn() });
  await page.goto('/');
  await mealWithCarbs(page, 60);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*6\s*u$/);

  await page.getByRole('button', { name: 'Edit meal details' }).click();
  await page.getByRole('button', { name: '1 h ago', exact: true }).click();
  await expect(
    text(
      page,
      'This meal is being logged after the fact, so no dose is worked out for it. Enter what you took at the time; both are saved at the meal’s time.',
    ),
  ).toBeVisible();
  await expect(text(page, 'From your ratios')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Glucose before eating' }).fill('150');
  await page.getByRole('textbox', { name: 'Insulin taken then' }).fill('6');
  await page.getByRole('button', { name: 'Save meal', exact: true }).click();

  await expect(toast(page, '60 g carbs saved with 6 u.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Rice' })).toContainText('1:30 PM');
  await expect(
    page.getByRole('button', { name: 'Glucose 150 mg/dL, In range, 1:30 PM' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bolus insulin 6 units, 1:30 PM' })).toBeVisible();
});

test('changing the meal after tapping in a dose is called out', async ({ page }) => {
  await seed(page, { settings: helperOn() });
  await page.goto('/');
  await mealWithCarbs(page, 60);
  await page.getByRole('button', { name: 'Log 6 u with this meal' }).click();
  await expect(insulinTaken(page)).toHaveValue('6');

  // 80 g ÷ 10 = 8 u now, but 6 u is still what would be logged.
  await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('80');
  await expect(suggestion(page)).toHaveText(/^Works out to\s*8\s*u$/);
  await expect(
    warning(
      page,
      'You tapped in 6 u before this changed. It now works out to 8 u, and the insulin field still says 6 u.',
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Log 8 u with this meal' }).click();
  await expect(insulinTaken(page)).toHaveValue('8');
  await expect(warning(page, /You tapped in/)).toHaveCount(0);
});

test('sample data never feeds a suggestion', async ({ page }) => {
  await seed(page, { settings: helperOn() });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Load two weeks of sample data' }).click();
  await expect(toast(page, 'Sample data loaded.')).toBeVisible();
  await tab(page, 'Today').click();
  // The sample day has a reading and an 8 u bolus about two hours back.
  await expect(page.getByRole('button', { name: 'Bolus insulin 8 units, 12:36 PM' })).toBeVisible();
  await mealWithCarbs(page, 60);

  // None of it counts here: no active insulin, no borrowed reading, carbs only.
  await expect(text(page, /U ACTIVE$/)).toHaveCount(0);
  await expect(text(page, 'Optional. Adds a before-meal reading.')).toBeVisible();
  await expect(working(page).getByText('Insulin still active', { exact: true })).toHaveCount(0);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*6\s*u$/);
});

test('a suggestion never goes above the largest single dose', async ({ page }) => {
  await seed(page, { settings: helperOn() });
  await page.goto('/');
  await mealWithCarbs(page, 200);

  // 200 g ÷ 10 = 20 u, over the 15 u limit.
  await expect(line(page, 'Carbs')).toHaveText(/^Carbs\s*200 g ÷ 10 g per unit\s*20 u$/);
  await expect(suggestion(page)).toHaveText(/^Works out to\s*15\s*u$/);
  await expect(
    warning(
      page,
      'This is over your largest single dose (15 u), so it has been capped. Double-check the carbs.',
    ),
  ).toBeVisible();
});

test('a carb ratio set for one meal of the day is used for that meal only', async ({ page }) => {
  await seed(page, {
    settings: settings({ diabetes: { dose: { ...RATIOS, icrByMeal: { Lunch: 8 } } } }),
  });
  await page.goto('/settings');
  await expect(page.getByRole('textbox', { name: 'Lunch', exact: true })).toHaveValue('8');
  await tab(page, 'Today').click();
  await mealWithCarbs(page, 60);

  // 2:30 PM is lunch: 60 g ÷ 8 g per unit = 7.5 u.
  await expect(line(page, 'Carbs')).toHaveText(
    /^Carbs\s*60 g ÷ 8 g per unit · your lunch ratio\s*7\.5 u$/,
  );
  await expect(suggestion(page)).toHaveText(/^Works out to\s*7\.5\s*u$/);
  await expect(
    text(page, 'Your ratio changes by meal. This one is counted as lunch, going by the clock.'),
  ).toBeVisible();

  // Counted as dinner instead, it falls back to the everyday ratio: 60 g ÷ 10 = 6 u.
  await working(page).getByRole('button', { name: 'Dinner', exact: true }).click();
  await expect(line(page, 'Carbs')).toHaveText(
    /^Carbs\s*60 g ÷ 10 g per unit · your everyday ratio\s*6 u$/,
  );
  await expect(suggestion(page)).toHaveText(/^Works out to\s*6\s*u$/);

  // The choice is the meal's own: it is saved as dinner.
  await page.getByRole('button', { name: 'Save meal', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open Rice' })).toContainText('Dinner · 1 food');
});

test('logging insulin on its own offers the correction for a recent reading', async ({ page }) => {
  await seed(page, { settings: helperOn(), readings: [reading(200, 5)] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Log insulin', exact: true }).click();

  // (200 − 100) ÷ 50 = 2 u, with nothing active to take off.
  const card = figure(page, 'Correction from your settings');
  await expect(card).toContainText('200 mg/dL 5 min ago, target 100, less 0 u still active:');
  await expect(card).toContainText(/:\s*2 u/);
  await card.getByRole('button', { name: 'Use this' }).click();
  await expect(page.getByRole('textbox', { name: 'Insulin units' })).toHaveValue('2');
  await page.getByRole('button', { name: 'Save dose', exact: true }).click();

  await expect(toast(page, '2 u logged.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bolus insulin 2 units, 2:30 PM' })).toContainText(
    'Correction',
  );
  expect((await savedStore(page))?.doses).toMatchObject([{ units: 2, reason: 'correction' }]);
});
