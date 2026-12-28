import type { Page } from '@playwright/test';
import { expect, figure, openLogSheet, savedStore, tab, test, text, toast } from './helpers';

const next = (page: Page) => page.getByRole('button', { name: 'Continue', exact: true }).click();

test('a first visit starts with onboarding', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(text(page, '01 / 04')).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'What should we call you? (optional)' }),
  ).toBeVisible();
});

test('setting up as Type 1 with a clean page lands on an empty Today and is remembered', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'What should we call you? (optional)' }).fill('Ada');
  await next(page);

  // Type 1 is the suggested answer, and tracking glucose adds the range step.
  await expect(page.getByRole('radio', { name: 'Type 1 diabetes' })).toBeVisible();
  await page.getByRole('radio', { name: 'Type 1 diabetes' }).click();
  await next(page);
  await expect(text(page, '03 / 04')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'In range from' })).toHaveValue('70');
  await expect(page.getByRole('textbox', { name: 'Up to' })).toHaveValue('180');
  await next(page);

  await expect(text(page, 'You’re set, Ada.')).toBeVisible();
  await page.getByRole('button', { name: 'Start with a clean page' }).click();

  const today = async () => {
    await expect(page).toHaveURL(/\/$/);
    // The test clock starts at 2:30 PM.
    await expect(page.getByRole('heading', { name: 'Good afternoon, Ada' })).toBeVisible();
    await expect(text(page, 'No readings yet')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log your first reading' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log glucose', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log insulin', exact: true })).toBeVisible();
    await expect(text(page, '0 entries')).toBeVisible();
    await expect(text(page, 'A clean page.')).toBeVisible();
  };
  await today();

  expect(await savedStore(page)).toMatchObject({
    meals: [],
    readings: [],
    doses: [],
    settings: {
      name: 'Ada',
      onboarded: true,
      diabetes: { mode: 'type1', unit: 'mgdl', targetLow: 70, targetHigh: 180 },
    },
  });

  await page.reload();
  await today();
});

test('the range step refuses a range that makes no sense', async ({ page }) => {
  await page.goto('/');
  await next(page);
  await next(page);

  await page.getByRole('textbox', { name: 'In range from' }).fill('40');
  await expect(page.getByRole('alert')).toHaveText(
    'The bottom of your range should be between 60 and 100 mg/dL.',
  );
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();

  // Switching units converts what is typed and the limits in the message.
  await page
    .getByRole('tablist', { name: 'Glucose unit' })
    .getByRole('tab', { name: 'mmol/L' })
    .click();
  await expect(page.getByRole('textbox', { name: 'In range from' })).toHaveValue('2.2');
  await expect(page.getByRole('textbox', { name: 'Up to' })).toHaveValue('10');
  await expect(page.getByRole('alert')).toHaveText(
    'The bottom of your range should be between 3.3 and 5.6 mmol/L.',
  );

  await page.getByRole('textbox', { name: 'In range from' }).fill('4');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
});

test('“just counting carbs” skips the range step and hides glucose and insulin everywhere', async ({
  page,
}) => {
  await page.goto('/');
  await next(page);
  await page.getByRole('radio', { name: 'Just counting carbs' }).click();
  await expect(text(page, '02 / 03')).toBeVisible();
  await next(page);

  // No range to choose: this is already the last step.
  await expect(text(page, 'You’re set.')).toBeVisible();
  await page.getByRole('button', { name: 'Start with a clean page' }).click();

  await expect(page.getByRole('heading', { name: 'Good afternoon', exact: true })).toBeVisible();
  await expect(text(page, 'Carbs today')).toBeVisible();
  await expect(figure(page, 'Meals logged')).toHaveText(/Meals logged\s*0/);
  await expect(page.getByRole('button', { name: 'Log snap', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log search', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /glucose|insulin|reading/i })).toHaveCount(0);
  await expect(text(page, 'No readings yet')).toHaveCount(0);

  const sheet = await openLogSheet(page);
  await expect(sheet.getByRole('button', { name: 'Search or type', exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Glucose', exact: true })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Insulin', exact: true })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await tab(page, 'Journal').click();
  await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Show' })).toHaveCount(0);

  await tab(page, 'Settings').click();
  await expect(page.getByRole('button', { name: 'Just carbs', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'In range from' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Enable the dose helper' })).toHaveCount(0);

  expect((await savedStore(page))?.settings.diabetes.mode).toBe('none');
});

test('starting with sample data fills Today, the Journal and Trends', async ({ page }) => {
  await page.goto('/');
  await next(page);
  await next(page);
  await next(page);
  await page.getByRole('button', { name: 'Look around with two weeks of sample data' }).click();

  await expect(toast(page, 'Sample data loaded. Remove it any time in Settings.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Good afternoon', exact: true })).toBeVisible();

  // The sample fortnight is generated from the date, so with the clock pinned it is always the
  // same one: lunch was a burrito bowl two hours ago, with a reading just before it.
  await expect(
    page.getByRole('button', {
      name: /^Latest glucose 159 mg\/dL, In range, 1 h 5\d min ago\. Log a new reading$/,
    }),
  ).toBeVisible();
  await expect(figure(page, 'Carbs').first()).toHaveText(/^Carbs\s*123\s*g\s*2 meals today$/);
  await expect(figure(page, 'In range').filter({ hasText: 'checks' })).toHaveText(
    /^In range\s*75\s*%\s*of 4 checks$/,
  );
  await expect(text(page, '8 entries')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Chicken burrito bowl' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bolus insulin 8 units, 12:36 PM' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Glucose 222 mg/dL, High, 9:26 AM' }),
  ).toBeVisible();
  await expect(text(page, 'Two hours since Chicken burrito bowl')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Last 7 days: 80 percent of readings in range. Open trends' }),
  ).toBeVisible();

  await tab(page, 'Journal').click();
  await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
  await expect(text(page, '218 entries')).toBeVisible();
  for (const day of ['Today', 'Yesterday', 'Monday, Mar 2', 'Monday, Feb 23'])
    await expect(page.getByRole('heading', { name: day, exact: true })).toBeVisible();
  await expect(text(page, '123 g · avg 158 mg/dL · 13.5 u')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Basal insulin 18 units, 10:00 PM' }).first(),
  ).toBeVisible();
  // Ten days at a time: the first four of the fortnight wait behind a button.
  await expect(page.getByRole('heading', { name: 'Sunday, Feb 22', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show earlier days (4 more)' }).click();
  await expect(page.getByRole('heading', { name: 'Sunday, Feb 22', exact: true })).toBeVisible();

  await tab(page, 'Trends').click();
  await expect(page.getByRole('heading', { name: 'Trends', exact: true })).toBeVisible();
  await expect(figure(page, 'Readings in range')).toContainText(
    /77\s*%\s*113 readings across 14 days, between 70 and 180 mg\/dL\./,
  );
  await expect(
    page.getByRole('img', { name: 'Very low 0%, Low 4%, In range 77%, High 18%, Very high <1%' }),
  ).toBeVisible();
  for (const section of [
    'A typical day',
    'Patterns',
    'What meals did',
    'Carbs a day',
    'Insulin a day',
  ])
    await expect(text(page, section).first()).toBeVisible();

  await page.getByRole('tablist', { name: 'Period' }).getByRole('tab', { name: '7 d' }).click();
  await expect(text(page, 'Last 7 days')).toBeVisible();
  await expect(figure(page, 'Readings in range')).toContainText(
    /80\s*%\s*54 readings across 7 days/,
  );
});
