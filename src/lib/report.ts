// The summary someone takes to an appointment: one period of their own entries, laid out the way
// a clinician scans a logbook. Everything here is derived from what was logged; nothing is advice.

import { localDay, totalCarbs } from './model.ts';
import type { Meal, MealType, Settings } from './model.ts';
import {
  contextLabels,
  formatGlucose,
  glucoseStats,
  unitLabel,
  withinDays,
  zoneLabels,
  zoneOf,
  zones,
} from './glucose.ts';
import type { GlucoseReading, GlucoseStats, Zone } from './glucose.ts';
import { dailyInsulin, formatUnits } from './insulin.ts';
import type { InsulinDose } from './insulin.ts';
import { byDayPart, mealImpact, patterns } from './insights.ts';
import { isDemoId } from './demo.ts';
import type { DayPartStat, Pattern } from './insights.ts';

export type ReportDay = {
  date: Date;
  readings: number;
  mean: number | null;
  lowest: number | null;
  highest: number | null;
  lows: number;
  carbs: number | null;
  bolus: number;
  basal: number;
};

export type ReportData = {
  generated: Date;
  from: Date;
  to: Date;
  days: number;
  name: string;
  // True when the report holds only the app's made-up exploration data.
  sample: boolean;
  settings: Settings;
  stats: GlucoseStats;
  readings: GlucoseReading[];
  parts: DayPartStat[];
  insulin: ReturnType<typeof dailyInsulin>;
  carbsPerDay: number | null;
  loggedDays: number;
  slots: { slot: MealType; count: number; mean: number }[];
  lows: GlucoseReading[];
  daily: ReportDay[];
  patterns: Pattern[];
  biggestRises: {
    title: string;
    at: string;
    carbs: number;
    units: number | null;
    before: number;
    after: number;
  }[];
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function reportData({
  meals,
  readings,
  doses,
  settings,
  days,
  now = new Date(),
}: {
  meals: Meal[];
  readings: GlucoseReading[];
  doses: InsulinDose[];
  settings: Settings;
  days: number;
  now?: Date;
}): ReportData {
  const d = settings.diabetes;
  // Sample entries leave the report as soon as there is anything real to show.
  const ownReadings = readings.filter((r) => !isDemoId(r.id));
  const ownDoses = doses.filter((dose) => !isDemoId(dose.id));
  const ownMeals = meals.filter((m) => !isDemoId(m.id));
  const sample =
    readings.length + doses.length > 0 &&
    ownReadings.length + ownDoses.length === 0 &&
    !ownMeals.some((m) => m.source !== 'sample');
  if (!sample) {
    readings = ownReadings;
    doses = ownDoses;
    meals = ownMeals;
  }
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - (days - 1));
  const inReadings = withinDays(readings, days, now).sort(
    (a, b) => Date.parse(a.at) - Date.parse(b.at),
  );
  const inDoses = withinDays(doses, days, now);
  const inMeals = withinDays(
    meals.filter((m) => m.source !== 'sample').map((m) => ({ ...m, at: m.createdAt })),
    days,
    now,
  );

  const carbsByDay = new Map<string, number>();
  for (const meal of inMeals) {
    const key = localDay(meal.createdAt);
    carbsByDay.set(key, (carbsByDay.get(key) ?? 0) + totalCarbs(meal.items));
  }
  const carbTotal = [...carbsByDay.values()].reduce((sum, value) => sum + value, 0);

  const daily: ReportDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - i);
    const key = localDay(date);
    const own = inReadings.filter((r) => localDay(r.at) === key);
    const ownDoses = inDoses.filter((dose) => localDay(dose.at) === key);
    const sum = (kind: 'bolus' | 'basal') =>
      round1(
        ownDoses.filter((dose) => dose.kind === kind).reduce((acc, dose) => acc + dose.units, 0),
      );
    daily.push({
      date,
      readings: own.length,
      mean: own.length ? own.reduce((acc, r) => acc + r.mgdl, 0) / own.length : null,
      lowest: own.length ? Math.min(...own.map((r) => r.mgdl)) : null,
      highest: own.length ? Math.max(...own.map((r) => r.mgdl)) : null,
      lows: own.filter((r) => ['low', 'veryLow'].includes(zoneOf(r.mgdl, d))).length,
      carbs: carbsByDay.has(key) ? Math.round(carbsByDay.get(key)!) : null,
      bolus: sum('bolus'),
      basal: sum('basal'),
    });
  }

  const slots = (['Breakfast', 'Lunch', 'Dinner', 'Snack'] as MealType[])
    .map((slot) => {
      const own = inMeals.filter((m) => m.mealType === slot);
      return {
        slot,
        count: own.length,
        mean: own.length
          ? Math.round(own.reduce((acc, m) => acc + totalCarbs(m.items), 0) / own.length)
          : 0,
      };
    })
    .filter((row) => row.count);

  const biggestRises = inMeals
    .map((meal) => mealImpact(meal, inReadings, inDoses))
    .filter((impact) => impact.rise !== null && impact.before && impact.after)
    .sort((a, b) => b.rise! - a.rise!)
    .slice(0, 5)
    .map((impact) => ({
      title: impact.meal.title || impact.meal.mealType,
      at: impact.meal.createdAt,
      carbs: Math.round(impact.carbs),
      units: impact.units,
      before: impact.before!.mgdl,
      after: impact.after!.mgdl,
    }));

  return {
    generated: now,
    from,
    to: now,
    days,
    name: settings.name.trim(),
    sample,
    settings,
    stats: glucoseStats(inReadings, d),
    readings: inReadings,
    parts: byDayPart(inReadings, d),
    insulin: dailyInsulin(inDoses, now),
    carbsPerDay: carbsByDay.size ? Math.round(carbTotal / carbsByDay.size) : null,
    loggedDays: carbsByDay.size,
    slots,
    lows: inReadings
      .filter((r) => ['low', 'veryLow'].includes(zoneOf(r.mgdl, d)))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    daily,
    patterns: patterns({
      meals: inMeals,
      readings: inReadings,
      doses: inDoses,
      targets: d,
      unit: d.unit,
    }),
    biggestRises,
  };
}

