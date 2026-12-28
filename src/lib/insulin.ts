// Insulin doses, insulin on board and the dose helper's arithmetic.
// The helper only applies the person's own ratios, the way a pump's bolus calculator does.
// It never invents a ratio, and it refuses to suggest insulin on a low reading.
import { GLUCOSE_MAX, latestReading, LIMIT_SLACK } from './glucose.ts';
import type { GlucoseReading } from './glucose.ts';
import { isDemoId } from './demo.ts';

export type InsulinKind = 'bolus' | 'basal';
export type InsulinDose = {
  id: string;
  at: string;
  units: number;
  kind: InsulinKind;
  reason?: 'meal' | 'correction' | 'both';
  mealId?: string;
  note?: string;
};
export type MealSlot = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack';
export type DoseSettings = {
  enabled: boolean;
  // Grams of carbohydrate covered by one unit.
  icr: number | null;
  // How far one unit lowers glucose, in mg/dL.
  isf: number | null;
  // Glucose the correction aims for, in mg/dL.
  target: number;
  // Duration of insulin action in hours.
  diaHours: number;
  increment: number;
  maxBolus: number;
  icrByMeal: Partial<Record<MealSlot, number>>;
};
export const defaultDoseSettings: DoseSettings = {
  enabled: false,
  icr: null,
  isf: null,
  target: 110,
  // The curve below models rapid-acting insulin over its whole tail, which runs five to six
  // hours. A shorter time counts less insulin as active and so makes corrections larger.
  diaHours: 5,
  increment: 0.5,
  maxBolus: 15,
  icrByMeal: {},
};
export const increments = [0.05, 0.1, 0.5, 1];
export const DOSE_MAX = 100;
// No insulin is suggested under this glucose (mg/dL): treat the low first.
export const HYPO = 70;
// A reading older than this is too stale to correct from.
export const FRESH_READING_MIN = 20;

export function isDose(value: unknown): value is InsulinDose {
  const d = value as InsulinDose;
  return (
    !!d &&
    typeof d === 'object' &&
    typeof d.id === 'string' &&
    typeof d.at === 'string' &&
    !Number.isNaN(Date.parse(d.at)) &&
    typeof d.units === 'number' &&
    d.units > 0 &&
    d.units <= DOSE_MAX &&
    (d.kind === 'bolus' || d.kind === 'basal') &&
    (d.reason === undefined || ['meal', 'correction', 'both'].includes(d.reason)) &&
    (d.note === undefined || typeof d.note === 'string') &&
    (d.mealId === undefined || typeof d.mealId === 'string')
  );
}

export function validDoseSettings(s: DoseSettings): string | null {
  const between = (v: number | null, min: number, max: number) =>
    v !== null && Number.isFinite(v) && v >= min && v <= max;
  if (s.icr !== null && !between(s.icr, 1, 150))
    return 'The carb ratio should be between 1 and 150 g per unit.';
  if (s.isf !== null && !between(s.isf, 5, 400))
    return 'The correction factor should be between 5 and 400 mg/dL (0.3–22 mmol/L) per unit.';
  if (!between(s.target, 80 - LIMIT_SLACK, 180 + LIMIT_SLACK))
    return 'The correction target should be between 80 and 180 mg/dL (4.4–10 mmol/L).';
  if (!between(s.diaHours, 3, 8)) return 'Insulin action time should be between 3 and 8 hours.';
  if (!increments.includes(s.increment)) return 'Choose a dose step.';
  if (!between(s.maxBolus, 1, 50))
    return 'The largest single dose should be between 1 and 50 units.';
  for (const value of Object.values(s.icrByMeal))
    if (value !== undefined && !between(value, 1, 150))
      return 'Meal carb ratios should be between 1 and 150 g per unit.';
  if (s.enabled && s.icr === null) return 'Add your carb ratio to use the dose helper.';
  return null;
}

// Fraction of a rapid-acting dose still active after `minutes`, using the exponential curve from
// Loop/OpenAPS (peak activity at 75 minutes). 1 at injection, 0 once the action time has passed.
export function insulinRemaining(minutes: number, diaHours: number, peakMinutes = 75): number {
  // Settings are validated before they are saved; if a bad value still gets here, assume the
  // long default rather than report that nothing is active.
  const td =
    (diaHours > 0 && Number.isFinite(diaHours) ? diaHours : defaultDoseSettings.diaHours) * 60;
  // A dose timed slightly ahead of the clock has not started to wear off: all of it remains.
  if (!(minutes > 0)) return Number.isNaN(minutes) ? 0 : 1;
  if (minutes >= td) return 0;
  const tp = Math.min(peakMinutes, td / 2 - 1);
  const tau = (tp * (1 - tp / td)) / (1 - (2 * tp) / td);
  const a = (2 * tau) / td;
  const s = 1 / (1 - a + (1 + a) * Math.exp(-td / tau));
  const remaining =
    1 -
    s *
      (1 - a) *
      ((minutes ** 2 / (tau * td * (1 - a)) - minutes / tau - 1) * Math.exp(-minutes / tau) + 1);
  return Math.min(1, Math.max(0, remaining));
}

