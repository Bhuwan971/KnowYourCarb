// Ties meals, glucose and insulin together: what a meal did to glucose, what needs attention right
// now, and which patterns are worth raising with a care team. Observations only, never advice on
// changing ratios or doses.
import { totalCalories, totalCarbs, totalNutrient } from './model.ts';
import type { Meal, MealType, Settings } from './model.ts';
import { formatDelta, formatGlucose, unitLabel, VERY_HIGH, VERY_LOW, zoneOf } from './glucose.ts';
import type { GlucoseReading, GlucoseUnit, Targets, Zone } from './glucose.ts';
import { HYPO, formatUnits } from './insulin.ts';
import type { InsulinDose } from './insulin.ts';

const MIN = 60_000;
const time = (at: string) => Date.parse(at);

export type TimelineEvent =
  | { kind: 'meal'; at: number; meal: Meal }
  | { kind: 'glucose'; at: number; reading: GlucoseReading }
  | { kind: 'insulin'; at: number; dose: InsulinDose };

const sameDay = (a: number, b: Date) => {
  const d = new Date(a);
  return (
    d.getFullYear() === b.getFullYear() &&
    d.getMonth() === b.getMonth() &&
    d.getDate() === b.getDate()
  );
};

export function timeline(
  meals: Meal[],
  readings: GlucoseReading[],
  doses: InsulinDose[],
  day?: Date,
): TimelineEvent[] {
  const events: TimelineEvent[] = [
    ...meals
      .filter((meal) => meal.source !== 'sample')
      .map((meal) => ({ kind: 'meal' as const, at: time(meal.createdAt), meal })),
    ...readings.map((reading) => ({ kind: 'glucose' as const, at: time(reading.at), reading })),
    ...doses.map((dose) => ({ kind: 'insulin' as const, at: time(dose.at), dose })),
  ];
  return events.filter((e) => !day || sameDay(e.at, day)).sort((a, b) => b.at - a.at);
}

// ------------------------------------------------------------------------------------------------
// What a meal did
// ------------------------------------------------------------------------------------------------

export type MealImpact = {
  meal: Meal;
  carbs: number;
  before: GlucoseReading | null;
  // The reading closest to two hours after eating.
  after: GlucoseReading | null;
  // The highest reading in the four hours after eating.
  peak: GlucoseReading | null;
  rise: number | null;
  units: number | null;
};

export function mealImpact(
  meal: Meal,
  readings: GlucoseReading[],
  doses: InsulinDose[],
): MealImpact {
  const t = time(meal.createdAt);
  let before: GlucoseReading | null = null;
  let after: GlucoseReading | null = null;
  let peak: GlucoseReading | null = null;
  for (const r of readings) {
    const offset = (time(r.at) - t) / MIN;
    if (offset >= -60 && offset <= 10 && (!before || time(r.at) > time(before.at))) before = r;
    if (
      offset >= 75 &&
      offset <= 210 &&
      (!after || Math.abs(offset - 120) < Math.abs((time(after.at) - t) / MIN - 120))
    )
      after = r;
    if (offset > 15 && offset <= 240 && (!peak || r.mgdl > peak.mgdl)) peak = r;
  }
  let units = 0;
  for (const d of doses) {
    if (d.kind !== 'bolus') continue;
    const offset = (time(d.at) - t) / MIN;
    if (d.mealId === meal.id || (d.mealId === undefined && offset >= -30 && offset <= 45))
      units += d.units;
  }
  return {
    meal,
    carbs: totalCarbs(meal.items),
    before,
    after,
    peak,
    rise: before && after ? after.mgdl - before.mgdl : null,
    units: units > 0 ? Math.round(units * 100) / 100 : null,
  };
}

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(' ')
      .filter((w) => w.length > 2),
  );
// Two meals are "the same again" when their names match or most of their foods do.
export function similarMeal(a: Meal, b: Meal) {
  if (a.id === b.id) return false;
  const titleA = a.title.trim().toLowerCase();
  if (titleA && titleA === b.title.trim().toLowerCase()) return true;
  const foodsA = words(a.items.map((i) => i.name).join(' '));
  const foodsB = words(b.items.map((i) => i.name).join(' '));
  if (!foodsA.size || !foodsB.size) return false;
  let shared = 0;
  for (const w of foodsA) if (foodsB.has(w)) shared++;
  return shared / (foodsA.size + foodsB.size - shared) >= 0.6;
}

