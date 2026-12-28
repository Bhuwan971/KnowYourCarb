// Shared by the UI suite (tests/ui) and the analysis suite (tests/ai).
import { test as base, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { DiabetesSettings, FoodItem, Meal, Settings } from '../../src/lib/model';
import type { GlucoseReading } from '../../src/lib/glucose';
import type { DoseSettings, InsulinDose } from '../../src/lib/insulin';

export { expect };

// Where the app keeps its journal on the web (src/state/AppProvider.tsx: KEY and VERSION).
export const STORAGE_KEY = 'carbsy.journal.v1';
const STORE_VERSION = 2;

// Every test starts with the browser clock at 2:30 PM on a fixed Wednesday and lets it run from
// there. Greetings, "today", nudges, insulin on board and the sample data all depend on the time
// of day, so a suite that follows the real clock would behave differently at breakfast and at
// midnight. Seeded entries are timed relative to this moment with `minutesAgo`.
export const NOW = new Date(2026, 2, 4, 14, 30, 0).getTime();
export const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

export type Store = {
  meals: Meal[];
  readings: GlucoseReading[];
  doses: InsulinDose[];
  settings: Settings;
};
export type Problems = { pageErrors: string[]; consoleErrors: string[]; warnings: string[] };

export const test = base.extend<{ problems: Problems }>({
  page: async ({ page }, use) => {
    await page.clock.install({ time: NOW });
    await use(page);
  },
  // Collected for every test. An uncaught exception in the page fails the test that caused it;
  // console output is only judged where a test asks for it (see layout.spec.ts).
  problems: [
    async ({ page }, use) => {
      const problems: Problems = { pageErrors: [], consoleErrors: [], warnings: [] };
      page.on('pageerror', (error) => problems.pageErrors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') problems.consoleErrors.push(message.text());
        if (message.type() === 'warning') problems.warnings.push(message.text());
      });
      await use(problems);
      expect(problems.pageErrors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

// ------------------------------------------------------------------------------------------------
// Seed data
// ------------------------------------------------------------------------------------------------

type SettingsOverrides = Partial<Omit<Settings, 'diabetes'>> & {
  diabetes?: Partial<Omit<DiabetesSettings, 'dose'>> & { dose?: Partial<DoseSettings> };
};

// Someone who has finished onboarding as Type 1 with the usual range and the dose helper off.
export function settings(overrides: SettingsOverrides = {}): Settings {
  const { diabetes = {}, ...rest } = overrides;
  const { dose = {}, ...tracking } = diabetes;
  return {
    haptics: true,
    goal: null,
    name: 'Sam',
    onboarded: true,
    ...rest,
    diabetes: {
      mode: 'type1',
      unit: 'mgdl',
      targetLow: 70,
      targetHigh: 180,
      carbBasis: 'total',
      ...tracking,
      dose: {
        enabled: false,
        icr: null,
        isf: null,
        target: 110,
        diaHours: 5,
        increment: 0.5,
        maxBolus: 15,
        icrByMeal: {},
        ...dose,
      },
    },
  };
}

// Round numbers so the dose arithmetic in the specs can be checked by hand:
// 1 u covers 10 g, 1 u lowers glucose 50 mg/dL, corrections aim for 100 mg/dL,
// doses round to 0.5 u and never go above 15 u.
export const RATIOS: Partial<DoseSettings> = {
  enabled: true,
  icr: 10,
  isf: 50,
  target: 100,
  increment: 0.5,
  maxBolus: 15,
};

let counter = 0;
const nextId = (kind: string) => `seed-${kind}-${++counter}`;

export const reading = (
  mgdl: number,
  minutes: number,
  extra: Partial<GlucoseReading> = {},
): GlucoseReading => ({
  id: nextId('reading'),
  at: minutesAgo(minutes),
  mgdl,
  source: 'manual',
  ...extra,
});

export const dose = (
  units: number,
  minutes: number,
  extra: Partial<InsulinDose> = {},
): InsulinDose => ({
  id: nextId('dose'),
  at: minutesAgo(minutes),
  units,
  kind: 'bolus',
  ...extra,
});

export const food = (name: string, carbs: number, extra: Partial<FoodItem> = {}): FoodItem => ({
  id: nextId('food'),
  name,
  portion: '1 serving',
  carbs,
  servings: 1,
  ...extra,
});

export const meal = (
  title: string,
  items: FoodItem[],
  minutes: number,
  extra: Partial<Meal> = {},
): Meal => ({
  id: nextId('meal'),
  title,
  createdAt: minutesAgo(minutes),
  mealType: 'Lunch',
  items,
  note: '',
  source: 'manual',
  reviewed: true,
  ...extra,
});

const newestFirst = <T>(items: T[], at: (item: T) => string) =>
  [...items].sort((a, b) => Date.parse(at(b)) - Date.parse(at(a)));

// Puts a journal in storage before the app first loads, so a test starts where it needs to be
// instead of clicking through onboarding. Anything left out is empty; settings default to
// `settings()`. Init scripts run again on every navigation and reload, so the journal is written
// once per tab: what the app saves afterwards is what a reload reads back.
export async function seed(page: Page, store: Partial<Store> = {}) {
  const value = JSON.stringify({
    version: STORE_VERSION,
    settings: store.settings ?? settings(),
    meals: newestFirst(store.meals ?? [], (m) => m.createdAt),
    readings: newestFirst(store.readings ?? [], (r) => r.at),
    doses: newestFirst(store.doses ?? [], (d) => d.at),
  });
  await page.addInitScript(
    ([key, journal]) => {
      try {
        if (sessionStorage.getItem('carbsy.test.seeded')) return;
        localStorage.setItem(key, journal);
        sessionStorage.setItem('carbsy.test.seeded', '1');
      } catch {
        // Frames without storage (the sandboxed report preview) have nothing to seed.
      }
    },
    [STORAGE_KEY, value] as const,
  );
}

// The journal exactly as the app last saved it.
export const savedStore = (page: Page): Promise<(Store & { version: number }) | null> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), STORAGE_KEY);

// ------------------------------------------------------------------------------------------------
// Finding things
// ------------------------------------------------------------------------------------------------

// Screens underneath the current one stay in the page, hidden. Role queries skip them; text
// queries do not, so text is always matched among what is actually showing.
export const text = (page: Page | Locator, value: string | RegExp) =>
  page.getByText(value, { exact: true }).filter({ visible: true });

// The message that pops up after an action and fades a few seconds later.
export const toast = (page: Page, message: string | RegExp) =>
  page.getByRole('alert').filter({ hasText: message });

// A warning on the screen itself. Found by its words because a toast is an alert too, and one
// from the previous step may still be showing.
export const warning = toast;

export const tab = (page: Page, name: 'Today' | 'Journal' | 'Trends' | 'Settings') =>
  page.getByRole('tab', { name, exact: true });

// The "Log something" sheet: the sidebar button on wide screens, the round button on phones.
export async function openLogSheet(page: Page) {
  await page.getByRole('button', { name: 'Log something', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'Log something' })).toBeVisible();
  return sheet;
}

// Starts a meal typed in by hand from wherever the test is.
export async function startManualMeal(page: Page) {
  const sheet = await openLogSheet(page);
  await sheet.getByRole('button', { name: 'Search or type', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save meal', exact: true })).toBeVisible();
}

// Starts a meal from a photo on disk, the way "Upload a photo" does. The path is relative to the
// project root, where both suites are run from.
export async function uploadPhoto(page: Page, file = 'assets/bowl.jpg') {
  const sheet = await openLogSheet(page);
  const choosing = page.waitForEvent('filechooser');
  await sheet.getByRole('button', { name: 'Upload a photo', exact: true }).click();
  await (await choosing).setFiles(file);
}

// A figure with its caption ("Insulin · 4 u · still active", "Calories · 195 kcal"). These blocks
// carry no accessible name of their own, so they are found by a caption and read as one string.
export const figure = (page: Page | Locator, caption: string | RegExp) =>
  text(page, caption).locator('xpath=..');

// The running total beside the Save button on a meal.
export const mealTotal = (page: Page) => figure(page, 'Total carbs').last();

// ------------------------------------------------------------------------------------------------
// Layout
// ------------------------------------------------------------------------------------------------

// Everything that sticks out sideways: the document itself, any box that scrolls horizontally,
// and any control or piece of text whose edge falls outside the window. The app scrolls inside
// its own containers, so the document's width alone would miss most of it.
export function sidewaysOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const width = window.innerWidth;
    const name = (el: Element) =>
      `<${el.tagName.toLowerCase()}> "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 50)}"`;
    if (document.documentElement.scrollWidth > width)
      found.push(
        `the page is ${document.documentElement.scrollWidth}px wide in a ${width}px window`,
      );
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const style = getComputedStyle(el);
      if (/auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1)
        found.push(
          `${name(el)} scrolls sideways (${el.scrollWidth}px of content in ${el.clientWidth}px)`,
        );
      const ownText = [...el.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      const control = el.matches(
        'input, textarea, button, [role="button"], [role="tab"], [role="radio"]',
      );
      if ((ownText || control) && (box.right > width + 1 || box.left < -1))
        found.push(
          `${name(el)} spans ${Math.round(box.left)}–${Math.round(box.right)}px in a ${width}px window`,
        );
    }
    return found;
  });
}
