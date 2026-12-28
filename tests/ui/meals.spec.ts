import type { Page } from '@playwright/test';
import {
  expect,
  figure,
  food,
  meal,
  mealTotal,
  savedStore,
  seed,
  settings,
  startManualMeal,
  tab,
  test,
  text,
  toast,
  uploadPhoto,
} from './helpers';

// This build has no carb service, so a meal is typed in: "Enter it myself" from the food search,
// then the name, portion and carbs of each food.
async function enterFood(
  page: Page,
  index: number,
  values: { name: string; portion: string; carbs: string; calories?: string },
) {
  await page.getByRole('textbox', { name: 'Search foods' }).fill(values.name);
  await page.getByRole('button', { name: `Add Enter “${values.name}” myself` }).click();
  await expect(page.getByRole('textbox', { name: `Food ${index} name` })).toHaveValue(values.name);
  await page.getByRole('textbox', { name: `Food ${index} portion` }).fill(values.portion);
  await page.getByRole('textbox', { name: `Food ${index} carbs (g / portion)` }).fill(values.carbs);
  if (values.calories)
    await page
      .getByRole('textbox', { name: `Food ${index} calories (kcal / portion)` })
      .fill(values.calories);
}

const saveMeal = (page: Page) => page.getByRole('button', { name: 'Save meal', exact: true });
const journal = (page: Page) => page.getByRole('heading', { name: 'Journal', exact: true });

test('a meal typed in by hand: fractional portions, running total, saved to Today and the Journal', async ({
  page,
}) => {
  await seed(page);
  await page.goto('/');
  await startManualMeal(page);

  // It opens on the food search, and there is nothing to save yet.
  await expect(text(page, 'What did you have?')).toBeVisible();
  await expect(text(page, 'Add a food to see its carbs.')).toBeVisible();
  await expect(saveMeal(page)).toBeDisabled();

  await page.getByRole('textbox', { name: 'Search foods' }).fill('Toast');
  await page.getByRole('button', { name: 'Add Enter “Toast” myself' }).click();
  // A food without carbs can't be saved either.
  await expect(text(page, 'Carbs must be between 0 and 2,000 g per portion.')).toBeVisible();
  await expect(saveMeal(page)).toBeDisabled();
  await page.getByRole('textbox', { name: 'Food 1 portion' }).fill('2 slices');
  await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('30');
  await page.getByRole('textbox', { name: 'Food 1 calories (kcal / portion)' }).fill('160');
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*30\s*g$/);
  await expect(saveMeal(page)).toBeEnabled();

  // Portions move in quarters: 30 g × 1½ = 45 g, × 1¼ = 37.5 g.
  await page.getByRole('button', { name: 'More of Toast' }).click();
  await page.getByRole('button', { name: 'More of Toast' }).click();
  await expect(
    page.getByRole('button', { name: 'Toast, 45 grams of carbs. Hide details' }),
  ).toContainText('2 slices · ×1½');
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);
  await page.getByRole('button', { name: 'Less of Toast' }).click();
  await expect(
    page.getByRole('button', { name: 'Toast, 37.5 grams of carbs. Hide details' }),
  ).toBeVisible();
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*37\.5\s*g$/);

  // A second food at half a portion: 37.5 g + 27 g × ½ = 51 g.
  await page.getByRole('button', { name: 'Add another food' }).click();
  await enterFood(page, 2, { name: 'Banana', portion: '1 medium', carbs: '27', calories: '100' });
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*64\.5\s*g$/);
  await page.getByRole('button', { name: 'Less of Banana' }).click();
  await page.getByRole('button', { name: 'Less of Banana' }).click();
  await expect(
    page.getByRole('button', { name: 'Banana, 13.5 grams of carbs. Hide details' }),
  ).toContainText('1 medium · ×½');
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*51\s*g$/);
  await expect(figure(page, 'Total carbs').first()).toHaveText(/^Total carbs\s*51\s*g$/);
  // Calories follow the portions too: 160 kcal × 1¼ + 100 kcal × ½.
  await expect(figure(page, 'Calories')).toHaveText(/^Calories\s*250/);

  // Left unnamed, the meal is named after its foods.
  await expect(text(page, '2 foods')).toBeVisible();
  await expect(text(page, 'Toast and banana')).toBeVisible();
  await page.getByRole('button', { name: 'Edit meal details' }).click();
  await expect(page.getByRole('textbox', { name: 'Meal name' })).toHaveValue('');
  await page.getByRole('button', { name: 'Snack', exact: true }).click();
  await page.getByRole('button', { name: '1 h ago', exact: true }).click();
  await page.getByRole('textbox', { name: 'Note (optional)' }).fill('Shared the banana');
  await saveMeal(page).click();

  await expect(toast(page, '51 g carbs saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Good afternoon, Sam' })).toBeVisible();
  await expect(figure(page, 'Carbs').filter({ hasText: 'today' })).toHaveText(
    /^Carbs\s*51\s*g\s*1 meal today$/,
  );
  await expect(text(page, '1 entry')).toBeVisible();
  const row = page.getByRole('button', { name: 'Open Toast and banana' });
  await expect(row).toContainText('1:30 PM');
  await expect(row).toContainText('Snack · 2 foods');
  await expect(row).toContainText(/51\s*g carbs/);

  expect((await savedStore(page))?.meals).toMatchObject([
    {
      title: 'Toast and banana',
      mealType: 'Snack',
      note: 'Shared the banana',
      source: 'manual',
      items: [
        { name: 'Toast', portion: '2 slices', carbs: 30, calories: 160, servings: 1.25 },
        { name: 'Banana', portion: '1 medium', carbs: 27, calories: 100, servings: 0.5 },
      ],
    },
  ]);

  await tab(page, 'Journal').click();
  await expect(journal(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Toast and banana' })).toBeVisible();

  // The search looks inside meals: foods and notes as well as names.
  const search = page.getByRole('textbox', { name: 'Search the journal' });
  await search.fill('shared');
  await expect(page.getByRole('button', { name: 'Open Toast and banana' })).toBeVisible();
  await search.fill('pizza');
  await expect(text(page, 'Nothing matches')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Toast and banana' })).toHaveCount(0);

  // And it survives a reload.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open Toast and banana' })).toBeVisible();
});

// ¼ and ¾ once read as 0.3 and 0.8 while ½ read as a fraction.
test('quarter portions read as fractions, like halves do', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await startManualMeal(page);
  await enterFood(page, 1, { name: 'Toast', portion: '2 slices', carbs: '30' });

  await page.getByRole('button', { name: 'More of Toast' }).click();
  await expect(
    page.getByRole('button', { name: 'Toast, 37.5 grams of carbs. Hide details' }),
  ).toContainText('2 slices · ×1¼');
  await page.getByRole('button', { name: 'Less of Toast' }).click();
  await page.getByRole('button', { name: 'Less of Toast' }).click();
  await expect(
    page.getByRole('button', { name: 'Toast, 22.5 grams of carbs. Hide details' }),
  ).toContainText('2 slices · ×¾');
});