// The most recent time a similar meal was eaten with readings on both sides of it, whatever
// order `meals` arrives in.
export function lastTime(
  meal: Meal,
  meals: Meal[],
  readings: GlucoseReading[],
  doses: InsulinDose[],
): MealImpact | null {
  let best: MealImpact | null = null;
  for (const other of meals) {
    if (other.source === 'sample' || !similarMeal(meal, other)) continue;
    if (time(other.createdAt) >= time(meal.createdAt)) continue;
    if (best && time(other.createdAt) <= time(best.meal.createdAt)) continue;
    const impact = mealImpact(other, readings, doses);
    if (impact.rise !== null) best = impact;
  }
  return best;
}

// Fat and protein slow digestion; mostly-sugar meals act quickly. Useful context for timing, and
// for choosing something fast to treat a low.
export type Pace = { kind: 'slow' | 'fast'; title: string; body: string };
export function mealPace(meal: Meal): Pace | null {
  const carbs = totalCarbs(meal.items);
  const fat = totalNutrient(meal.items, 'fat');
  const protein = totalNutrient(meal.items, 'protein');
  const fiber = totalNutrient(meal.items, 'fiber');
  const sugar = totalNutrient(meal.items, 'sugar');
  const calories = totalCalories(meal.items);
  if (!Number.isFinite(carbs) || carbs < 15) return null;
  if (fat !== null && fat >= 25 && calories !== null && (fat * 9) / Math.max(calories, 1) >= 0.35)
    return {
      kind: 'slow',
      title: 'Slow burner',
      body: `With ${Math.round(fat)} g of fat, these carbs tend to arrive late. Glucose can keep climbing 3–5 hours after eating, so a later check is worth it.`,
    };
  if (fat !== null && protein !== null && fat + protein >= 60)
    return {
      kind: 'slow',
      title: 'Slow burner',
      body: 'A lot of fat and protein slows digestion. Glucose can keep climbing 3–5 hours after eating, so a later check is worth it.',
    };
  if (
    sugar !== null &&
    sugar / carbs >= 0.7 &&
    (fat ?? 0) < 5 &&
    (fiber ?? 0) < 3 &&
    (protein ?? 0) < 8
  )
    return {
      kind: 'fast',
      title: 'Fast-acting',
      body: 'Mostly sugar with little fat or fiber, so it reaches the blood quickly.',
    };
  return null;
}

// ------------------------------------------------------------------------------------------------
// What needs attention now
// ------------------------------------------------------------------------------------------------

export type Nudge = {
  id: string;
  tone: 'danger' | 'warn' | 'info' | 'good';
  title: string;
  body: string;
  action?: { label: string; target: 'glucose' | 'insulin' | 'meal' | 'trends' };
};

