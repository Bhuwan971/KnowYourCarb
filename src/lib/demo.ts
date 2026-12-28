// Two weeks of made-up Type 1 data for exploring the app before logging anything real.
// Every id starts with "demo-" so it can be removed in one step without touching real entries.
import type { FoodItem, Meal, MealType } from './model.ts';
import type { GlucoseReading, ReadingContext } from './glucose.ts';
import type { InsulinDose } from './insulin.ts';

export const DEMO_PREFIX = 'demo-';
export const isDemoId = (id: string) => id.startsWith(DEMO_PREFIX);

type Dish = { title: string; photo?: string; items: Omit<FoodItem, 'id' | 'servings'>[] };
const food = (
  name: string,
  portion: string,
  carbs: number,
  calories: number,
  protein: number,
  fat: number,
  fiber: number,
  sugar: number,
): Omit<FoodItem, 'id' | 'servings'> => ({
  name,
  portion,
  carbs,
  calories,
  protein,
  fat,
  fiber,
  sugar,
  nutritionBasis: 'reference',
  confidence: 'high',
});
const dishes: Record<MealType, Dish[]> = {
  Breakfast: [
    {
      title: 'Oatmeal with banana',
      items: [
        food('Oatmeal, cooked', '1 cup', 27, 158, 6, 3, 4, 1),
        food('Banana', '1 medium', 27, 105, 1, 0.4, 3, 14),
      ],
    },
    {
      title: 'Toast and eggs',
      photo: 'sample:toast',
      items: [
        food('Whole wheat toast', '2 slices', 26, 150, 7, 2, 4, 3),
        food('Scrambled eggs', '2 large', 2, 182, 12, 14, 0, 1),
      ],
    },
    {
      title: 'Yogurt, berries and granola',
      photo: 'sample:berries',
      items: [
        food('Greek yogurt, plain', '1 container (170 g)', 6, 100, 17, 0.7, 0, 6),
        food('Granola', '1/2 cup', 32, 240, 6, 10, 4, 12),
        food('Blueberries', '1/2 cup', 11, 42, 0.5, 0.2, 2, 7),
      ],
    },
  ],
  Lunch: [
    {
      title: 'Chicken burrito bowl',
      photo: 'sample:bowl',
      items: [
        food('White rice, cooked', '1 cup', 45, 205, 4, 0.4, 0.6, 0),
        food('Black beans', '1/2 cup', 20, 114, 8, 0.5, 7.5, 0.3),
        food('Grilled chicken', '4 oz', 0, 187, 35, 4, 0, 0),
        food('Salsa', '1/4 cup', 4, 19, 1, 0.1, 1, 3),
      ],
    },
    {
      title: 'Turkey sandwich and apple',
      items: [
        food('Turkey sandwich on wheat', '1 sandwich', 30, 320, 22, 11, 4, 5),
        food('Apple', '1 medium', 25, 95, 0.5, 0.3, 4.4, 19),
      ],
    },
    {
      title: 'Dal bhat',
      items: [
        food('White rice, cooked', '1 1/4 cups', 56, 256, 5, 0.5, 0.8, 0),
        food('Lentil curry', '1 cup', 30, 230, 13, 7, 9, 4),
        food('Vegetable curry', '1/2 cup', 9, 90, 2, 5, 3, 3),
      ],
    },
  ],
  Dinner: [
    {
      title: 'Pepperoni pizza night',
      items: [food('Pepperoni pizza', '3 slices', 99, 870, 36, 36, 6, 11)],
    },
    {
      title: 'Chicken curry, rice and naan',
      items: [
        food('Chicken curry', '1 cup', 16, 290, 26, 14, 3, 5),
        food('White rice, cooked', '1 cup', 45, 205, 4, 0.4, 0.6, 0),
        food('Naan', '1/2 piece', 22, 130, 4, 3, 1, 2),
      ],
    },
    {
      title: 'Spaghetti with meat sauce',
      items: [
        food('Spaghetti with meat sauce', '1 1/2 cups', 58, 440, 22, 13, 6, 10),
        food('Side salad with dressing', '1 bowl', 7, 110, 2, 8, 2, 3),
      ],
    },
    {
      title: 'Salmon, potatoes and greens',
      items: [
        food('Baked salmon', '5 oz', 0, 290, 31, 18, 0, 0),
        food('Roasted potatoes', '1 cup', 31, 180, 3, 6, 3, 2),
        food('Green beans', '1 cup', 8, 44, 2, 0.4, 4, 2),
      ],
    },
  ],
  Snack: [
    {
      title: 'Apple and peanut butter',
      items: [
        food('Apple', '1 medium', 25, 95, 0.5, 0.3, 4.4, 19),
        food('Peanut butter', '1 tbsp', 3.5, 95, 4, 8, 1, 1.5),
      ],
    },
    { title: 'Granola bar', items: [food('Granola bar', '1 bar', 25, 140, 2, 4, 2, 9)] },
  ],
};

