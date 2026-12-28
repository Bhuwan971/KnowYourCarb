// Glucose values, zones and statistics. Everything is stored in mg/dL and converted for display,
// so switching units never rewrites history.
export type GlucoseUnit = 'mgdl' | 'mmol';
export type Zone = 'veryLow' | 'low' | 'inRange' | 'high' | 'veryHigh';
export type ReadingContext =
  | 'fasting'
  | 'before-meal'
  | 'after-meal'
  | 'bedtime'
  | 'overnight'
  | 'exercise'
  | 'feeling-low'
  | 'other';
export type GlucoseReading = {
  id: string;
  at: string;
  mgdl: number;
  context?: ReadingContext;
  note?: string;
  source: 'manual' | 'cgm';
  mealId?: string;
};
export type Targets = { targetLow: number; targetHigh: number };

// Molar mass of glucose is 180.156 g/mol.
export const MGDL_PER_MMOL = 18.0156;
// Meters read "LO" under 20 mg/dL and "HI" over 600 mg/dL.
export const GLUCOSE_MIN = 20;
export const GLUCOSE_MAX = 600;
// International consensus thresholds (Battelino et al., Diabetes Care 2019): level 2 low and high.
export const VERY_LOW = 54;
export const VERY_HIGH = 250;
export const defaultTargets: Targets = { targetLow: 70, targetHigh: 180 };
// Limits are whole mg/dL, but one shown as "10.0 mmol/L" comes back as 180.2 when it is typed.
// Just under 1 mg/dL of slack accepts the limit as displayed without letting 181 through.
export const LIMIT_SLACK = 0.95;

export const contextLabels: Record<ReadingContext, string> = {
  fasting: 'Fasting',
  'before-meal': 'Before a meal',
  'after-meal': 'After a meal',
  bedtime: 'Bedtime',
  overnight: 'Overnight',
  exercise: 'Exercise',
  'feeling-low': 'Feeling low',
  other: 'Other',
};

export const unitLabel = (unit: GlucoseUnit) => (unit === 'mmol' ? 'mmol/L' : 'mg/dL');
export const toUnit = (mgdl: number, unit: GlucoseUnit) =>
  unit === 'mmol' ? Math.round((mgdl / MGDL_PER_MMOL) * 10) / 10 : Math.round(mgdl);
// One decimal of mg/dL keeps a typed mmol/L value exact when it is shown again.
export const fromUnit = (value: number, unit: GlucoseUnit) =>
  unit === 'mmol' ? Math.round(value * MGDL_PER_MMOL * 10) / 10 : Math.round(value * 10) / 10;
// A stored mg/dL setting as the text of a form field. Correction factors keep two decimals in
// mmol/L (`fine`): one decimal would show a typed 2.25 as 2.2.
export function settingText(mgdl: number | null, unit: GlucoseUnit, fine = false): string {
  if (mgdl === null) return '';
  if (unit !== 'mmol') return String(Math.round(mgdl));
  const places = fine ? 100 : 10;
  return String(Math.round((mgdl / MGDL_PER_MMOL) * places) / places);
}
// The mg/dL value a form field stands for. Text that still shows the stored value returns that
// value untouched, so saving a form never re-derives a setting from its rounded display
// (50 mg/dL per unit shows as 2.78 mmol/L, and 2.78 read back would be 50.1).
export function settingValue(
  text: string,
  unit: GlucoseUnit,
  stored: number | null,
  fine = false,
): number {
  if (stored !== null && text.trim() === settingText(stored, unit, fine)) return stored;
  return fromUnit(text.trim() ? Number(text.trim().replace(',', '.')) : NaN, unit);
}
export const formatGlucose = (mgdl: number, unit: GlucoseUnit) =>
  unit === 'mmol' ? toUnit(mgdl, unit).toFixed(1) : String(toUnit(mgdl, unit));
// A difference between two readings, signed: "+42" or "−1.3".
export function formatDelta(mgdl: number, unit: GlucoseUnit) {
  const value = unit === 'mmol' ? Math.round((mgdl / MGDL_PER_MMOL) * 10) / 10 : Math.round(mgdl);
  const text = unit === 'mmol' ? Math.abs(value).toFixed(1) : String(Math.abs(value));
  return value === 0 ? '±0' : `${value > 0 ? '+' : '−'}${text}`;
}

export function parseGlucose(text: string, unit: GlucoseUnit): number | null {
  const value = Number(text.trim().replace(',', '.'));
  if (!text.trim() || !Number.isFinite(value)) return null;
  const mgdl = fromUnit(value, unit);
  // The slack lets the lowest value the screen offers, 1.1 mmol/L (19.8 mg/dL), through.
  return mgdl >= GLUCOSE_MIN - LIMIT_SLACK && mgdl <= GLUCOSE_MAX + LIMIT_SLACK ? mgdl : null;
}

export function zoneOf(mgdl: number, targets: Targets = defaultTargets): Zone {
  // Compared in whole mg/dL, the precision the thresholds are defined in. A typed 10.0 mmol/L is
  // stored as 180.2 and 13.9 as 250.4; unrounded they would land one zone too high.
  const value = Math.round(mgdl);
  if (value < VERY_LOW) return 'veryLow';
  if (value < Math.round(targets.targetLow)) return 'low';
  if (value <= Math.round(targets.targetHigh)) return 'inRange';
  if (value <= VERY_HIGH) return 'high';
  return 'veryHigh';
}
export const zoneLabels: Record<Zone, string> = {
  veryLow: 'Very low',
  low: 'Low',
  inRange: 'In range',
  high: 'High',
  veryHigh: 'Very high',
};
export const zones: Zone[] = ['veryLow', 'low', 'inRange', 'high', 'veryHigh'];