export function nudges({
  now = Date.now(),
  meals,
  readings,
  settings,
}: {
  now?: number;
  meals: Meal[];
  readings: GlucoseReading[];
  settings: Settings;
}): Nudge[] {
  const d = settings.diabetes;
  if (d.mode === 'none') return [];
  const unit = d.unit;
  const show = (mgdl: number) => `${formatGlucose(mgdl, unit)} ${unitLabel(unit)}`;
  const sorted = readings.filter((r) => time(r.at) <= now).sort((a, b) => time(b.at) - time(a.at));
  const last = sorted[0] ?? null;
  const age = last ? (now - time(last.at)) / MIN : Infinity;
  const result: Nudge[] = [];
  const recheck = { label: 'Log a recheck', target: 'glucose' as const };

  // A low stays on screen until a later reading replaces it: an unchecked low is not a resolved one.
  if (last && last.mgdl < HYPO && age <= 240) {
    const severe = last.mgdl < VERY_LOW;
    if (age < 15)
      result.push({
        id: `low-${last.id}`,
        tone: 'danger',
        title: severe ? `Very low · ${show(last.mgdl)}` : `Low · ${show(last.mgdl)}`,
        body: severe
          ? 'Take 15–20 g of fast-acting carbs now and recheck in 15 minutes. If you feel confused or can’t eat or drink safely, get help from someone nearby: this is what glucagon and emergency services are for.'
          : 'Take 15 g of fast-acting carbs (about 4 glucose tablets, or half a cup of juice or regular soda), then recheck in 15 minutes.',
        action: recheck,
      });
    else
      result.push({
        id: `recheck-${last.id}`,
        tone: 'danger',
        title: 'Time to recheck',
        body: `It has been ${age < 90 ? `${Math.round(age)} minutes` : `about ${Math.round(age / 60)} hours`} since your low of ${show(last.mgdl)}, with no reading since. If you are still under ${show(HYPO)}, treat again with 15 g of fast-acting carbs.`,
        action: recheck,
      });
  }

  const veryHigh = (r: GlucoseReading) => zoneOf(r.mgdl, d) === 'veryHigh';
  if (last && veryHigh(last) && age <= 180) {
    const earlier = sorted.findIndex((r) => {
      const gap = (time(last.at) - time(r.at)) / MIN;
      return gap >= 120 && gap <= 480;
    });
    // Persistent means every check in between was over the line too, not a dip and a new spike.
    if (earlier !== -1 && sorted.slice(0, earlier + 1).every(veryHigh))
      result.push({
        id: `high-${last.id}`,
        tone: 'warn',
        title: 'High for a while',
        body: `Two readings over ${show(VERY_HIGH)} a few hours apart. When highs persist, many care teams advise checking ketones and drinking water. Follow your own sick-day plan, and get medical help if you have ketones, vomiting or trouble breathing.`,
        action: { label: 'Log a reading', target: 'glucose' },
      });
  }

  // A meal about two hours ago with no check since: the most useful reading of the day.
  const real = meals.filter((m) => m.source !== 'sample');
  for (const meal of real) {
    const since = (now - time(meal.createdAt)) / MIN;
    if (since < 100 || since > 210) continue;
    if (!(totalCarbs(meal.items) >= 15)) continue;
    if (sorted.some((r) => time(r.at) > time(meal.createdAt) + 60 * MIN)) continue;
    result.push({
      id: `after-${meal.id}`,
      tone: 'info',
      title: `Two hours since ${meal.title || meal.mealType.toLowerCase()}`,
      body: 'A reading now shows how that meal landed, and teaches Carbsy what to expect next time.',
      action: { label: 'Log glucose', target: 'glucose' },
    });
    break;
  }

  const hour = new Date(now).getHours();
  const awake = hour >= 7 && hour < 23;
  // `last` rather than `readings.length`: entries dated ahead of the clock are not a last check.
  if (!result.length && awake && last && age > 6 * 60)
    result.push({
      id: 'gap',
      tone: 'info',
      title: 'No reading in a while',
      body: `Your last check was ${age >= 48 * 60 ? 'a few days' : `${Math.round(age / 60)} hours`} ago.`,
      action: { label: 'Log glucose', target: 'glucose' },
    });
  if (!result.length && hour >= 21 && age > 120 && last)
    result.push({
      id: 'bedtime',
      tone: 'info',
      title: 'Bedtime check',
      body: 'A reading before sleep is the best guard against an overnight low.',
      action: { label: 'Log glucose', target: 'glucose' },
    });

  const today = sorted.filter((r) => sameDay(time(r.at), new Date(now)));
  if (!result.length && today.length >= 3 && today.every((r) => zoneOf(r.mgdl, d) === 'inRange'))
    result.push({
      id: 'steady',
      tone: 'good',
      title: 'Steady day',
      body: `All ${today.length} of today’s readings are in your range.`,
    });
  return result.slice(0, 2);
}

// ------------------------------------------------------------------------------------------------
// Patterns over time
// ------------------------------------------------------------------------------------------------

export const dayParts = [
  { key: 'overnight', label: 'Overnight', from: 0, to: 6 },
  { key: 'morning', label: 'Morning', from: 6, to: 11 },
  { key: 'midday', label: 'Midday', from: 11, to: 16 },
  { key: 'evening', label: 'Evening', from: 16, to: 21 },
  { key: 'night', label: 'Late evening', from: 21, to: 24 },
] as const;

export type DayPartStat = {
  key: string;
  label: string;
  from: number;
  to: number;
  count: number;
  mean: number | null;
  lows: number;
  highs: number;
};
export function byDayPart(readings: GlucoseReading[], targets: Targets): DayPartStat[] {
  return dayParts.map((part) => {
    const inPart = readings.filter((r) => {
      const h = new Date(r.at).getHours();
      return h >= part.from && h < part.to;
    });
    // Counted by zone so the edges of the range agree with every other screen.
    const inZones = (...wanted: Zone[]) =>
      inPart.filter((r) => wanted.includes(zoneOf(r.mgdl, targets))).length;
    return {
      key: part.key,
      label: part.label,
      from: part.from,
      to: part.to,
      count: inPart.length,
      mean: inPart.length ? inPart.reduce((s, r) => s + r.mgdl, 0) / inPart.length : null,
      lows: inZones('veryLow', 'low'),
      highs: inZones('high', 'veryHigh'),
    };
  });
}

