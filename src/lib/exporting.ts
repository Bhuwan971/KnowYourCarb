// Backups and spreadsheets of the journal. Pure text in, pure text out, so it can be tested.
import { isMeal, normalizeSettings, totalCarbs } from './model.ts';
import type { Meal, Settings } from './model.ts';
import { contextLabels, formatGlucose, isReading, unitLabel } from './glucose.ts';
import type { GlucoseReading, GlucoseUnit } from './glucose.ts';
import { formatUnits, isDose } from './insulin.ts';
import type { InsulinDose } from './insulin.ts';

export type Entries = { meals: Meal[]; readings: GlucoseReading[]; doses: InsulinDose[] };

// Photos stay on the device: they are large, and a backup is often shared with a clinic.
export function backupJson(entries: Entries, settings: Settings, now = new Date()): string {
  return JSON.stringify(
    {
      app: 'Carbsy',
      version: 2,
      exportedAt: now.toISOString(),
      settings,
      meals: entries.meals
        .filter((meal) => meal.source !== 'sample')
        .map(({ photo, ...meal }) => meal),
      readings: entries.readings,
      doses: entries.doses,
    },
    null,
    2,
  );
}

// Reads a backup made by any version. Entries that don't validate are counted, never guessed at.
export function parseBackup(
  text: string,
): Entries & { skipped: number; settings: Settings | null } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a Carbsy backup.');
  }
  const file = value as {
    app?: unknown;
    meals?: unknown;
    readings?: unknown;
    doses?: unknown;
    settings?: unknown;
  };
  if (!file || typeof file !== 'object' || file.app !== 'Carbsy')
    throw new Error('That file isn’t a Carbsy backup.');
  const list = (items: unknown) => (Array.isArray(items) ? items : []);
  const meals = list(file.meals).map((meal) => ({ reviewed: true, note: '', ...meal }));
  const result = {
    meals: meals.filter(isMeal),
    readings: list(file.readings).filter(isReading),
    doses: list(file.doses).filter(isDose),
  };
  const total = meals.length + list(file.readings).length + list(file.doses).length;
  const kept = result.meals.length + result.readings.length + result.doses.length;
  // Settings that don't validate are left out rather than half-applied.
  const settings = file.settings ? normalizeSettings(file.settings as Settings) : null;
  return { ...result, skipped: total - kept, settings };
}

// Spreadsheets run cells that start with = + - @ as formulas, so those get a leading apostrophe.
const cell = (value: string | number) => {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && typeof value !== 'number' ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (at: string) => {
  const d = new Date(at);
  return [
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  ];
};

// One row per entry, oldest first, in local time: the shape a clinic spreadsheet expects.
export function entriesCsv(entries: Entries, unit: GlucoseUnit): string {
  const rows: { at: string; cells: (string | number)[] }[] = [
    ...entries.readings.map((r) => ({
      at: r.at,
      cells: [
        'Glucose',
        formatGlucose(r.mgdl, unit),
        unitLabel(unit),
        r.context ? contextLabels[r.context] : '',
        r.note ?? '',
      ],
    })),
    ...entries.doses.map((dose) => ({
      at: dose.at,
      cells: [
        dose.kind === 'basal' ? 'Basal insulin' : 'Bolus insulin',
        formatUnits(dose.units),
        'units',
        dose.reason ?? '',
        dose.note ?? '',
      ],
    })),
    ...entries.meals
      .filter((meal) => meal.source !== 'sample')
      .map((meal) => ({
        at: meal.createdAt,
        cells: [
          'Meal',
          totalCarbs(meal.items),
          'g carbs',
          `${meal.mealType}: ${meal.title || meal.items.map((item) => item.name).join(', ')}`,
          meal.note,
        ],
      })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return [
    ['Date', 'Time', 'Type', 'Value', 'Unit', 'Detail', 'Note'].join(','),
    ...rows.map((row) => [...stamp(row.at), ...row.cells].map(cell).join(',')),
  ].join('\r\n');
}
