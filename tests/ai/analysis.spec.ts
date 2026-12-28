import type { Page, Route } from '@playwright/test';
import {
  expect,
  figure,
  mealTotal,
  openLogSheet,
  RATIOS,
  savedStore,
  seed,
  settings,
  test,
  text,
  toast,
  uploadPhoto,
  warning,
} from '../ui/helpers';

// This build talks to a carb service at http://localhost:3001. No test reaches a real one: every
// request to that address is answered here, and anything a test did not expect is refused and
// written down in `unexpected`.
const SERVICE = 'http://localhost:3001';
type AnalyzeCall = { image?: string; mimeType?: string; text?: string; hint?: string };
type Answer = (route: Route, call: AnalyzeCall, count: number) => Promise<unknown> | unknown;

async function carbService(page: Page, analyze: Answer, others: Record<string, Answer> = {}) {
  const calls: AnalyzeCall[] = [];
  const unexpected: string[] = [];
  await page.route(`${SERVICE}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname + url.search;
    if (url.pathname === '/analyze') {
      const call = route.request().postDataJSON() as AnalyzeCall;
      calls.push(call);
      await analyze(route, call, calls.length);
    } else if (others[path]) {
      await others[path](route, {}, 0);
    } else {
      unexpected.push(`${route.request().method()} ${path}`);
      await route.fulfill({ status: 404, json: { error: 'Not mocked in this test.' } });
    }
  });
  return { calls, unexpected };
}

// What the service says about the photo in assets/bowl.jpg. Only fields the app requires, plus
// the optional ones these tests look at: 39.4 g + 8 g = 47.4 g of carbs, likely 38 to 57 g.
const estimate = {
  title: 'Quinoa and greens',
  items: [
    {
      name: 'Cooked quinoa',
      portion: '1 cup',
      carbs: 39.4,
      calories: 222,
      portionGrams: 185,
      protein: 8.1,
      fat: 3.6,
      sugar: 1.6,
      fiber: 5.2,
      carbsRange: { min: 32, max: 47 },
    },
    {
      name: 'Vegetables',
      portion: '1 cup',
      carbs: 8,
      calories: 50,
      protein: 2,
      fat: 1,
      sugar: 3,
      fiber: 2,
      carbsRange: { min: 6, max: 10 },
    },
  ],
  uncertainty: 'Quinoa portion and dressing are approximate.',
};
const secondOpinion = {
  title: 'Brown rice bowl',
  items: [{ name: 'Brown rice', portion: '1 cup', carbs: 45, calories: 216 }],
  uncertainty: 'Rice portion is approximate.',
};
const answerWith =
  (body: unknown): Answer =>
  (route) =>
    route.fulfill({ json: body });

const scanning = (page: Page) => page.getByRole('progressbar', { name: 'Analyzing meal' });
const saveMeal = (page: Page) => page.getByRole('button', { name: 'Save meal', exact: true });
const photo = (page: Page) => page.getByRole('img', { name: 'Food photo' });
const quinoa = (page: Page, carbs = 39.4) =>
  page.getByRole('button', { name: `Cooked quinoa, ${carbs} grams of carbs. Edit details` });
const today = (page: Page) => page.getByRole('heading', { name: 'Good afternoon, Sam' });

async function describeMeal(page: Page, words: string) {
  const sheet = await openLogSheet(page);
  await sheet.getByRole('button', { name: 'Describe it', exact: true }).click();
  await page.getByRole('textbox', { name: 'Describe your meal' }).fill(words);
  await page.getByRole('button', { name: 'Work out the carbs' }).click();
}

test.describe('a photo', () => {
  test('is estimated on import, can be corrected, and is not scanned again after saving', async ({
    page,
  }) => {
    const service = await carbService(page, answerWith(estimate));
    await seed(page);
    await page.goto('/');
    await uploadPhoto(page);

    // The estimate arrives on its own: the foods, the total and how sure it is.
    await expect(text(page, 'PHOTO ESTIMATE')).toBeVisible();
    await expect(photo(page)).toBeVisible();
    await expect(text(page, '2 foods')).toBeVisible();
    await expect(text(page, 'Quinoa and greens')).toBeVisible();
    await expect(quinoa(page)).toContainText('1 cup · 185 g');
    await expect(
      page.getByRole('button', { name: 'Vegetables, 8 grams of carbs. Edit details' }),
    ).toBeVisible();
    await expect(figure(page, 'Estimated carbs')).toContainText(/≈47\.4\s*g/);
    await expect(text(page, 'likely 38–57 g')).toBeVisible();
    await expect(figure(page, 'Calories')).toHaveText(/^Calories\s*272/);
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*47\.4\s*g$/);
    expect(service.calls).toHaveLength(1);
    expect(service.calls[0].mimeType).toBe('image/jpeg');
    expect(service.calls[0].image?.length).toBeGreaterThan(1_000);

    await page.getByRole('button', { name: 'How this estimate was made' }).click();
    await expect(text(page, 'Quinoa portion and dressing are approximate.')).toBeVisible();

    // Half the quinoa was left: weighing it out again rescales its nutrition. 39.4 g × 92.5 ÷ 185
    // = 19.7 g, so the meal is 19.7 + 8 = 27.7 g.
    await quinoa(page).click();
    await page.getByRole('textbox', { name: 'Food 1 weight (g)' }).fill('92.5');
    await expect(page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' })).toHaveValue(
      '19.7',
    );
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*27\.7\s*g$/);
    await saveMeal(page).click();

    await expect(toast(page, '27.7 g carbs saved.')).toBeVisible();
    await expect(today(page)).toBeVisible();
    const row = page.getByRole('button', { name: 'Open Quinoa and greens' });
    await expect(row).toContainText('Lunch · 2 foods');
    await expect(row).toContainText(/27\.7\s*g carbs/);
    await expect(row.getByRole('img', { name: 'Food photo' })).toBeVisible();
    expect((await savedStore(page))?.meals).toMatchObject([
      { title: 'Quinoa and greens', source: 'ai', items: [{ carbs: 19.7 }, { carbs: 8 }] },
    ]);

    // Opening it again, even after a reload, shows what was saved and asks the service nothing.
    await page.reload();
    await row.click();
    await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeVisible();
    await expect(scanning(page)).toHaveCount(0);
    await expect(photo(page)).toBeVisible();
    await expect(quinoa(page, 19.7)).toBeVisible();
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*27\.7\s*g$/);
    expect(service.calls).toHaveLength(1);
    expect(service.unexpected).toEqual([]);
  });

  test('taken with the camera is estimated the same way', async ({ page }) => {
    const service = await carbService(page, answerWith(estimate));
    await seed(page);
    await page.goto('/');
    const sheet = await openLogSheet(page);
    await sheet.getByRole('button', { name: 'Snap a meal', exact: true }).click();

    // The browser is started with a stand-in camera, so there is a picture to take.
    const shutter = page.getByRole('button', { name: 'Take photo' });
    await expect(shutter).toBeEnabled({ timeout: 15_000 });
    await shutter.click();

    await expect(text(page, 'PHOTO ESTIMATE')).toBeVisible({ timeout: 15_000 });
    await expect(quinoa(page)).toBeVisible();
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*47\.4\s*g$/);
    expect(service.calls).toHaveLength(1);
    expect(service.calls[0].image?.length).toBeGreaterThan(1_000);
  });

  test('can be scanned again with a note about what was missed', async ({ page }) => {
    const service = await carbService(page, (route, _call, count) =>
      route.fulfill({ json: count === 1 ? estimate : secondOpinion }),
    );
    await seed(page);
    await page.goto('/');
    await uploadPhoto(page);
    await expect(quinoa(page)).toBeVisible();

    await page.getByRole('button', { name: 'Not quite right? Rescan with a note' }).click();
    await page
      .getByRole('textbox', { name: 'Note for the rescan' })
      .fill('That is brown rice, not quinoa');
    await page.getByRole('button', { name: 'Rescan with note' }).click();

    await expect(
      page.getByRole('button', { name: 'Brown rice, 45 grams of carbs. Edit details' }),
    ).toBeVisible();
    await expect(quinoa(page)).toHaveCount(0);
    await expect(text(page, '1 food')).toBeVisible();
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);
    expect(service.calls).toHaveLength(2);
    expect(service.calls[1].hint).toBe('That is brown rice, not quinoa');
    expect(service.calls[1].image).toBe(service.calls[0].image);
  });
});

test.describe('when the service lets you down', () => {
  test('a refused scan keeps the photo, lets you type the meal in, and can be retried', async ({
    page,
  }) => {
    const service = await carbService(page, (route, _call, count) =>
      count === 1
        ? route.fulfill({
            status: 503,
            json: { error: 'The carb service is busy. Try again shortly.' },
          })
        : route.fulfill({ json: estimate }),
    );
    await seed(page);
    await page.goto('/');
    await uploadPhoto(page);

    await expect(warning(page, 'The carb service is busy. Try again shortly.')).toBeVisible();
    await expect(scanning(page)).toHaveCount(0);
    await expect(photo(page)).toBeVisible();
    await expect(text(page, 'YOUR ESTIMATE')).toBeVisible();

    // The fields are already open for typing.
    await page.getByRole('textbox', { name: 'Food 1 name' }).fill('Grain bowl');
    await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('50');
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*50\s*g$/);
    await expect(saveMeal(page)).toBeEnabled();

    // Or the scan can be tried again, which replaces what was typed.
    await page.getByRole('button', { name: 'Retry scan' }).click();
    await expect(text(page, 'PHOTO ESTIMATE')).toBeVisible();
    await expect(quinoa(page)).toBeVisible();
    await expect(warning(page, 'The carb service is busy. Try again shortly.')).toHaveCount(0);
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*47\.4\s*g$/);
    expect(service.calls).toHaveLength(2);

    await saveMeal(page).click();
    await expect(toast(page, '47.4 g carbs saved.')).toBeVisible();
  });

  test('a meal typed in after a failed scan is saved with its photo', async ({ page }) => {
    await carbService(page, (route) => route.abort('connectionrefused'));
    await seed(page);
    await page.goto('/');
    await uploadPhoto(page);

    await expect(
      warning(
        page,
        'Couldn’t reach the Carbsy service. Try again when you’re connected, or enter the nutrition yourself.',
      ),
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Food 1 name' }).fill('Grain bowl');
    await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('50');
    await saveMeal(page).click();

    await expect(toast(page, '50 g carbs saved.')).toBeVisible();
    const row = page.getByRole('button', { name: 'Open Grain bowl' });
    await expect(row.getByRole('img', { name: 'Food photo' })).toBeVisible();
    expect((await savedStore(page))?.meals).toMatchObject([
      { title: 'Grain bowl', source: 'manual' },
    ]);
  });

  test('an answer with a figure missing is refused whole, not half-used', async ({ page }) => {
    const { calories: _calories, ...withoutCalories } = estimate.items[0];
    await carbService(
      page,
      answerWith({ ...estimate, items: [withoutCalories, estimate.items[1]] }),
    );
    await seed(page);
    await page.goto('/');
    await uploadPhoto(page);

    await expect(
      warning(page, 'The estimate was incomplete. Please try again or add your own values.'),
    ).toBeVisible();
    await expect(quinoa(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Vegetables/ })).toHaveCount(0);
    await expect(photo(page)).toBeVisible();
    await expect(saveMeal(page)).toBeDisabled();
  });

  test('cancelling a scan means a late answer cannot overwrite what you typed', async ({
    page,
  }) => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    const service = await carbService(page, async (route) => {
      await held;
      await route.fulfill({ json: estimate }).catch(() => {});
    });
    await seed(page);
    await page.goto('/');
    await uploadPhoto(page);

    await expect(scanning(page)).toBeVisible();
    await expect(text(page, 'Reading your plate…')).toBeVisible();
    await expect.poll(() => service.calls.length).toBe(1);
    await page.getByRole('button', { name: 'Cancel and review manually' }).click();
    await expect(scanning(page)).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Food 1 name' }).fill('My own bowl');
    await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('33');

    // The service answers now, too late.
    answer();
    await page.getByRole('textbox', { name: 'Food 1 portion' }).fill('1 small bowl');
    await expect(page.getByRole('textbox', { name: 'Food 1 name' })).toHaveValue('My own bowl');
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*33\s*g$/);
    await expect(text(page, 'YOUR ESTIMATE')).toBeVisible();
    await expect(quinoa(page)).toHaveCount(0);

    await saveMeal(page).click();
    await expect(toast(page, '33 g carbs saved.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open My own bowl' })).toContainText(
      /33\s*g carbs/,
    );
  });

  test('a scan that hangs says it is still working, then gives up after two minutes', async ({
    page,
  }) => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    const service = await carbService(page, async (route, _call, count) => {
      if (count === 1) await held;
      await route.fulfill({ json: estimate }).catch(() => {});
    });
    await seed(page);
    await page.goto('/');
    await uploadPhoto(page);
    await expect(scanning(page)).toBeVisible();
    await expect.poll(() => service.calls.length).toBe(1);

    // The waits are the app's own timers, moved along with the test clock instead of sat through.
    await page.clock.fastForward(20_000);
    await expect(
      text(page, 'Still working. Slower photo services can take up to a minute.'),
    ).toBeVisible();
    await page.clock.fastForward(100_000);
    await expect(
      warning(page, 'That estimate took too long. Try again, or enter the nutrition yourself.'),
    ).toBeVisible();
    await expect(scanning(page)).toHaveCount(0);
    await expect(photo(page)).toBeVisible();

    // An answer that turns up after the scan was abandoned changes nothing.
    await page.getByRole('textbox', { name: 'Food 1 name' }).fill('Typed while waiting');
    answer();
    await page.getByRole('textbox', { name: 'Food 1 portion' }).fill('1 plate');
    await expect(page.getByRole('textbox', { name: 'Food 1 name' })).toHaveValue(
      'Typed while waiting',
    );

    await page.getByRole('button', { name: 'Retry scan' }).click();
    await expect(quinoa(page)).toBeVisible();
    expect(service.calls).toHaveLength(2);
  });
});

test.describe('a described meal', () => {
  test('is worked out from the words, and the words can be edited and worked out again', async ({
    page,
  }) => {
    const service = await carbService(page, (route, _call, count) =>
      route.fulfill({ json: count === 1 ? estimate : secondOpinion }),
    );
    await seed(page);
    await page.goto('/');
    await describeMeal(page, 'a cup of quinoa with vegetables');

    await expect(text(page, 'AI ESTIMATE')).toBeVisible();
    await expect(quinoa(page)).toBeVisible();
    await expect(text(page, 'Quinoa and greens')).toBeVisible();
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*47\.4\s*g$/);
    await expect(photo(page)).toHaveCount(0);
    expect(service.calls).toEqual([{ text: 'a cup of quinoa with vegetables' }]);

    await page.getByRole('button', { name: 'Not quite right? Edit the description' }).click();
    const words = page.getByRole('textbox', { name: 'Meal description' });
    await expect(words).toHaveValue('a cup of quinoa with vegetables');
    await words.fill('a cup of brown rice');
    await page.getByRole('button', { name: 'Work it out again' }).click();

    await expect(
      page.getByRole('button', { name: 'Brown rice, 45 grams of carbs. Edit details' }),
    ).toBeVisible();
    await expect(quinoa(page)).toHaveCount(0);
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);
    expect(service.calls[1]).toEqual({ text: 'a cup of brown rice' });

    await saveMeal(page).click();
    await expect(toast(page, '45 g carbs saved.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open Brown rice bowl' })).toContainText(
      'Lunch · 1 food',
    );
    expect((await savedStore(page))?.meals).toMatchObject([
      { title: 'Brown rice bowl', source: 'ai', prompt: 'a cup of brown rice' },
    ]);
    expect(service.unexpected).toEqual([]);
  });

  test('matched by name says so, and says what it could not place', async ({ page }) => {
    await carbService(
      page,
      answerWith({ ...secondOpinion, engine: 'local', unmatched: ['lassi'], aiFailed: true }),
    );
    await seed(page);
    await page.goto('/');
    await describeMeal(page, 'a cup of brown rice and a lassi');

    await expect(text(page, 'MATCHED TO USDA')).toBeVisible();
    const notCounted = warning(page, 'Not counted: “lassi”');
    await expect(notCounted).toContainText(
      'Carbsy didn’t recognise this, so the total leaves it out. Add it below if it has carbs.',
    );
    await expect(
      text(
        page,
        'The AI estimate wasn’t available, so these foods were matched by name to USDA records instead. Check the amounts.',
      ),
    ).toBeVisible();
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);
  });

  test('that cannot be worked out can be tried again or typed in', async ({ page }) => {
    const service = await carbService(page, (route, _call, count) =>
      count === 1
        ? route.fulfill({
            status: 422,
            json: { error: 'No foods were recognised in that description.' },
          })
        : route.fulfill({ json: secondOpinion }),
    );
    await seed(page);
    await page.goto('/');
    await describeMeal(page, 'the usual');

    await expect(warning(page, 'No foods were recognised in that description.')).toBeVisible();
    await expect(saveMeal(page)).toBeDisabled();
    await page.getByRole('button', { name: 'Retry scan' }).click();
    await expect(
      page.getByRole('button', { name: 'Brown rice, 45 grams of carbs. Edit details' }),
    ).toBeVisible();
    expect(service.calls).toEqual([{ text: 'the usual' }, { text: 'the usual' }]);
  });
});

test.describe('with the dose helper on', () => {
  test('an estimated meal gets a dose worked out from the estimated carbs', async ({ page }) => {
    await carbService(page, answerWith(estimate));
    await seed(page, { settings: settings({ diabetes: { dose: RATIOS } }) });
    await page.goto('/');
    await uploadPhoto(page);
    await expect(quinoa(page)).toBeVisible();

    const working = text(page, 'From your ratios').locator('xpath=..');
    const line = (label: string) =>
      working.getByText(label, { exact: true }).locator('xpath=../..');
    // 47.4 g ÷ 10 g per unit = 4.74 u, which rounds to 4.5 u. Across the likely 38–57 g it is
    // 3.8 to 5.7 u, so 4 to 5.5 u.
    await expect(line('Carbs')).toHaveText(/^Carbs\s*47\.4 g ÷ 10 g per unit\s*4\.74 u$/);
    await expect(line('Works out to')).toHaveText(
      /^Works out to\s*4–5\.5 u across the likely carb range\s*4\.5\s*u$/,
    );
    await expect(
      warning(
        page,
        'The carb estimate is rough, so the dose could be anywhere from 4 to 5.5 u. Confirm the portions before dosing.',
      ),
    ).toBeVisible();

    // At 200 mg/dL: (200 − 100) ÷ 50 = 2 u more. 4.74 + 2 = 6.74 u, which rounds to 6.5 u.
    await page.getByRole('textbox', { name: 'Glucose now' }).fill('200');
    await expect(line('Correction')).toHaveText(/^Correction\s*200 to 100 mg\/dL\s*\+2 u$/);
    await expect(line('Works out to')).toContainText(/6\.5\s*u$/);

    // Correcting the estimate moves the dose with it: the vegetables go, leaving 39.4 g.
    // 3.94 + 2 = 5.94 u, which rounds to 6 u.
    await page.getByRole('button', { name: 'Vegetables, 8 grams of carbs. Edit details' }).click();
    await page.getByRole('button', { name: 'Remove food 2' }).click();
    await expect(line('Carbs')).toHaveText(/^Carbs\s*39\.4 g ÷ 10 g per unit\s*3\.94 u$/);
    await expect(line('Works out to')).toContainText(/6\s*u$/);
    await page.getByRole('button', { name: 'Log 6 u with this meal' }).click();
    await saveMeal(page).click();

    await expect(toast(page, '39.4 g carbs saved with 6 u.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open Quinoa and greens' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Glucose 200 mg/dL, High, 2:30 PM' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Bolus insulin 6 units, 2:30 PM' }),
    ).toBeVisible();
  });
});

test.describe('looking foods up', () => {
  test('the food search adds a food from the database with its nutrition', async ({ page }) => {
    const service = await carbService(page, answerWith(estimate), {
      '/foods/search?q=banana': answerWith({
        foods: [
          {
            id: 1105314,
            description: 'Banana, raw',
            dataset: 'fndds',
            per100g: { carbs: 23, calories: 89 },
            portions: [{ label: '1 medium', grams: 118 }],
          },
        ],
        branded: [],
      }),
    });
    await seed(page);
    await page.goto('/');
    const sheet = await openLogSheet(page);
    await sheet.getByRole('button', { name: 'Search or type', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search foods' }).fill('banana');

    // 23 g per 100 g × 118 g = 27.1 g.
    const found = page.getByRole('button', { name: 'Add Banana, raw' });
    await expect(found).toContainText('27.1 g carbs · 1 medium');
    await found.click();
    await expect(page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' })).toHaveValue(
      '27.1',
    );
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*27\.1\s*g$/);
    await expect(saveMeal(page)).toBeEnabled();
    // Typing a meal in never asks for an estimate.
    expect(service.calls).toEqual([]);
  });

  test('a typed barcode brings up the product, ready to save', async ({ page }) => {
    const service = await carbService(page, answerWith(estimate), {
      '/barcode/012345678905': answerWith({
        code: '012345678905',
        name: 'Oat bar',
        brand: 'Trail',
        source: 'usda',
        unit: 'g',
        per100g: { carbs: 60, calories: 400 },
        serving: { label: '1 bar (40 g)', grams: 40 },
        packageSize: null,
      }),
    });
    await seed(page);
    await page.goto('/');
    const sheet = await openLogSheet(page);
    await sheet.getByRole('button', { name: 'Scan a barcode', exact: true }).click();
    await page.getByRole('textbox', { name: 'Type a barcode' }).fill('012345678905');
    await page.getByRole('button', { name: 'Look up' }).click();

    // 60 g per 100 g × a 40 g bar = 24 g.
    await expect(text(page, 'FROM A LABEL')).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^Trail Oat bar, 24 grams of carbs\./ }),
    ).toBeVisible();
    await expect(mealTotal(page)).toHaveText(/^Total carbs\s*24\s*g$/);
    await saveMeal(page).click();
    await expect(toast(page, '24 g carbs saved.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open Trail Oat bar' })).toBeVisible();
    expect(service.calls).toEqual([]);
    expect(service.unexpected).toEqual([]);
  });

  test('Settings reports what the service can do', async ({ page }) => {
    await carbService(page, answerWith(estimate), {
      '/health': answerWith({ configured: true, describe: true, foods: 7793, branded: false }),
    });
    await seed(page);
    await page.goto('/settings');

    await expect(text(page, 'CONNECTED')).toBeVisible();
    await page.getByRole('button', { name: 'Check the service' }).click();
    await expect(
      warning(page, 'Photo estimates are connected: snaps and imports scan automatically.'),
    ).toContainText('USDA database: 7,793 foods ready for matching and search.');
  });
});