// Insulin on board from logged boluses. Basal is background insulin and is not counted.
// A bolus timed ahead of the clock (the picker allows a minute, clocks drift) counts in full:
// leaving it out would hide insulin that has almost certainly been taken.
export function insulinOnBoard(doses: InsulinDose[], diaHours: number, now = Date.now()): number {
  let total = 0;
  for (const dose of doses) {
    if (dose.kind !== 'bolus') continue;
    const minutes = (now - Date.parse(dose.at)) / 60_000;
    total += dose.units * insulinRemaining(minutes, diaHours);
  }
  return Math.round(total * 100) / 100;
}

// How long a low reading keeps the helper quiet when nothing newer has been logged.
export const LOW_HOLD_MIN = 240;
// What the dose helper may lean on right now: the person's own entries only. Sample entries never
// count, a reading is "fresh" for FRESH_READING_MIN, and a low that was never rechecked still stands.
export function doseContext(
  readings: GlucoseReading[],
  doses: InsulinDose[],
  diaHours: number,
  now = Date.now(),
) {
  const latest = latestReading(
    readings.filter((r) => !isDemoId(r.id)),
    now,
  );
  const age = latest ? (now - Date.parse(latest.at)) / 60_000 : Infinity;
  const fresh = latest && age <= FRESH_READING_MIN ? latest : null;
  const unresolvedLow =
    latest && !fresh && latest.mgdl < HYPO && age <= LOW_HOLD_MIN ? latest : null;
  const iob = insulinOnBoard(
    doses.filter((d) => !isDemoId(d.id)),
    diaHours,
    now,
  );
  return { fresh, unresolvedLow, iob };
}

export const roundDose = (units: number, increment: number) => {
  const steps = Math.round(units / increment + 1e-9);
  return Math.round(steps * increment * 100) / 100;
};
export const formatUnits = (units: number) =>
  Number.isInteger(units) ? String(units) : String(Math.round(units * 100) / 100);

export type DoseNote = { tone: 'info' | 'warn' | 'danger'; text: string };
export type DoseResult =
  | { status: 'setup'; notes: DoseNote[] }
  | { status: 'low'; notes: DoseNote[] }
  | {
      status: 'ok';
      icr: number;
      carbUnits: number;
      // (glucose − target) ÷ correction factor. Negative when glucose is under target.
      correctionUnits: number;
      // Insulin on board actually taken off the dose.
      iobUsed: number;
      exact: number;
      suggested: number;
      capped: boolean;
      // Suggested doses at the low and high end of the carb estimate.
      range: { min: number; max: number } | null;
      notes: DoseNote[];
    };