// Small seeded generator so the same day always produces the same demo journal.
function mulberry(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demoData(now = Date.now(), days = 14) {
  const random = mulberry(20260);
  const spread = (center: number, width: number) => center + (random() * 2 - 1) * width;
  const clamp = (v: number) => Math.round(Math.min(330, Math.max(48, v)));
  const meals: Meal[] = [];
  const readings: GlucoseReading[] = [];
  const doses: InsulinDose[] = [];
  let n = 0;
  const id = () => `${DEMO_PREFIX}${(n++).toString(36)}`;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const at = (dayOffset: number, hour: number, minute: number) => {
    const d = new Date(start);
    d.setDate(d.getDate() - dayOffset);
    d.setHours(hour, Math.round(minute), 0, 0);
    return d.getTime();
  };
  const reading = (t: number, mgdl: number, context?: ReadingContext, mealId?: string) => {
    if (t <= now)
      readings.push({
        id: id(),
        at: new Date(t).toISOString(),
        mgdl: clamp(mgdl),
        context,
        source: 'manual',
        mealId,
      });
  };
  const riseBySlot: Record<MealType, number> = { Breakfast: 72, Lunch: 22, Dinner: 38, Snack: 18 };
  for (let day = days - 1; day >= 0; day--) {
    let level = spread(118, 22);
    if (day % 6 === 2) reading(at(day, 3, spread(20, 15)), spread(61, 4), 'overnight');
    reading(at(day, 7, spread(5, 10)), level, 'fasting');
    const plan: [MealType, number, number][] = [
      ['Breakfast', 7, 35],
      ['Lunch', 12, 40],
      ['Dinner', 19, 10],
    ];
    if (day % 3 === 1) plan.splice(2, 0, ['Snack', 16, 0]);
    for (const [slot, hour, minute] of plan) {
      const t = at(day, hour, spread(minute, 12));
      if (t > now) break;
      const options = dishes[slot];
      const dish = options[(day + (slot === 'Dinner' ? 1 : 0)) % options.length];
      const mealId = id();
      const carbs = dish.items.reduce((sum, item) => sum + item.carbs, 0);
      meals.push({
        id: mealId,
        title: dish.title,
        photo: dish.photo,
        createdAt: new Date(t).toISOString(),
        mealType: slot,
        items: dish.items.map((item) => ({ ...item, id: id(), servings: 1 })),
        note: '',
        source: 'manual',
        reviewed: true,
      });
      const pre = slot === 'Snack' ? null : level + spread(0, 8);
      if (pre !== null) reading(t - 6 * 60_000, pre, 'before-meal', mealId);
      const correction = pre !== null && pre > 150 ? (pre - 110) / 45 : 0;
      const units = Math.max(0.5, Math.round((carbs / 10 + correction) * 2) / 2);
      doses.push({
        id: id(),
        at: new Date(t - 2 * 60_000).toISOString(),
        units,
        kind: 'bolus',
        reason: correction > 0 ? 'both' : 'meal',
        mealId,
      });
      const slow = dish.title.includes('pizza') ? 45 : 0;
      const after = (pre ?? level) + spread(riseBySlot[slot] + slow, 30);
      if (slot !== 'Snack') reading(t + spread(122, 14) * 60_000, after, 'after-meal', mealId);
      level = 116 + 0.4 * (after - 116) + spread(0, 14);
    }
    if (at(day, 22, 0) <= now) {
      doses.push({
        id: id(),
        at: new Date(at(day, 22, 0)).toISOString(),
        units: 18,
        kind: 'basal',
      });
      reading(at(day, 22, spread(25, 10)), level + spread(0, 16), 'bedtime');
    }
    if (day % 5 === 3) reading(at(day, 15, spread(30, 20)), spread(64, 4), 'feeling-low');
  }
  return {
    meals,
    readings,
    doses: doses.filter((d) => Date.parse(d.at) <= now),
  };
}