const modeLabel = (data: ReportData) =>
  ({
    type1: 'Type 1 diabetes',
    type2: 'Type 2 diabetes',
    other: 'Glucose tracking',
    none: 'Carb tracking',
  })[data.settings.diabetes.mode];

const dayLabel = (date: Date | string) =>
  new Date(date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const longDay = (date: Date) =>
  date.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' });
const clock = (at: string) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const percent = (share: number) => (share > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`);

export const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// ------------------------------------------------------------------------------------------------
// Plain text, for the share sheet and for pasting into a message
// ------------------------------------------------------------------------------------------------

export function reportText(data: ReportData): string {
  const d = data.settings.diabetes;
  const unit = unitLabel(d.unit);
  const show = (mgdl: number | null) => (mgdl === null ? '-' : formatGlucose(mgdl, d.unit));
  const { stats } = data;
  const lines = [
    `Carbsy report${data.name ? ` for ${data.name}` : ''}`,
    `${longDay(data.from)} to ${longDay(data.to)} (${data.days} days) · ${modeLabel(data)}`,
    ...(data.sample
      ? ['SAMPLE DATA: made-up entries for exploring the app, not a real record.']
      : []),
    '',
  ];
  if (stats.count) {
    lines.push(
      `Glucose: ${stats.count} readings over ${stats.days} days`,
      `  Average ${show(stats.mean)} ${unit}, lowest ${show(stats.lowest)}, highest ${show(stats.highest)}`,
      `  In range (${show(d.targetLow)}-${show(d.targetHigh)}): ${percent(stats.share.inRange)}`,
      `  Below range: ${percent(stats.share.low + stats.share.veryLow)} (${stats.counts.low + stats.counts.veryLow} readings, ${stats.counts.veryLow} under ${show(54)})`,
      `  Above range: ${percent(stats.share.high + stats.share.veryHigh)} (${stats.counts.veryHigh} over ${show(250)})`,
    );
    if (stats.gmi !== null) lines.push(`  GMI ${stats.gmi.toFixed(1)}%`);
    if (stats.cv !== null) lines.push(`  Variability (CV) ${Math.round(stats.cv)}%`);
  } else lines.push('Glucose: no readings in this period');
  lines.push('');
  if (data.carbsPerDay !== null)
    lines.push(
      `Carbs: ${data.carbsPerDay} g a day on ${data.loggedDays} logged days`,
      ...data.slots.map((row) => `  ${row.slot}: ${row.mean} g average over ${row.count}`),
    );
  if (data.insulin)
    lines.push(
      `Insulin: ${formatUnits(data.insulin.total)} u a day (bolus ${formatUnits(data.insulin.bolus)}, basal ${formatUnits(data.insulin.basal)}) on ${data.insulin.days} logged days`,
    );
  if (data.patterns.length) {
    lines.push('', 'Patterns:');
    for (const pattern of data.patterns) lines.push(`  ${pattern.title}. ${pattern.body}`);
  }
  if (data.lows.length) {
    lines.push('', 'Low readings:');
    for (const low of data.lows.slice(0, 20))
      lines.push(`  ${dayLabel(low.at)} ${clock(low.at)}: ${show(low.mgdl)} ${unit}`);
  }
  lines.push('', 'Self-logged entries and estimated carbs. Not a medical record.');
  return lines.join('\n');
}

// ------------------------------------------------------------------------------------------------
// A standalone page that prints cleanly
// ------------------------------------------------------------------------------------------------

const zoneFill: Record<Zone, string> = {
  veryLow: '#B3261E',
  low: '#E0796B',
  inRange: '#3E9B74',
  high: '#E0A83A',
  veryHigh: '#C8642A',
};

// Every reading folded onto one day, with the median of each two-hour window drawn through them.
function dayChart(data: ReportData): string {
  const d = data.settings.diabetes;
  if (data.readings.length < 6) return '';
  const w = 720;
  const h = 230;
  const pad = { left: 44, right: 12, top: 12, bottom: 26 };
  const top = Math.max(300, Math.ceil((data.stats.highest ?? 300) / 50) * 50);
  const bottom = 40;
  const x = (hours: number) => pad.left + (hours / 24) * (w - pad.left - pad.right);
  const y = (mgdl: number) =>
    pad.top +
    (1 - (Math.min(top, Math.max(bottom, mgdl)) - bottom) / (top - bottom)) *
      (h - pad.top - pad.bottom);
  const hourOf = (at: string) => {
    const date = new Date(at);
    return date.getHours() + date.getMinutes() / 60;
  };
  const dots = data.readings
    .map((r) => {
      const zone = zoneOf(r.mgdl, d);
      return `<circle cx="${x(hourOf(r.at)).toFixed(1)}" cy="${y(r.mgdl).toFixed(1)}" r="2.6" fill="${zoneFill[zone]}" fill-opacity="0.7"/>`;
    })
    .join('');
  const medians: string[] = [];
  for (let start = 0; start < 24; start += 2) {
    const values = data.readings
      .filter((r) => {
        const hour = hourOf(r.at);
        return hour >= start && hour < start + 2;
      })
      .map((r) => r.mgdl)
      .sort((a, b) => a - b);
    if (values.length < 3) continue;
    const mid = values.length / 2;
    const median =
      values.length % 2 ? values[Math.floor(mid)] : (values[mid - 1] + values[mid]) / 2;
    medians.push(`${x(start + 1).toFixed(1)},${y(median).toFixed(1)}`);
  }
  const ticks = [0, 3, 6, 9, 12, 15, 18, 21, 24]
    .map((hour) => {
      const name =
        hour % 24 === 0 ? '12a' : hour === 12 ? '12p' : hour < 12 ? `${hour}a` : `${hour - 12}p`;
      return `<text x="${x(hour).toFixed(1)}" y="${h - 8}" text-anchor="middle">${name}</text>`;
    })
    .join('');
  const lines = [d.targetLow, d.targetHigh]
    .map(
      (value) =>
        `<text x="${pad.left - 6}" y="${(y(value) + 3.5).toFixed(1)}" text-anchor="end">${formatGlucose(value, d.unit)}</text>`,
    )
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Readings by time of day with the median for each two-hour window" class="chart">
<rect x="${pad.left}" y="${y(d.targetHigh).toFixed(1)}" width="${w - pad.left - pad.right}" height="${(y(d.targetLow) - y(d.targetHigh)).toFixed(1)}" fill="#E4F1E8"/>
<line x1="${pad.left}" x2="${w - pad.right}" y1="${h - pad.bottom}" y2="${h - pad.bottom}" stroke="#C9C9C4"/>
${dots}
${medians.length > 1 ? `<polyline points="${medians.join(' ')}" fill="none" stroke="#13201A" stroke-width="1.8"/>` : ''}
<g font-size="10" fill="#5E6660" font-family="ui-monospace, Menlo, Consolas, monospace">${ticks}${lines}</g>
</svg>`;
}

export function reportHtml(data: ReportData): string {
  const d = data.settings.diabetes;
  const unit = unitLabel(d.unit);
  const show = (mgdl: number | null) => (mgdl === null ? '–' : formatGlucose(mgdl, d.unit));
  const { stats } = data;
  const dose = d.dose;
  const tracking = d.mode !== 'none';

  const figure = (label: string, value: string, note = '') =>
    `<div class="figure"><div class="label">${label}</div><div class="value">${value}</div><div class="note">${note}</div></div>`;

  const figures = [
    ...(tracking && stats.count
      ? [
          figure(
            stats.continuous ? 'Time in range' : 'Readings in range',
            percent(stats.share.inRange),
            `${show(d.targetLow)}–${show(d.targetHigh)} ${unit}`,
          ),
          figure('Average glucose', `${show(stats.mean)}`, unit),
          figure(
            'GMI',
            stats.gmi === null ? '–' : `${stats.gmi.toFixed(1)}%`,
            stats.gmi === null
              ? 'needs 20 readings over 7 days'
              : stats.continuous
                ? 'estimate from the average'
                : 'rough: based on spot checks',
          ),
          figure(
            'Variability',
            stats.cv === null ? '–' : `${Math.round(stats.cv)}%`,
            'CV; 36% or under is steady',
          ),
        ]
      : []),
    figure(
      'Carbs a day',
      data.carbsPerDay === null ? '–' : `${data.carbsPerDay} g`,
      `${data.loggedDays} of ${data.days} days logged`,
    ),
    ...(tracking
      ? [
          figure(
            'Insulin a day',
            data.insulin ? `${formatUnits(data.insulin.total)} u` : '–',
            data.insulin
              ? `bolus ${formatUnits(data.insulin.bolus)} · basal ${formatUnits(data.insulin.basal)}`
              : 'none logged',
          ),
        ]
      : []),
  ].join('');

  const bounds: Record<Zone, string> = {
    veryLow: `under ${show(54)}`,
    low: `${show(54)}–${show(d.targetLow)}`,
    inRange: `${show(d.targetLow)}–${show(d.targetHigh)}`,
    high: `${show(d.targetHigh)}–${show(250)}`,
    veryHigh: `over ${show(250)}`,
  };
  const zoneSection =
    tracking && stats.count
      ? `<section><h2>Glucose ranges</h2>
<div class="bar">${zones
          .filter((zone) => stats.share[zone] > 0)
          .map(
            (zone) =>
              `<span style="flex:${stats.share[zone]} 0 0;background:${zoneFill[zone]}"></span>`,
          )
          .join('')}</div>
<table><thead><tr><th>Range</th><th>${unit}</th><th class="num">Readings</th><th class="num">Share</th></tr></thead><tbody>
${[...zones]
  .reverse()
  .map(
    (zone) =>
      `<tr><td><i style="background:${zoneFill[zone]}"></i>${zoneLabels[zone]}</td><td>${bounds[zone]}</td><td class="num">${stats.counts[zone]}</td><td class="num">${percent(stats.share[zone])}</td></tr>`,
  )
  .join('')}
</tbody></table>
<p class="fine">${stats.count} readings over ${stats.days} ${stats.days === 1 ? 'day' : 'days'}. ${
          stats.continuous
            ? ''
            : 'These are finger-stick or manually entered checks, so shares are of readings, not of time.'
        }</p></section>`
      : '';

  const chart = tracking ? dayChart(data) : '';
  const partsSection =
    tracking && stats.count
      ? `<section><h2>By time of day</h2>${chart}
<table><thead><tr><th>Part of day</th><th class="num">Readings</th><th class="num">Average</th><th class="num">Lows</th><th class="num">Highs</th></tr></thead><tbody>
${data.parts
  .map(
    (part) =>
      `<tr><td>${part.label} <span class="dim">${part.from}:00–${part.to}:00</span></td><td class="num">${part.count}</td><td class="num">${show(part.mean)}</td><td class="num">${part.lows}</td><td class="num">${part.highs}</td></tr>`,
  )
  .join('')}
</tbody></table></section>`
      : '';

  const mealsSection = data.slots.length
    ? `<section><h2>Meals</h2><table><thead><tr><th>Meal</th><th class="num">Logged</th><th class="num">Average carbs</th></tr></thead><tbody>
${data.slots.map((row) => `<tr><td>${row.slot}</td><td class="num">${row.count}</td><td class="num">${row.mean} g</td></tr>`).join('')}
</tbody></table>${
        data.biggestRises.length
          ? `<h3>Largest rises two hours after eating</h3><table><thead><tr><th>Meal</th><th>When</th><th class="num">Carbs</th><th class="num">Bolus</th><th class="num">Before → after (${unit})</th></tr></thead><tbody>
${data.biggestRises
  .map(
    (row) =>
      `<tr><td>${escapeHtml(row.title)}</td><td>${dayLabel(row.at)}</td><td class="num">${row.carbs} g</td><td class="num">${row.units === null ? '–' : `${formatUnits(row.units)} u`}</td><td class="num">${show(row.before)} → ${show(row.after)}</td></tr>`,
  )
  .join('')}
</tbody></table>`
          : ''
      }</section>`
    : '';

  const settingsSection =
    tracking && dose.enabled && dose.icr && dose.isf
      ? `<section><h2>Dose settings in the app</h2><table><tbody>
<tr><td>Carb ratio</td><td class="num">1 u per ${dose.icr} g</td></tr>
${Object.entries(dose.icrByMeal)
  .map(
    ([slot, ratio]) =>
      `<tr><td class="dim">&nbsp;&nbsp;${slot}</td><td class="num">1 u per ${ratio} g</td></tr>`,
  )
  .join('')}
<tr><td>Correction factor</td><td class="num">1 u per ${show(dose.isf)} ${unit}</td></tr>
<tr><td>Correction target</td><td class="num">${show(dose.target)} ${unit}</td></tr>
<tr><td>Insulin action time</td><td class="num">${dose.diaHours} h</td></tr>
</tbody></table></section>`
      : '';

  const patternSection = data.patterns.length
    ? `<section><h2>Patterns in these entries</h2><ul>${data.patterns
        .map(
          (pattern) => `<li><b>${escapeHtml(pattern.title)}.</b> ${escapeHtml(pattern.body)}</li>`,
        )
        .join('')}</ul></section>`
    : '';

  const lowsSection =
    tracking && data.lows.length
      ? `<section><h2>Low readings (${data.lows.length})</h2><table><thead><tr><th>When</th><th class="num">${unit}</th><th>Context</th><th>Note</th></tr></thead><tbody>
${data.lows
  .slice(0, 40)
  .map(
    (low) =>
      `<tr><td>${dayLabel(low.at)}, ${clock(low.at)}</td><td class="num">${show(low.mgdl)}</td><td>${low.context ? contextLabels[low.context] : ''}</td><td>${escapeHtml(low.note ?? '')}</td></tr>`,
  )
  .join('')}
</tbody></table>${data.lows.length > 40 ? `<p class="fine">Showing the latest 40.</p>` : ''}</section>`
      : '';

  const dailySection = `<section><h2>Day by day</h2><table class="tight"><thead><tr><th>Day</th>${
    tracking
      ? `<th class="num">Readings</th><th class="num">Average</th><th class="num">Low–high</th><th class="num">Lows</th>`
      : ''
  }<th class="num">Carbs</th>${tracking ? `<th class="num">Bolus</th><th class="num">Basal</th>` : ''}</tr></thead><tbody>
${data.daily
  .map(
    (day) =>
      `<tr><td>${dayLabel(day.date)}</td>${
        tracking
          ? `<td class="num">${day.readings || '–'}</td><td class="num">${show(day.mean)}</td><td class="num">${day.readings ? `${show(day.lowest)}–${show(day.highest)}` : '–'}</td><td class="num">${day.lows || '–'}</td>`
          : ''
      }<td class="num">${day.carbs === null ? '–' : `${day.carbs} g`}</td>${
        tracking
          ? `<td class="num">${day.bolus ? `${formatUnits(day.bolus)} u` : '–'}</td><td class="num">${day.basal ? `${formatUnits(day.basal)} u` : '–'}</td>`
          : ''
      }</tr>`,
  )
  .join('')}
</tbody></table></section>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Carbsy report, ${escapeHtml(longDay(data.from))} to ${escapeHtml(longDay(data.to))}</title>
<style>
@page { margin: 14mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; padding: 28px; background: #fff; color: #13201A; font: 13px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 780px; margin: 0 auto; }
header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 2px solid #13201A; padding-bottom: 12px; }
h1 { font: 400 30px/1.1 Georgia, "Iowan Old Style", "Times New Roman", serif; margin: 0 0 4px; letter-spacing: -0.3px; }
h2 { font: 400 19px/1.2 Georgia, "Iowan Old Style", "Times New Roman", serif; margin: 0 0 10px; }
h3 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.8px; color: #5E6660; margin: 16px 0 6px; font-weight: 600; }
section { margin-top: 26px; break-inside: avoid-page; }
.meta { color: #5E6660; font-size: 12px; text-align: right; }
.sample { margin: 0 0 14px; padding: 8px 12px; border: 1px solid #C98A1B; border-radius: 8px; font-size: 12px; }
.figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 18px; }
.figure { border: 1px solid #DAD8D0; border-radius: 8px; padding: 10px 12px; }
.label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.8px; color: #5E6660; }
.value { font: 400 26px/1.2 Georgia, "Iowan Old Style", "Times New Roman", serif; }
.note, .fine, .dim { color: #5E6660; font-size: 11.5px; }
.bar { display: flex; gap: 2px; height: 16px; margin-bottom: 10px; }
.bar span { border-radius: 3px; min-width: 4px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.6px; color: #5E6660; font-weight: 600; border-bottom: 1px solid #13201A; padding: 5px 8px 5px 0; }
td { border-bottom: 1px solid #E6E4DC; padding: 6px 8px 6px 0; vertical-align: top; }
.tight td { padding: 4px 8px 4px 0; }
.num { text-align: right; white-space: nowrap; }
th.num, td.num { padding-right: 16px; } th:last-child, td:last-child { padding-right: 0; }
td i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 7px; }
ul { margin: 0; padding-left: 18px; } li { margin-bottom: 5px; }
.chart { width: 100%; height: auto; margin-bottom: 8px; }
footer { margin-top: 28px; padding-top: 10px; border-top: 1px solid #DAD8D0; color: #5E6660; font-size: 11px; }
@media (max-width: 560px) { body { padding: 16px; } section { overflow-x: auto; } table.tight th, table.tight td { padding-left: 5px; padding-right: 5px; font-size: 11.5px; } .figures { grid-template-columns: repeat(2, 1fr); } header { flex-direction: column; align-items: flex-start; } .meta { text-align: left; } }
</style></head>
<body><main>
<header><div><h1>Glucose, carbs &amp; insulin summary</h1><div>${data.name ? `${escapeHtml(data.name)} · ` : ''}${modeLabel(data)}</div></div>
<div class="meta">${escapeHtml(longDay(data.from))} to ${escapeHtml(longDay(data.to))}<br>${data.days} days · made with Carbsy</div></header>${data.sample ? '<p class="sample"><strong>Sample data.</strong> These are made-up entries for exploring the app, not a real record.</p>' : ''}
<div class="figures">${figures}</div>
${zoneSection}${partsSection}${patternSection}${mealsSection}${settingsSection}${lowsSection}${dailySection}
<footer>Built from entries the person logged themselves. Carb amounts are estimates from food databases and photos, and insulin doses are as entered. This is a logbook summary, not a medical record or advice.</footer>
</main></body></html>`;
}