test('a meal can be given its own name, and foods eaten before are offered again', async ({
  page,
}) => {
  await seed(page, {
    meals: [meal('Breakfast', [food('Oat porridge', 32, { portion: '1 bowl' })], 26 * 60)],
  });
  await page.goto('/');
  await startManualMeal(page);

  await expect(text(page, 'Your foods')).toBeVisible();
  const again = page.getByRole('button', { name: 'Add Oat porridge' });
  await expect(again).toContainText('32 g carbs · 1 bowl');
  await again.click();
  await expect(
    page.getByRole('button', { name: 'Oat porridge, 32 grams of carbs. Edit details' }),
  ).toBeVisible();
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*32\s*g$/);

  await page.getByRole('button', { name: 'Edit meal details' }).click();
  await page.getByRole('textbox', { name: 'Meal name' }).fill('Second breakfast');
  await saveMeal(page).click();

  await expect(toast(page, '32 g carbs saved.')).toBeVisible();
  // 2:30 PM is lunch unless told otherwise.
  await expect(page.getByRole('button', { name: 'Open Second breakfast' })).toContainText(
    'Lunch · 1 food',
  );
});

test('closing the food search leaves a blank food to fill in, and a food can be removed', async ({
  page,
}) => {
  await seed(page);
  await page.goto('/');
  await startManualMeal(page);
  await page.getByRole('button', { name: 'Close food search' }).click();

  await page.getByRole('textbox', { name: 'Food 1 name' }).fill('Rice');
  await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('3000');
  await expect(text(page, 'Carbs must be between 0 and 2,000 g per portion.')).toBeVisible();
  await expect(saveMeal(page)).toBeDisabled();
  await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('45');
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);

  await page.getByRole('button', { name: 'Add another food' }).click();
  await enterFood(page, 2, { name: 'Dal', portion: '1 cup', carbs: '20' });
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*65\s*g$/);
  await page.getByRole('button', { name: 'Remove food 2' }).click();
  await expect(page.getByRole('button', { name: /^Dal,/ })).toHaveCount(0);
  await expect(text(page, '1 food')).toBeVisible();
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);
});

test('a photo is kept with a meal whose nutrition is typed in from the label', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await uploadPhoto(page);

  // No carb service in this build, so nothing is scanned: the numbers come from the packet.
  await expect(saveMeal(page)).toBeDisabled();
  await expect(page.getByRole('img', { name: 'Food photo' })).toBeVisible();
  await expect(text(page, 'Add nutrition from a label.')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await enterFood(page, 1, { name: 'Grain bowl', portion: '1 bowl', carbs: '52' });
  await page.getByRole('button', { name: 'Edit meal details' }).click();
  await page.getByRole('button', { name: 'From a label', exact: true }).click();
  await expect(text(page, 'FROM A LABEL')).toBeVisible();
  await saveMeal(page).click();

  await expect(toast(page, '52 g carbs saved.')).toBeVisible();
  const row = page.getByRole('button', { name: 'Open Grain bowl' });
  await expect(row.getByRole('img', { name: 'Food photo' })).toBeVisible();
  expect((await savedStore(page))?.meals).toMatchObject([{ title: 'Grain bowl', source: 'label' }]);

  // The photo is stored with the journal, so it is still there after a reload.
  await page.reload();
  await expect(row.getByRole('img', { name: 'Food photo' })).toBeVisible();
  await row.click();
  await expect(page.getByRole('img', { name: 'Food photo' })).toBeVisible();
  await expect(text(page, 'FROM A LABEL')).toBeVisible();
});