export function isReading(value: unknown): value is GlucoseReading {
  const r = value as GlucoseReading;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.id === 'string' &&
    typeof r.at === 'string' &&
    !Number.isNaN(Date.parse(r.at)) &&
    typeof r.mgdl === 'number' &&
    r.mgdl >= GLUCOSE_MIN - LIMIT_SLACK &&
    r.mgdl <= GLUCOSE_MAX + LIMIT_SLACK &&
    (r.source === 'manual' || r.source === 'cgm') &&
    // Not `in`: that also accepts inherited names such as "toString".
    (r.context === undefined || Object.keys(contextLabels).includes(r.context)) &&
    (r.note === undefined || typeof r.note === 'string') &&
    (r.mealId === undefined || typeof r.mealId === 'string')
  );
}

export type GlucoseStats = {
  count: number;
  days: number;
  mean: number | null;
  sd: number | null;
  // Coefficient of variation in percent; 36% or less is the usual stability goal.
  cv: number | null;
  // Glucose Management Indicator, an A1c-like percentage from mean glucose.
  gmi: number | null;
  share: Record<Zone, number>;
  counts: Record<Zone, number>;
  lowest: number | null;
  highest: number | null;
  // True when readings are frequent enough (CGM-like) for shares to mean time, not just checks.
  continuous: boolean;
};

const emptyZones = (): Record<Zone, number> => ({
  veryLow: 0,
  low: 0,
  inRange: 0,
  high: 0,
  veryHigh: 0,
});
const dayKey = (at: string) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

// GMI (Bergenstal et al., Diabetes Care 2018): 3.31 + 0.02392 × mean glucose in mg/dL.
export const gmiFromMean = (mean: number) => Math.round((3.31 + 0.02392 * mean) * 10) / 10;

export function glucoseStats(
  readings: GlucoseReading[],
  targets: Targets = defaultTargets,
): GlucoseStats {
  const counts = emptyZones();
  const share = emptyZones();
  const days = new Set<string>();
  let sum = 0;
  let lowest: number | null = null;
  let highest: number | null = null;
  for (const r of readings) {
    counts[zoneOf(r.mgdl, targets)]++;
    days.add(dayKey(r.at));
    sum += r.mgdl;
    lowest = lowest === null ? r.mgdl : Math.min(lowest, r.mgdl);
    highest = highest === null ? r.mgdl : Math.max(highest, r.mgdl);
  }
  const count = readings.length;
  if (!count)
    return {
      count,
      days: 0,
      mean: null,
      sd: null,
      cv: null,
      gmi: null,
      share,
      counts,
      lowest,
      highest,
      continuous: false,
    };
  const mean = sum / count;
  const variance =
    count > 1 ? readings.reduce((acc, r) => acc + (r.mgdl - mean) ** 2, 0) / (count - 1) : 0;
  const sd = Math.sqrt(variance);
  for (const zone of zones) share[zone] = (counts[zone] / count) * 100;
  // An estimated A1c from a handful of checks would be false precision.
  const enough = count >= 20 && days.size >= 7;
  return {
    count,
    days: days.size,
    mean,
    sd: count > 1 ? sd : null,
    cv: count > 1 ? (sd / mean) * 100 : null,
    gmi: enough ? gmiFromMean(mean) : null,
    share,
    counts,
    lowest,
    highest,
    continuous: count / days.size >= 48,
  };
}

export const withinDays = <T extends { at: string }>(
  items: T[],
  days: number,
  now = new Date(),
) => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const from = start.getTime();
  const to = now.getTime();
  return items.filter((item) => {
    const t = Date.parse(item.at);
    return t >= from && t <= to;
  });
};

export const latestReading = (readings: GlucoseReading[], before = Date.now()) => {
  let best: GlucoseReading | null = null;
  for (const r of readings) {
    const t = Date.parse(r.at);
    if (t <= before && (!best || t > Date.parse(best.at))) best = r;
  }
  return best;
};

// Change per minute between the two most recent readings, when they are close enough to compare.
export type Trend = 'rising-fast' | 'rising' | 'steady' | 'falling' | 'falling-fast';
export function trendOf(readings: GlucoseReading[], now = Date.now()): Trend | null {
  const recent = readings
    .filter((r) => Date.parse(r.at) <= now)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const [last, previous] = recent;
  if (!last || !previous) return null;
  const minutes = (Date.parse(last.at) - Date.parse(previous.at)) / 60_000;
  if (minutes < 4 || minutes > 45 || now - Date.parse(last.at) > 30 * 60_000) return null;
  const rate = (last.mgdl - previous.mgdl) / minutes;
  if (rate >= 2) return 'rising-fast';
  if (rate >= 1) return 'rising';
  if (rate <= -2) return 'falling-fast';
  if (rate <= -1) return 'falling';
  return 'steady';
}

export function timeAgo(at: string | number, now = Date.now()) {
  const minutes = Math.max(
    0,
    Math.round((now - (typeof at === 'number' ? at : Date.parse(at))) / 60_000),
  );
  if (!Number.isFinite(minutes)) return 'some time ago';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60 ? `${minutes % 60} min ` : ''}ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