const when: Record<string, string> = {
  overnight: 'overnight',
  morning: 'in the morning',
  midday: 'around midday',
  evening: 'in the evening',
  night: 'late in the evening',
};

export type Pattern = { id: string; tone: 'warn' | 'info' | 'good'; title: string; body: string };

export function patterns({
  meals,
  readings,
  doses,
  targets,
  unit,
}: {
  meals: Meal[];
  readings: GlucoseReading[];
  doses: InsulinDose[];
  targets: Targets;
  unit: GlucoseUnit;
}): Pattern[] {
  const result: Pattern[] = [];
  const talk = 'If it keeps happening, it is worth raising with your care team.';
  const parts = byDayPart(readings, targets);
  const lows = parts.reduce((sum, part) => sum + part.lows, 0);
  if (lows >= 2) {
    const worst = [...parts].sort((a, b) => b.lows - a.lows)[0];
    if (worst.lows >= 2 && worst.lows / lows >= 0.5)
      result.push({
        id: 'lows',
        tone: 'warn',
        title: `Lows cluster ${when[worst.key] ?? worst.label.toLowerCase()}`,
        body: `${worst.lows} of your ${lows} low readings happened ${when[worst.key] ?? worst.label.toLowerCase()} (${worst.from}:00–${worst.to}:00). ${talk}`,
      });
  }
  const highest = parts
    .filter((p) => p.count >= 3 && p.mean !== null && p.mean > targets.targetHigh)
    .sort((a, b) => b.mean! - a.mean!)[0];
  if (highest)
    result.push({
      id: 'highs',
      tone: 'warn',
      title: `${highest.label} runs high`,
      body: `${highest.label} readings average ${formatGlucose(highest.mean!, unit)} ${unitLabel(unit)} across ${highest.count} checks, above your range. ${talk}`,
    });

  const impacts = meals
    .filter((m) => m.source !== 'sample')
    .map((m) => mealImpact(m, readings, doses))
    .filter((i) => i.rise !== null);
  const slots = new Map<MealType, number[]>();
  for (const i of impacts)
    slots.set(i.meal.mealType, [...(slots.get(i.meal.mealType) ?? []), i.rise!]);
  const averages = [...slots]
    .filter(([, rises]) => rises.length >= 2)
    .map(([slot, rises]) => ({
      slot,
      count: rises.length,
      mean: rises.reduce((s, r) => s + r, 0) / rises.length,
      // Typical size of the change in either direction, so a spike and a drop don't cancel out.
      swing: rises.reduce((s, r) => s + Math.abs(r), 0) / rises.length,
    }))
    .sort((a, b) => b.mean - a.mean);
  if (averages[0] && averages[0].mean >= 50)
    result.push({
      id: 'slot',
      tone: 'info',
      title: `${averages[0].slot} lifts you most`,
      body: `Across ${averages[0].count} ${averages[0].slot.toLowerCase()}s with readings before and after, glucose changed ${formatDelta(averages[0].mean, unit)} ${unitLabel(unit)} on average two hours later. ${talk}`,
    });
  const steady = averages.find((a) => a.swing < 30);
  if (steady)
    result.push({
      id: 'steady-slot',
      tone: 'good',
      title: `${steady.slot} is dialled in`,
      body: `Glucose two hours after ${steady.slot.toLowerCase()} lands within ${formatGlucose(30, unit)} ${unitLabel(unit)} of where it started, on average.`,
    });
  return result;
}

export function describeImpact(impact: MealImpact, unit: GlucoseUnit) {
  if (!impact.before || !impact.after || impact.rise === null) return null;
  const dose = impact.units ? ` with ${formatUnits(impact.units)} u` : '';
  return `${formatGlucose(impact.before.mgdl, unit)} → ${formatGlucose(impact.after.mgdl, unit)} ${unitLabel(unit)} (${formatDelta(impact.rise, unit)})${dose}`;
}