test('discarding a meal saves nothing', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await startManualMeal(page);
  await enterFood(page, 1, { name: 'Bagel', portion: '1 bagel', carbs: '48' });
  await page.getByRole('button', { name: 'Discard this meal' }).click();

  await expect(page.getByRole('heading', { name: 'Good afternoon, Sam' })).toBeVisible();
  await expect(text(page, '0 entries')).toBeVisible();
  expect((await savedStore(page))?.meals).toEqual([]);
});

test('a saved meal can be edited from the Journal', async ({ page }) => {
  await seed(page, {
    meals: [
      meal('Toast', [food('Toast', 30, { portion: '2 slices' })], 90),
      meal('Apple', [food('Apple', 19, { portion: '1 medium' })], 300, { mealType: 'Snack' }),
    ],
  });
  await page.goto('/journal');
  await expect(text(page, '49 g')).toBeVisible();
  await page.getByRole('button', { name: 'Open Toast' }).click();

  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Toast, 30 grams of carbs. Edit details' }).click();
  await page.getByRole('textbox', { name: 'Food 1 carbs (g / portion)' }).fill('36');
  await page.getByRole('button', { name: 'More of Toast' }).click();
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);
  await page.getByRole('button', { name: 'Edit meal details' }).click();
  await expect(page.getByRole('textbox', { name: 'Meal name' })).toHaveValue('Toast');
  await page.getByRole('textbox', { name: 'Meal name' }).fill('Late lunch');
  await page.getByRole('button', { name: 'Dinner', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();

  await expect(toast(page, 'Changes saved.')).toBeVisible();
  await expect(journal(page)).toBeVisible();
  const row = page.getByRole('button', { name: 'Open Late lunch' });
  // Editing a meal does not move it in time.
  await expect(row).toContainText('1:00 PM');
  await expect(row).toContainText('Dinner · 1 food');
  await expect(row).toContainText(/45\s*g carbs/);
  await expect(page.getByRole('button', { name: 'Open Toast' })).toHaveCount(0);
  await expect(text(page, '64 g')).toBeVisible();
  await expect(text(page, '2 entries')).toBeVisible();
});

test('removing a meal asks first, and “Had this again” starts a copy', async ({ page }) => {
  await seed(page, {
    meals: [meal('Chicken rice', [food('Rice', 45), food('Chicken', 0)], 24 * 60 + 30)],
  });
  await page.goto('/journal');
  await expect(page.getByRole('heading', { name: 'Yesterday', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open Chicken rice' }).click();

  await page.getByRole('button', { name: 'Had this again' }).click();
  await expect(saveMeal(page)).toBeEnabled();
  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*45\s*g$/);
  await saveMeal(page).click();
  await expect(toast(page, '45 g carbs saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Good afternoon, Sam' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Chicken rice' })).toContainText('2:30 PM');

  await tab(page, 'Journal').click();
  await expect(text(page, '2 entries')).toBeVisible();
  await page.getByRole('button', { name: 'Open Chicken rice' }).last().click();
  await page.getByRole('button', { name: 'Remove meal' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: 'Yes, remove this meal' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove meal' }).click();
  await page.getByRole('button', { name: 'Yes, remove this meal' }).click();

  await expect(toast(page, 'Meal removed.')).toBeVisible();
  await expect(journal(page)).toBeVisible();
  await expect(text(page, '1 entry')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Yesterday', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open Chicken rice' })).toContainText('2:30 PM');
  expect((await savedStore(page))?.meals).toHaveLength(1);
});

test('someone who only counts carbs gets no glucose or insulin fields beside a meal', async ({
  page,
}) => {
  await seed(page, { settings: settings({ diabetes: { mode: 'none' } }) });
  await page.goto('/');
  await page.getByRole('button', { name: 'Log search', exact: true }).click();
  await enterFood(page, 1, { name: 'Pasta', portion: '1 plate', carbs: '70' });

  await expect(mealTotal(page)).toHaveText(/^Total carbs\s*70\s*g$/);
  await expect(text(page, 'Glucose & insulin')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Glucose now' })).toHaveCount(0);
  await saveMeal(page).click();

  await expect(toast(page, '70 g carbs saved.')).toBeVisible();
  await expect(figure(page, 'Meals logged')).toHaveText(/^Meals logged\s*1$/);
  await expect(figure(page, 'Per meal')).toHaveText(/^Per meal\s*70\s*g avg$/);
});
