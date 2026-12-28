#!/usr/bin/env node
// Food search + portion benchmark for the bundled USDA database. Deterministic, no network.
// Run: node tests/bench/foods.bench.mjs [--json] [--all] [--strict]
//   --json    machine-readable results
//   --all     list every case, not only the failures
//   --strict  exit 1 when any case returns a wrong food (for CI use)
//   --holdout run the held-out cases instead of the tuning cases
//
// Three measurements:
//   1. carbs/100 g: is the top search result's carbohydrate density inside the expected range?
//      Outcomes: hit, wrong (a food outside the range was ranked first), none (no result).
//   2. portion grams: does gramsFor(top result, unit, quantity) land inside the expected weight?
//   3. describe (when server/describe.mjs exists): does "1 medium banana" typed as a sentence come
//      back as one item whose carbs fall inside density range × weight range?
import { pathToFileURL } from 'node:url';
import { allCases, holdoutCases } from './foods.data.mjs';

// BENCH_FOODS_MODULE points the benchmark at another build of foods.mjs (an older revision) so
// two engines can be compared on the same cases.
const { gramsFor, searchFoods } = await import(
  process.env.BENCH_FOODS_MODULE
    ? pathToFileURL(process.env.BENCH_FOODS_MODULE).href
    : '../../server/foods.mjs'
);

const flags = new Set(process.argv.slice(2));
const within = (value, [min, max]) => value >= min - 1e-9 && value <= max + 1e-9;

let describeMeal;
if (!process.env.BENCH_FOODS_MODULE)
  try {
    ({ describeMeal } = await import('../../server/describe.mjs'));
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  }

export function phraseFor({ q, portion }) {
  const [unit, quantity] = portion;
  // "1 juice box" already names its container.
  return unit === 'each' || q.split(' ').includes(unit)
    ? `${quantity} ${q}`
    : `${quantity} ${unit} ${q}`;
}

export function runBench(cases = allCases) {
  const rows = cases.map((c) => {
    const results = searchFoods(c.q, { limit: 3 });
    const [top] = results;
    const row = {
      q: c.q,
      category: c.category,
      expected: c.carbs,
      top: top ? { id: top.id, description: top.description, carbs: top.per100g.carbs } : null,
      search: !top ? 'none' : within(top.per100g.carbs ?? NaN, c.carbs) ? 'hit' : 'wrong',
      top3: results.some((food) => within(food.per100g.carbs ?? NaN, c.carbs)),
      absentOk: Boolean(c.absent),
    };
    if (c.portion) {
      const [unit, quantity, min, max] = c.portion;
      const grams = top ? gramsFor(top, unit, quantity) : null;
      row.portion = {
        unit,
        quantity,
        expected: [min, max],
        grams,
        ok: grams != null && within(grams, [min, max]),
      };
      if (describeMeal) {
        const phrase = phraseFor(c);
        const carbs = [(c.carbs[0] * min) / 100, (c.carbs[1] * max) / 100];
        let result = null;
        try {
          result = describeMeal(phrase);
        } catch {
          // Nothing matched: counted as a describe failure below.
        }
        const item = result?.items.length === 1 ? result.items[0] : null;
        row.describe = {
          phrase,
          expected: carbs.map((v) => Math.round(v * 10) / 10),
          items: result?.items.length ?? 0,
          carbs: item?.carbs ?? null,
          grams: item?.portionGrams ?? null,
          reference: item?.referenceDescription ?? null,
          ok: Boolean(item) && within(item.carbs, carbs),
        };
      }
    }
    return row;
  });
  const count = (list, test) => list.filter(test).length;
  const withPortion = rows.filter((r) => r.portion);
  const withDescribe = rows.filter((r) => r.describe);
  const summary = {
    cases: rows.length,
    search: {
      hit: count(rows, (r) => r.search === 'hit'),
      top3: count(rows, (r) => r.top3),
      wrong: count(rows, (r) => r.search === 'wrong'),
      none: count(rows, (r) => r.search === 'none'),
      noneExpected: count(rows, (r) => r.search === 'none' && r.absentOk),
    },
    portion: { cases: withPortion.length, hit: count(withPortion, (r) => r.portion.ok) },
    describe: describeMeal
      ? { cases: withDescribe.length, hit: count(withDescribe, (r) => r.describe.ok) }
      : null,
  };
  return { summary, rows };
}

const percent = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : 'n/a');

function print({ summary, rows }) {
  const { search, portion, describe } = summary;
  console.log(`Food benchmark: ${summary.cases} everyday queries\n`);
  console.log(
    `carbs/100 g, top-1   ${search.hit}/${summary.cases} (${percent(search.hit, summary.cases)})` +
      `   top-3 ${search.top3}/${summary.cases} (${percent(search.top3, summary.cases)})`,
  );
  console.log(
    `  wrong food first   ${search.wrong}   no result ${search.none} (${search.noneExpected} expected: not in USDA)`,
  );
  console.log(
    `portion grams        ${portion.hit}/${portion.cases} (${percent(portion.hit, portion.cases)})`,
  );
  if (describe)
    console.log(
      `describe end-to-end  ${describe.hit}/${describe.cases} (${percent(describe.hit, describe.cases)})`,
    );
  const line = (r) =>
    `  [${r.category}] "${r.q}" expects ${r.expected[0]}–${r.expected[1]} g/100 g → ` +
    (r.top ? `${r.top.description} (${r.top.carbs} g)` : 'no result');
  const section = (title, list, format) => {
    if (!list.length) return;
    console.log(`\n${title} (${list.length})`);
    for (const r of list) console.log(format(r));
  };
  section(
    'WRONG: top result outside the expected carb range',
    rows.filter((r) => r.search === 'wrong'),
    line,
  );
  section(
    'NO RESULT (unexpected)',
    rows.filter((r) => r.search === 'none' && !r.absentOk),
    line,
  );
  section(
    'No result, as expected (not in USDA)',
    rows.filter((r) => r.search === 'none' && r.absentOk),
    line,
  );
  section(
    'PORTION: grams outside the expected weight',
    rows.filter((r) => r.portion && !r.portion.ok),
    (r) =>
      `  "${r.portion.quantity} ${r.portion.unit}" of "${r.q}" expects ${r.portion.expected[0]}–${r.portion.expected[1]} g → ` +
      `${r.portion.grams ?? 'no weight'}${r.portion.grams == null ? '' : ' g'} (${r.top?.description ?? 'no food'})`,
  );
  section(
    'DESCRIBE: carbs outside density × weight',
    rows.filter((r) => r.describe && !r.describe.ok),
    (r) =>
      `  "${r.describe.phrase}" expects ${r.describe.expected[0]}–${r.describe.expected[1]} g carbs → ` +
      (r.describe.items === 1
        ? `${r.describe.carbs} g (${r.describe.grams} g of ${r.describe.reference})`
        : `${r.describe.items} items`),
  );
  if (flags.has('--all')) section('All cases', rows, line);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runBench(flags.has('--holdout') ? holdoutCases : allCases);
  if (flags.has('--json')) console.log(JSON.stringify(result, null, 2));
  else print(result);
  if (flags.has('--strict') && result.summary.search.wrong) process.exitCode = 1;
}