export function suggestDose({
  carbs,
  carbsRange = null,
  glucose = null,
  iob = 0,
  settings,
  mealType,
}: {
  carbs: number;
  carbsRange?: { min: number; max: number } | null;
  // A fresh reading in mg/dL, or null when there isn't one to correct from.
  glucose?: number | null;
  iob?: number;
  settings: DoseSettings;
  mealType?: MealSlot;
}): DoseResult {
  const icr = (mealType && settings.icrByMeal[mealType]) || settings.icr;
  if (!settings.enabled || !icr || validDoseSettings(settings))
    return {
      status: 'setup',
      notes: [{ tone: 'info', text: 'Add your carb ratio in Settings to use the dose helper.' }],
    };
  if (glucose !== null && glucose < HYPO)
    return {
      status: 'low',
      notes: [
        {
          tone: 'danger',
          text: 'Your glucose is low. Treat the low first and recheck in 15 minutes before taking insulin for food.',
        },
      ],
    };
  // No number to work from (a blank carb field is NaN): better no dose than "NaN u" or the cap.
  if (!Number.isFinite(carbs))
    return {
      status: 'setup',
      notes: [{ tone: 'info', text: 'Enter the carbs for this meal to see a dose.' }],
    };
  // Not a number, or past what a meter can show: nothing to correct from.
  if (glucose !== null && !(glucose <= GLUCOSE_MAX + LIMIT_SLACK)) glucose = null;
  const notes: DoseNote[] = [];
  const iobKnown = !Number.isNaN(iob);
  const active = iobKnown ? Math.max(0, iob) : 0;
  const doseFor = (grams: number) => {
    const carbUnits = Math.max(0, grams) / icr;
    let correctionUnits = 0;
    let iobUsed = 0;
    if (glucose !== null && settings.isf) {
      correctionUnits = (glucose - settings.target) / settings.isf;
      if (correctionUnits > 0) {
        // Above target: earlier insulin is already working on the high, so it comes off the
        // correction. Carbs are still covered in full.
        iobUsed = Math.min(active, correctionUnits);
      } else {
        // At or under target: be cautious and take active insulin off the whole dose.
        iobUsed = Math.min(active, Math.max(0, carbUnits + correctionUnits));
      }
    }
    const exact = Math.max(0, carbUnits + correctionUnits - iobUsed);
    return { carbUnits, correctionUnits, iobUsed, exact };
  };
  const main = doseFor(carbs);
  const capped = main.exact > settings.maxBolus;
  // Rounding must not lift the dose past the cap when the cap falls between two steps.
  const finish = (exact: number) => {
    const rounded = roundDose(Math.min(exact, settings.maxBolus), settings.increment);
    return rounded > settings.maxBolus
      ? roundDose(rounded - settings.increment, settings.increment)
      : rounded;
  };
  const suggested = finish(main.exact);
  let range: { min: number; max: number } | null = null;
  if (
    carbsRange &&
    carbsRange.max > carbsRange.min &&
    Number.isFinite(carbsRange.max - carbsRange.min)
  ) {
    const min = finish(doseFor(carbsRange.min).exact);
    const max = finish(doseFor(carbsRange.max).exact);
    if (max > min) range = { min, max };
  }
  if (glucose === null)
    notes.push({
      tone: 'info',
      text:
        active > 0.05
          ? `No fresh glucose reading, so this covers carbs only. ${formatUnits(roundDose(active, 0.1))} u is still active from earlier doses.`
          : 'No fresh glucose reading, so this covers carbs only.',
    });
  else if (!settings.isf)
    notes.push({
      tone: 'info',
      text: 'Add a correction factor in Settings to include corrections for high or low readings.',
    });
  else if (main.correctionUnits < 0)
    notes.push({
      tone: 'info',
      text: 'Glucose is under your target, so the dose is reduced.',
    });
  else if (main.correctionUnits > 0 && active - main.iobUsed > 0.05 && main.carbUnits > 0)
    // The one place the arithmetic is not obvious: say where the rest of the active insulin went.
    notes.push({
      tone: 'info',
      text: `${formatUnits(roundDose(active - main.iobUsed, 0.1))} u of your active insulin is not taken off the carbs. It is assumed to be covering what you ate earlier, the way pump calculators treat it.`,
    });
  if (!iobKnown)
    notes.push({
      tone: 'warn',
      text: 'Insulin on board couldn’t be worked out, so none has been taken off. Check your recent doses first.',
    });
  if (capped)
    notes.push({
      tone: 'warn',
      text: `This is over your largest single dose (${formatUnits(settings.maxBolus)} u), so it has been capped. Double-check the carbs.`,
    });
  if (range && range.max - range.min >= Math.max(1, suggested * 0.3))
    notes.push({
      tone: 'warn',
      text: `The carb estimate is rough, so the dose could be anywhere from ${formatUnits(range.min)} to ${formatUnits(range.max)} u. Confirm the portions before dosing.`,
    });
  return { status: 'ok', icr, ...main, suggested, capped, range, notes };
}

// Average units per day over the days that have any insulin logged. Pass `now` to leave out a
// day that is still in progress whenever there are finished days to go on: an evening basal dose
// not taken yet would otherwise drag the average under what the person takes.
export function dailyInsulin(doses: InsulinDose[], now?: Date) {
  const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const days = new Map<string, { bolus: number; basal: number }>();
  for (const dose of doses) {
    const key = keyOf(new Date(dose.at));
    const day = days.get(key) ?? { bolus: 0, basal: 0 };
    day[dose.kind] += dose.units;
    days.set(key, day);
  }
  if (now && days.size > 1) days.delete(keyOf(now));
  if (!days.size) return null;
  let bolus = 0;
  let basal = 0;
  for (const day of days.values()) {
    bolus += day.bolus;
    basal += day.basal;
  }
  return {
    days: days.size,
    bolus: Math.round((bolus / days.size) * 10) / 10,
    basal: Math.round((basal / days.size) * 10) / 10,
    total: Math.round(((bolus + basal) / days.size) * 10) / 10,
  };
}
