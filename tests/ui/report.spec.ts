import { readFile } from 'node:fs/promises';
import type { FrameLocator, Page } from '@playwright/test';
import {
  dose,
  expect,
  food,
  meal,
  RATIOS,
  reading,
  seed,
  settings,
  sidewaysOverflow,
  test,
  text,
} from './helpers';

// Three days of entries with round numbers. Six readings: 100, 120, 140 and 160 are in range,
// 200 is high and 60 is low, so 4 of 6 (67%) are in range and the average is 780 ÷ 6 = 130.
const threeDays = () => ({
  settings: settings({ diabetes: { dose: RATIOS } }),
  readings: [
    reading(100, 30),
    reading(120, 200),
    reading(140, 1500),
    reading(160, 1700),
    reading(200, 2900),
    reading(60, 3100, { note: 'After a run' }),
  ],
  meals: [meal('Toast', [food('Toast', 30, { portion: '2 slices' })], 210)],
  doses: [dose(3, 205, { reason: 'meal' })],
});

const preview = (page: Page) => page.frameLocator('iframe[title="Report preview"]');
// A boxed figure in the report: its label, the number, and the small print under it.
const reportFigure = (frame: FrameLocator, label: string) =>
  frame.getByText(label, { exact: true }).locator('xpath=..');

async function openReport(page: Page) {
  await page.goto('/trends');
  await page.getByRole('button', { name: 'Open the report' }).click();
  await expect(page.getByRole('heading', { name: 'Report for your care team' })).toBeVisible();
}

test('the report shows the period, the figures and the tables for what was logged', async ({
  page,
}) => {
  await seed(page, threeDays());
  await openReport(page);

  await expect(page.getByRole('tablist', { name: 'Period' }).getByRole('tab')).toHaveText([
    '7 days',
    '14 days',
    '30 days',
    '90 days',
  ]);
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Save a copy' })).toBeEnabled();

  // Fourteen days by default, ending today (the test clock says March 4, 2026).
  const report = preview(page);
  await expect(
    report.getByRole('heading', { name: 'Glucose, carbs & insulin summary' }),
  ).toBeVisible();
  await expect(report.getByText('Sam · Type 1 diabetes')).toBeVisible();
  await expect(report.getByText('February 19, 2026 to March 4, 2026')).toContainText(
    '14 days · made with Carbsy',
  );

  await expect(reportFigure(report, 'Readings in range')).toHaveText(
    /^Readings in range\s*67%\s*70–180 mg\/dL$/,
  );
  await expect(reportFigure(report, 'Average glucose')).toHaveText(
    /^Average glucose\s*130\s*mg\/dL$/,
  );
  await expect(reportFigure(report, 'Carbs a day')).toHaveText(
    /^Carbs a day\s*30 g\s*1 of 14 days logged$/,
  );
  await expect(reportFigure(report, 'Insulin a day')).toHaveText(
    /^Insulin a day\s*3 u\s*bolus 3 · basal 0$/,
  );

  for (const section of [
    'Glucose ranges',
    'By time of day',
    'Meals',
    'Low readings (1)',
    'Day by day',
  ])
    await expect(report.getByRole('heading', { name: section, exact: true })).toBeVisible();
  await expect(report.getByRole('row', { name: /^In range 70–180 4 67%$/ })).toBeVisible();
  await expect(
    report.getByRole('row', { name: /^Mon, Mar 2, 10:50 AM 60 After a run$/ }),
  ).toBeVisible();
  await expect(
    report.getByRole('row', { name: /^Wed, Mar 4 2 110 100–120 – 30 g 3 u –$/ }),
  ).toBeVisible();
  await expect(report.getByRole('row', { name: 'Carb ratio 1 u per 10 g' })).toBeVisible();

  // A shorter period redraws the report: the low on Monday is still inside the last 7 days.
  await page.getByRole('tablist', { name: 'Period' }).getByRole('tab', { name: '7 days' }).click();
  await expect(report.getByText('February 26, 2026 to March 4, 2026')).toContainText(
    '7 days · made with Carbsy',
  );
  await expect(reportFigure(report, 'Carbs a day')).toHaveText(
    /^Carbs a day\s*30 g\s*1 of 7 days logged$/,
  );
  await expect(report.getByRole('row', { name: /^Thu, Feb 19/ })).toHaveCount(0);
});

test('Print prints the report itself, and “Save a copy” downloads it', async ({
  page,
}, testInfo) => {
  await seed(page, threeDays());
  await openReport(page);
  await expect(preview(page).getByRole('heading', { name: 'Day by day' })).toBeVisible();

  // Printing opens the system's print dialog, which a test can't drive. Stand in for it and count
  // the calls: the button should print the preview, not the app around it.
  await page.locator('iframe[title="Report preview"]').evaluate((frame: HTMLIFrameElement) => {
    const app = window as unknown as { printed: string[] };
    app.printed = [];
    window.print = () => app.printed.push('the app');
    frame.contentWindow!.print = () => app.printed.push('the report');
  });
  await page.getByRole('button', { name: 'Print or save as PDF' }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: string[] }).printed)).toEqual([
    'the report',
  ]);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a copy' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('carbsy-report-2026-03-04.html');
  const file = testInfo.outputPath('report.html');
  await download.saveAs(file);
  const html = await readFile(file, 'utf8');
  expect(html).toContain('<title>Carbsy report, February 19, 2026 to March 4, 2026</title>');
  expect(html).toContain('<h1>Glucose, carbs &amp; insulin summary</h1>');
  // The report runs no scripts, so it is safe to open from a download or an email.
  expect(html).not.toContain('<script');
});

test('with nothing logged the report says so', async ({ page }) => {
  await seed(page);
  await page.goto('/report');

  await expect(
    text(
      page,
      'Nothing was logged in the last 14 days, so this report is mostly blank. Try a longer period.',
    ),
  ).toBeVisible();
  await expect(preview(page).getByText('February 19, 2026 to March 4, 2026')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
});

test('the report screen fits the window', async ({ page }) => {
  // On a phone the two buttons wrap under each other rather than run off the right edge.
  await seed(page, threeDays());
  await openReport(page);
  await expect(preview(page).getByRole('heading', { name: 'Day by day' })).toBeVisible();

  expect(await sidewaysOverflow(page)).toEqual([]);
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByRole('button', { name: 'Save a copy' })).toBeInViewport({ ratio: 1 });
  // The preview is as tall as the report, so the page scrolls rather than the frame inside it.
  const scrolls = await page
    .locator('iframe[title="Report preview"]')
    .evaluate((frame: HTMLIFrameElement) => {
      const doc = frame.contentDocument!.documentElement;
      return doc.scrollHeight > frame.clientHeight + 2 || doc.scrollWidth > frame.clientWidth + 2;
    });
  expect(scrolls, 'the report scrolls inside its frame').toBe(false);
});
