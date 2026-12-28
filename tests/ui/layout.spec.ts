import type { Page } from '@playwright/test';
import {
  expect,
  openLogSheet,
  RATIOS,
  seed,
  settings,
  sidewaysOverflow,
  tab,
  test,
  text,
  toast,
} from './helpers';

// Console messages that are known and harmless. Anything not matched here fails the walk below.
const BENIGN: RegExp[] = [
  // Not the app: the report preview is a sandboxed frame that runs no scripts, and the browser
  // says so when the test's own clock (page.clock) is injected into it. It does not appear
  // without the test clock.
  /^Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed/,
];

// A full journal, so every screen has its charts, lists and cards to lay out: the app's own two
// weeks of sample data, loaded the way a person would load it.
async function fullJournal(page: Page) {
  await seed(page, { settings: settings({ goal: 200, diabetes: { dose: RATIOS } }) });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Load two weeks of sample data' }).click();
  await expect(toast(page, 'Sample data loaded.')).toBeVisible();
}

// Every screen of the app, each reached the way a person reaches it, in one long walk. `check`
// runs once a screen has settled, with the screen's name for the failure message.
async function visitEveryScreen(page: Page, check: (screen: string) => Promise<void>) {
  const back = async (name = 'Close') => {
    await page.getByRole('button', { name, exact: true }).click();
  };
  const today = page.getByRole('heading', { name: 'Good afternoon, Sam' });

  await check('Settings');

  await tab(page, 'Today').click();
  await expect(today).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Chicken burrito bowl' })).toBeVisible();
  await check('Today');

  const sheet = await openLogSheet(page);
  await check('Log something');
  await sheet.getByRole('button', { name: 'Glucose', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Log glucose' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Glucose in mg/dL' }).fill('48');
  await expect(page.getByRole('alert').filter({ hasText: 'Treat this low now' })).toBeVisible();
  await check('Log glucose');
  await back();

  await expect(today).toBeVisible();
  await page.getByRole('button', { name: 'Log insulin', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Log insulin' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Insulin units' }).fill('20');
  await check('Log insulin');
  await back();

  await expect(today).toBeVisible();
  await (
    await openLogSheet(page)
  )
    .getByRole('button', { name: 'Search or type', exact: true })
    .click();
  await expect(text(page, 'What did you have?')).toBeVisible();
  await check('New meal, food search');
  await page.getByRole('textbox', { name: 'Search foods' }).fill('rice');
  await page.getByRole('button', { name: 'Add White rice, cooked' }).click();
  await page.getByRole('button', { name: 'Edit meal details' }).click();
  await page.getByRole('textbox', { name: 'Glucose now' }).fill('210');
  await expect(text(page, 'Works out to')).toBeVisible();
  await check('New meal, filled in');
  await back('Discard this meal');

  await expect(today).toBeVisible();
  await (
    await openLogSheet(page)
  )
    .getByRole('button', { name: 'Snap a meal', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Import a food photo' })).toBeVisible();
  await check('Camera');
  await back('Close camera');

  await expect(today).toBeVisible();
  await page.getByRole('button', { name: 'Open Chicken burrito bowl' }).click();
  await expect(page.getByRole('button', { name: 'Had this again' })).toBeVisible();
  await page.getByRole('button', { name: /^White rice, cooked.* Edit details$/ }).click();
  await check('Saved meal');
  await back('Back');

  await tab(page, 'Journal').click();
  await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Yesterday', exact: true })).toBeVisible();
  await check('Journal');
  await page.getByRole('button', { name: 'Glucose 222 mg/dL, High, 9:26 AM' }).click();
  await expect(page.getByRole('heading', { name: 'Edit reading' })).toBeVisible();
  await check('Edit reading');
  await back();
  await page.getByRole('button', { name: 'Bolus insulin 8 units, 12:36 PM' }).click();
  await expect(page.getByRole('heading', { name: 'Edit dose' })).toBeVisible();
  await check('Edit dose');
  await back();

  await tab(page, 'Trends').click();
  await expect(page.getByRole('heading', { name: 'Trends', exact: true })).toBeVisible();
  await expect(text(page, 'What meals did')).toBeVisible();
  await check('Trends');
  await page.getByRole('button', { name: 'Open the report' }).click();
  await expect(
    page
      .frameLocator('iframe[title="Report preview"]')
      .getByRole('heading', { name: 'Day by day' }),
  ).toBeVisible();
  await check('Report');
  await back('Back');

  await page.goto('/describe');
  await expect(page.getByRole('textbox', { name: 'Describe your meal' })).toBeVisible();
  await check('Describe a meal');

  await page.goto('/no-such-page');
  await expect(text(page, 'Nothing on this page')).toBeVisible();
  await check('Unknown address');
}

test('no screen is wider than the window or pushes text and buttons off its edge', async ({
  page,
}) => {
  test.slow();
  await fullJournal(page);

  await visitEveryScreen(page, async (screen) => {
    expect(await sidewaysOverflow(page), `${screen} sticks out sideways`).toEqual([]);
  });
});

test('onboarding fits the window at every step', async ({ page }) => {
  await page.goto('/');
  for (const step of ['01 / 04', '02 / 04', '03 / 04', '04 / 04']) {
    await expect(text(page, step)).toBeVisible();
    expect(await sidewaysOverflow(page), `step ${step} sticks out sideways`).toEqual([]);
    const forward = page.getByRole('button', { name: 'Continue', exact: true });
    if (step !== '04 / 04') {
      await expect(forward).toBeInViewport({ ratio: 1 });
      await forward.click();
    }
  }
  await expect(page.getByRole('button', { name: 'Start with a clean page' })).toBeInViewport({
    ratio: 1,
  });
  await expect(
    page.getByRole('button', { name: 'Look around with two weeks of sample data' }),
  ).toBeInViewport({ ratio: 1 });
});

test('the tabs and the Log button are always within reach', async ({ page }) => {
  await fullJournal(page);
  for (const name of ['Today', 'Journal', 'Trends', 'Settings'] as const) {
    await tab(page, name).click();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    for (const other of ['Today', 'Journal', 'Trends', 'Settings'] as const)
      await expect(tab(page, other)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Log something', exact: true })).toBeInViewport({
      ratio: 1,
    });
  }
});

test('a walk through every screen logs no errors', async ({ page, problems }) => {
  test.slow();
  await fullJournal(page);
  await visitEveryScreen(page, async () => {});

  const unexpected = (messages: string[]) =>
    messages.filter((message) => !BENIGN.some((known) => known.test(message)));
  expect(problems.pageErrors).toEqual([]);
  expect(unexpected(problems.consoleErrors), 'console errors').toEqual([]);
  expect(unexpected(problems.warnings), 'console warnings').toEqual([]);
});

// React Native Web ignores `accessibilityState`, so the components pass aria-* props as well.
// Without them the chosen option looks different but is never announced.
test('choices say which option is selected', async ({ page }) => {
  await seed(page, { settings: settings({ diabetes: { unit: 'mmol' } }) });
  await page.goto('/settings');

  const units = page.getByRole('tablist', { name: 'Glucose unit' });
  await expect(units.getByRole('tab', { name: 'mmol/L' })).toHaveAttribute('aria-selected', 'true');
  await expect(units.getByRole('tab', { name: 'mg/dL' })).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('button', { name: 'Type 1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Type 2', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
