// USDA FoodData Central lookup (FNDDS survey foods + SR Legacy), built by scripts/build-food-db.mjs.
// Loaded lazily; a missing data file degrades to an empty database instead of throwing.
import { readFileSync } from 'node:fs';

const DATA_FILE = process.env.FOOD_DB_PATH || new URL('./data/usda-foods.json', import.meta.url);
// A handful of diabetes essentials USDA does not list (glucose tablets, glucose gel). Label values,
// each with its source. Only loaded next to the real database.
const EXTRA_FILE = new URL('./data/extra-foods.json', import.meta.url);
const STOP = new Set(
  'a an and or of the in on with w to from for as by at nfs ns not than other type made is are be it its no'.split(
    ' ',
  ),
);
// Boilerplate SR Legacy appends to many descriptions; it says nothing about the food.
const BOILERPLATE = /\((includes?|formerly)[^)]*\)/gi;
const HEAD_BONUS = [1.5, 1.2];
const FNDDS_BOOST = 1.08;
const OZ = 28.35;
const MASS = { g: 1, gram: 1, kg: 1000, oz: OZ, lb: 453.59, pound: 453.59 };
const VOLUME_ML = {
  cup: 236.59,
  tbsp: 14.79,
  tsp: 4.93,
  floz: 29.57,
  ml: 1,
  l: 1000,
  pint: 473.18,
  quart: 946.35,
};

// Query-side synonyms for common meal words. `self` scales the literal word (0 drops it);
// alternatives are phrases in USDA wording with a weight. Keys are lowercase words with stopwords
// removed; plural and singular forms share a key. `approx` marks a nearest-record stand-in for a
// dish USDA does not list, which callers surface as "closest USDA record". An entry with `self: 0`
// and no alternatives is a name USDA lacks whose literal match would be a different food.
const NONE = { self: 0, alts: [] };
const to = (phrase, self = 0) => ({ self, alts: [[phrase, 1]] });
const near = (phrase) => ({ self: 0, alts: [[phrase, 1]], approx: true });
const cola = {
  self: 0.2,
  alts: [
    ['soft drink cola', 1],
    ['cola', 0.9],
  ],
};
const dal = {
  alts: [
    ['dal', 1],
    ['lentil curry', 0.7],
  ],
  self: 0,
};
const roti = {
  self: 1,
  alts: [
    ['chappatti roti', 1],
    ['chapati roti', 0.95],
  ],
};
const dumpling = to('wonton dumpling pot sticker steamed');
const SYNONYMS = {
  // --- everyday words and British / regional names
  fries: { self: 0.5, alts: [['french fries', 1]] },
  bbq: to('barbecue'),
  'cheese puffs': to('cheese flavored corn snacks'),
  'cheese curls': to('cheese flavored corn snacks'),
  chips: {
    self: 0.6,
    alts: [
      ['potato chips', 1],
      ['tortilla chips', 0.8],
    ],
  },
  crisps: { self: 0.3, alts: [['potato chips', 1]] },
  soda: {
    self: 0.8,
    alts: [
      ['soft drink', 1],
      ['carbonated beverage', 0.9],
    ],
  },
  pop: { self: 0.3, alts: [['soft drink', 1]] },
  'fizzy drink': to('soft drink'),
  'soft drink': { alts: [['carbonated beverage', 0.9]] },
  cola: { self: 0.8, alts: [['soft drink cola', 1]] },
  oatmeal: { alts: [['oats cooked', 0.9]] },
  porridge: { self: 0.5, alts: [['oatmeal', 1]] },
  toast: { self: 0.7, alts: [['bread toasted', 1]] },
  spaghetti: { alts: [['pasta', 0.85]] },
  pasta: {
    alts: [
      ['spaghetti', 0.9],
      ['macaroni', 0.85],
      ['noodles', 0.8],
    ],
  },
  noodles: { alts: [['pasta', 0.8]] },
  'mac cheese': { alts: [['macaroni cheese', 1]] },
  ketchup: { self: 0.5, alts: [['catsup', 1]] },
  yoghurt: { self: 0.3, alts: [['yogurt', 1]] },
  donut: { self: 0.5, alts: [['doughnut', 1]] },
  burger: { self: 0.6, alts: [['hamburger', 1]] },
  prawns: { self: 0.5, alts: [['shrimp', 1]] },
  aubergine: { self: 0.3, alts: [['eggplant', 1]] },
  courgette: {
    self: 0.3,
    alts: [
      ['zucchini', 1],
      ['summer squash green', 0.95],
    ],
  },
  zucchini: { alts: [['summer squash green', 0.95]] },
  skim: { alts: [['fat free skim', 1]] },
  nonfat: { alts: [['fat free', 1]] },
  garbanzo: { alts: [['chickpeas', 1]] },
  oj: { self: 0.2, alts: [['orange juice', 1]] },
  omelette: { self: 0.5, alts: [['omelet', 1]] },
  milkshake: to('milk shake'),
  jam: { alts: [['jam jelly', 0.9]] },
  sweets: { self: 0.3, alts: [['candy', 1]] },
  jello: to('gelatin dessert'),
  'jell o': to('gelatin dessert'),
  blt: to('bacon lettuce tomato sandwich'),
  pbj: to('peanut butter jelly sandwich'),
  'pb j': to('peanut butter jelly sandwich'),
  'string cheese': to('cheese mozzarella', 0.2),
  'cheese stick': { self: 0.6, alts: [['cheese mozzarella', 0.9]] },
  'chocolate bar': to('chocolate candy', 0.3),
  'candy bar': to('chocolate candy', 0.3),
  'gummy bear': to('candy gummy'),
  'gummy worm': to('candy gummy'),
  gummies: to('candy gummy', 0.3),
  'jelly bean': to('candies jellybeans'),
  'juice box': to('fruit juice'),
  'spring roll': to('egg roll'),
  'sweet tea': to('tea iced brewed black pre sweetened sugar'),
  'baba ganoush': to('eggplant dip'),
  'baba ghanoush': to('eggplant dip'),
  'baba ganouj': to('eggplant dip'),
  zero: {
    self: 0.3,
    alts: [
      ['diet', 1],
      ['sugar free', 0.9],
    ],
  },
  'zero sugar': {
    self: 0,
    alts: [
      ['diet', 1],
      ['sugar free', 0.9],
    ],
  },
  sugarfree: to('sugar free'),
  'glucose tab': to('glucose tablets'),
  'dextrose tablet': to('glucose tablets'),
  'dextrose tab': to('glucose tablets'),
  'glucose tube': to('glucose gel'),
  // --- brands people type instead of the food
  coke: cola,
  cocacola: cola,
  pepsi: cola,
  sprite: to('soft drink fruit flavored caffeine free'),
  '7up': to('soft drink fruit flavored caffeine free'),
  'dr pepper': to('soft drink pepper type'),
  powerade: { self: 0.5, alts: [['sports drink', 1]] },
  frappuccino: to('frozen coffee drink'),
  frappe: to('frozen coffee drink'),
  oreo: to('cookie chocolate sandwich', 0.3),
  snickers: { self: 1, alts: [['candies snickers bar', 1]] },
  nutella: to('chocolate hazelnut spread'),
  'pop tart': to('toaster pastries'),
  'rice krispies': to('cereals crispy rice', 0.3),
  doritos: to('tortilla chips'),
  pringles: to('potato chips'),
  // --- South Asian and other world foods, mapped to the USDA record for the same dish
  'tikka masala': { self: 0.3, alts: [['curry', 1]] },
  masala: { self: 0.5, alts: [['curry', 1]] },
  tikka: { self: 0.5, alts: [['curry', 1]] },
  korma: { self: 0.5, alts: [['curry', 1]] },
  vindaloo: { self: 0.5, alts: [['curry', 1]] },
  'butter chicken': { self: 0.5, alts: [['chicken curry', 1]] },
  dal,
  dahl: dal,
  daal: dal,
  dhal: dal,
  roti,
  chapati: roti,
  chapatti: roti,
  chappati: roti,
  chappatti: roti,
  phulka: roti,
  poori: to('bread puri'),
  momo: dumpling,
  gyoza: dumpling,
  potsticker: dumpling,
  dumpling: { self: 1, alts: [['wonton dumpling pot sticker', 0.9]] },
  aloo: to('potato'),
  alu: to('potato'),
  gobi: to('cauliflower'),
  chana: to('chickpeas'),
  chole: to('chickpeas'),
  palak: { self: 1, alts: [['spinach', 0.8]] },
  saag: { self: 0.3, alts: [['spinach', 1]] },
  kheer: to('pudding rice'),
  udon: to('noodles cooked'),
  chai: { self: 1, alts: [['tea hot milk', 0.8]] },
  'masala chai': to('tea hot milk'),
  // Nearest USDA record for dishes it does not list (flagged approximate).
  'chana masala': near('lentil curry'),
  'chole masala': near('lentil curry'),
  'chickpea curry': near('lentil curry'),
  rajma: near('lentil curry'),
  'aloo gobi': near('vegetable curry'),
  'potato curry': near('vegetable curry'),
  'aloo curry': near('vegetable curry'),
  'cauliflower curry': near('vegetable curry'),
  'spinach curry': near('vegetable curry'),
  'eggplant curry': near('vegetable curry'),
  'okra curry': near('vegetable curry'),
  'pea curry': near('vegetable curry'),
  'mushroom curry': near('vegetable curry'),
  raita: near('tzatziki dip'),
  // Names USDA has no record for; the literal match would be a different food ("poha" is
  // USDA's alias for groundcherries, not flattened rice).
  poha: NONE,
  lassi: NONE,
  khichdi: NONE,
  'gulab jamun': NONE,
  jalebi: NONE,
  upma: NONE,
  thukpa: NONE,
  'sel roti': NONE,
  'fish chips': NONE,
  'thai tea': NONE,
  'thai iced tea': NONE,
};
// Multi-word brand spellings folded to one token on both sides before tokenizing.
const FOLD = [
  [/\bm\s*&\s*m(?:'?s)?\b/g, 'mnms'],
  [/\bcoca[\s-]?cola\b/g, 'cocacola'],
  [/\b7[\s-]?up\b/g, '7up'],
];

// Light suffix stemmer, consistent for both index and query: fries/fried/fry -> fri,
// eggs -> egg, tomatoes -> tomato, berries/berry -> berri, cookies/cookie -> cooki.
export function stem(word) {
  let w = word;
  if (w.length < 3 || /\d/.test(w)) return w;
  if (w.length > 4 && /ie[sd]$/.test(w)) w = w.slice(0, -3) + 'i';
  else if (/(ch|sh|x|z|ss)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('oes')) w = w.slice(0, -2);
  else if (w.length > 3 && /[^su]s$/.test(w)) w = w.slice(0, -1);
  else if (w.length > 3 && /[^e]ed$/.test(w)) w = w.slice(0, -2);
  if (w.length > 2 && w.endsWith('e')) w = w.slice(0, -1);
  else if (w.length > 2 && w.endsWith('y')) w = w.slice(0, -1) + 'i';
  if (w.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1);
  return w;
}

const fold = (text) => {
  let s = text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  for (const [pattern, replacement] of FOLD) s = s.replace(pattern, replacement);
  return s.replace(/&/g, ' and ');
};
const words = (text) => fold(text).match(/[a-z0-9]+/g) ?? [];
const tokens = (text) =>
  words(text)
    .filter((w) => !STOP.has(w))
    .map(stem);
const stems = (list) => new Set(list.split(' ').map(stem));
const SYNONYM_KEYS = new Map(
  Object.entries(SYNONYMS).map(([key, value]) => [tokens(key).join(' '), value]),
);
const SYNONYM_WORDS = new Set([...SYNONYM_KEYS.keys()].flatMap((key) => key.split(' ')));

// A form the person did not ask for. A bare "pear" means a fresh pear rather than canned or dried,
// "sour cream" the regular one rather than light, "rice" cooked rather than a dry mix, "cola" the
// regular one rather than diet. Unmatched marked words push a record down the ranking, and the
// automatic matcher refuses a record that carries one the query did not name.
const MARKED = stems(
  'canned dried dry dehydrated frozen pickled light lite diet dietetic reduced low lowfat nonfat free imitation powder powdered mix concentrate condensed uncooked unprepared unreconstituted substitute baby toddler infant flavored sweetened bottled meal entree flourless',
);
// The plain, default form: costs nothing when the query does not mention it.
const NEUTRAL = stems('plain regular fresh whole cooked prepared commercially unsweetened');
// Words that describe added fat, salt or enrichment, which barely move carbohydrate. The
// automatic matcher tolerates these as unmatched extras (on top of NEUTRAL).
const CARB_NEUTRAL = stems(
  'fat added oil butter margarine salt salted unsalted enriched unenriched fortified boiled drained without caffeine decaffeinated commercially prepared home recipe',
);
// Preparation words that contradict each other. A record carrying the opposite of a word in the
// query (or in the described preparation) is never matched automatically.
const OPPOSITES = [
  [
    'cooked boiled steamed baked roasted fried grilled toasted prepared',
    'raw dry dried uncooked unprepared mix',
  ],
  ['fried breaded battered', 'boiled steamed baked grilled roasted raw'],
  ['diet', 'regular'],
  ['sweetened sugar', 'unsweetened'],
  ['whole', 'skim nonfat'],
].map(([a, b]) => [stems(a), stems(b)]);

// Leaving off a sauce, dressing or added fat is still the plain food ("grilled without sauce",
// "skin not eaten"); leaving out a main ingredient ("no noodles", "no cheese", "no bun") is a
// special version nobody asked for.
const PLAIN_WITHOUT = stems('sauce dressing gravy syrup topping fat added butter oil salt eaten');
// Preparation that changes carbohydrate. When the described preparation says one of these, a
// record that does not say it too is a different food (fried rice, breaded chicken, diet cola).
const CARB_PREPARATION = stems(
  'diet zero unsweetened sweetened breaded battered fried glazed candied frosted stuffed',
);
const NEGATE = new Set(['no', 'without', 'not', 'non']);
const NOUN_END = new Set(['with', 'from', 'in', 'on', 'for']);
// Tokens of one comma segment. Words after "no"/"without"/"not"/"other than" are negated
// ("!chees") so "Pizza, no cheese" never matches "cheese pizza". FNDDS "NS as to ..." segments only name
// what is unspecified, so they are neither matchable nor penalized; they and "NFS" mark the
// generic default entry. "from ..." segments name a source (frozen, restaurant) and are soft.
// `noun` is the phrase head: the last word before with/from/in ("spaghetti" in "spaghetti
// with meat sauce", "sauce" in "spaghetti sauce with meat"). `main` counts the tokens before
// that preposition; the rest are accompaniments. `groups` are "or" alternatives ("chicken or
// turkey", "dumpling or pot sticker"): naming one of them covers the others.
function segmentTokens(text) {
  const ws = words(text);
  if (ws[0] === 'ns' && ws[1] === 'as' && ws[2] === 'to')
    return { tokens: [], raw: [], main: 0, groups: [], generic: true };
  const tokens = [];
  const raw = [];
  const groups = [];
  let negated = 0;
  let noun;
  let main = null;
  let group = null;
  let previous;
  for (const w of ws) {
    if (NEGATE.has(w) || (w === 'than' && previous === 'other'))
      negated = w === 'non' ? 1 : Infinity;
    else if (w === 'with') negated = 0;
    previous = w;
    if (NOUN_END.has(w)) {
      if (main === null) main = tokens.length;
      group = null;
    }
    if (w === 'or' && tokens.length && !negated && main === null) {
      group = groups.find((g) => g.includes(tokens.at(-1)));
      if (!group) groups.push((group = [tokens.at(-1)]));
    }
    if (STOP.has(w) || NEGATE.has(w)) continue;
    const t = negated > 0 ? '!' + stem(w) : stem(w);
    tokens.push(t);
    raw.push(negated > 0 ? '!' + w : w);
    if (group && !negated) group.push(t);
    if (main === null && !negated && !/^\d+$/.test(t)) noun = t;
    if (negated > 0) negated--;
  }
  return {
    tokens,
    raw,
    noun,
    main: main ?? tokens.length,
    groups,
    generic: ws.includes('nfs'),
    soft: ws[0] === 'from',
  };
}
// FNDDS component entries ("Topping from cheese pizza", "Sauce as ingredient in ...").
const COMPONENT = /^topping from\b|\bas ingredient\b/i;

let db;
function load() {
  if (db) return db;
  let raw;
  try {
    raw = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`USDA food database unavailable: ${error.message}`);
    raw = { nutrients: [], foods: [] };
  }
  const rows = raw.foods.slice();
  const sources = new Map();
  // Corrections to single USDA records: a caution to show, and a carb span per 100 g to widen
  // the range with.
  const cautions = new Map();
  if (rows.length)
    try {
      const extra = JSON.parse(readFileSync(EXTRA_FILE, 'utf8'));
      for (const food of extra.foods) {
        rows.push([
          food.id,
          food.description,
          'extra',
          raw.nutrients.map((name) => food.per100g[name] ?? null),
          food.portions,
        ]);
        sources.set(food.id, food.source);
      }
      // A correction replaces what it names and keeps the rest of the USDA record. Replaced
      // nutrition is no longer USDA's, so the record is relabelled as an extra.
      for (const fix of extra.corrections ?? []) {
        const row = rows.find((candidate) => candidate[0] === fix.id);
        if (!row) continue;
        if (fix.per100g) {
          row[2] = 'extra';
          row[3] = raw.nutrients.map((name) => fix.per100g[name] ?? null);
        }
        if (fix.portions) {
          const replaced = new Set(fix.portions.map(([label]) => label));
          row[4] = [...fix.portions, ...row[4].filter(([label]) => !replaced.has(label))];
        }
        if (fix.source) sources.set(fix.id, fix.source);
        if (fix.caution || fix.carbsPer100gRange)
          cautions.set(fix.id, { note: fix.caution, carbsRange: fix.carbsPer100gRange });
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn(`Extra foods unavailable: ${error.message}`);
    }
  db = {
    nutrients: raw.nutrients,
    datasets: raw.datasets ?? [],
    rows,
    usdaCount: raw.foods.length,
    sources,
    cautions,
    byId: new Map(),
  };
  rows.forEach((row, i) => db.byId.set(row[0], i));
  return db;
}

function buildIndex() {
  const d = load();
  if (d.docs) return d;
  const postings = new Map();
  d.docs = d.rows.map((row, i) => {
    // Parenthetical aliases and brand examples become their own segments, so "Chickpeas
    // (garbanzo beans, bengal gram)" is still named "chickpeas".
    const clean = row[1].replace(BOILERPLATE, ' ').replace(/[()]/g, ',');
    const seq = [];
    const segAt = [];
    const mainAt = [];
    const segment = new Map();
    const soft = new Set();
    const nouns = new Set();
    const headNouns = new Set();
    const mainTokens = new Set();
    const groupOf = new Map();
    let generic = false;
    let head;
    let noun;
    clean.split(',').forEach((part, s) => {
      const seg = segmentTokens(part);
      generic ||= seg.generic;
      // "Cake or cupcake": either alternative is the noun.
      const segNouns = seg.noun
        ? (seg.groups.find((group) => group.includes(seg.noun)) ?? [seg.noun])
        : [];
      if (!head && seg.tokens.length) {
        head = seg.tokens.slice(0, seg.main).filter((t) => !/^\d+$/.test(t));
        noun = seg.noun;
        for (const t of segNouns) headNouns.add(t);
      }
      for (const t of segNouns) nouns.add(t);
      for (const group of seg.groups) for (const t of group) groupOf.set(t, group);
      seg.tokens.forEach((t, position) => {
        seq.push(t);
        segAt.push(s);
        mainAt.push(position < seg.main);
        if (seg.soft) soft.add(t);
        if (position < seg.main && !seg.soft) mainTokens.add(t);
        if (!segment.has(t)) segment.set(t, s);
      });
    });
    for (const t of segment.keys()) {
      let list = postings.get(t);
      if (!list) postings.set(t, (list = []));
      list.push(i);
    }
    const key = [...new Set(words(clean).map(stem))].sort().join(' ');
    // The nouns of the household measures USDA lists for this food ("1 cube", "1 juice box").
    const measures = new Set();
    for (const [label] of row[4]) {
      const noun = label
        .toLowerCase()
        .split(/[,(/]/)[0]
        .match(/[a-z]{3,}/g)
        ?.at(-1);
      if (noun) measures.add(stem(noun));
    }
    return {
      measures,
      seq,
      segAt,
      mainAt,
      segment,
      head: head ?? [],
      noun,
      nouns,
      headNouns,
      // Tokens that only ever follow with/in/on/from: accompaniments, not the food's name.
      minor: new Set([...segment.keys()].filter((t) => !mainTokens.has(t))),
      soft,
      groupOf,
      key,
      generic,
      fndds: row[2] === 'fndds',
      component: COMPONENT.test(clean),
    };
  });
  const n = d.rows.length;
  d.postings = postings;
  d.idf = new Map([...postings].map(([t, list]) => [t, Math.log(1 + n / list.length)]));
  d.vocab = [...postings.keys()].filter((t) => !t.startsWith('!'));
  d.resolved = new Map();
  d.compounds = new Map();
  d.twins = new Map();
  return d;
}

// One insertion, deletion, substitution or transposition apart.
function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length)
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    );
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

// Resolve a query token to an indexed one: exact, else the most common prefix completion (typing
// in progress: "banan"), else a one-letter typo of a word with five or more letters ("brocoli").
// Returns [token, kind] with kind 'exact' | 'prefix' | 'typo', or null.
function resolveToken(d, t, loose = true) {
  if (d.postings.has(t)) return [t, 'exact'];
  if (!loose || t.length < 3 || t.startsWith('!') || /\d/.test(t)) return null;
  if (d.resolved.has(t)) return d.resolved.get(t);
  const common = (a, b) => (!b || d.postings.get(a).length > d.postings.get(b).length ? a : b);
  let best = null;
  let kind = 'prefix';
  for (const v of d.vocab) if (v.startsWith(t)) best = common(v, best);
  if (!best && t.length >= 5) {
    kind = 'typo';
    let sameStart = false;
    for (const v of d.vocab) {
      if (v.length < 4 || !oneEditApart(t, v)) continue;
      // A slip in the first letter is rarer than one inside the word.
      const starts = v[0] === t[0];
      if (starts && !sameStart) [best, sameStart] = [v, true];
      else if (starts === sameStart) best = common(v, best);
    }
  }
  const result = best ? [best, kind] : null;
  d.resolved.set(t, result);
  return result;
}

// "meatloaf" → "meat loaf", "cornbread" → "corn bread": a word that USDA writes as two, adjacent
// in that order inside one name.
function splitCompound(d, t) {
  if (t.length < 6 || /\d/.test(t)) return null;
  if (d.compounds.has(t)) return d.compounds.get(t);
  let result = null;
  for (let k = 3; k <= t.length - 3 && !result; k++) {
    const a = stem(t.slice(0, k));
    const b = stem(t.slice(k));
    const [listA, listB] = [d.postings.get(a), d.postings.get(b)];
    if (!listA || !listB) continue;
    const inB = new Set(listB);
    for (const i of listA) {
      if (!inB.has(i)) continue;
      const { seq, segAt } = d.docs[i];
      const p = seq.indexOf(a);
      if (seq[p + 1] === b && segAt[p] === segAt[p + 1]) {
        result = [a, b];
        break;
      }
    }
  }
  d.compounds.set(t, result);
  return result;
}

// A word in only one or two records that is one letter from a far more common word is probably
// that word misspelled (USDA itself lists "Bluberries, canned").
function commonTwin(d, t) {
  const own = d.postings.get(t)?.length;
  if (!own || own > 2 || t.length < 5) return null;
  if (d.twins.has(t)) return d.twins.get(t);
  let best = null;
  for (const v of d.vocab) {
    if (v[0] !== t[0] || d.postings.get(v).length < 20 * own || !oneEditApart(t, v)) continue;
    if (!best || d.postings.get(v).length > d.postings.get(best).length) best = v;
  }
  d.twins.set(t, best);
  return best;
}

function parseQuery(d, query) {
  const seg = segmentTokens(query.replace(/[,()]/g, ' '));
  const { raw } = seg;
  let corrected = false;
  // Fix typos and unfinished words first, so "zuchini" still reaches the synonyms of "zucchini".
  const stemmed = seg.tokens.map((t) => {
    if (SYNONYM_WORDS.has(t)) return t;
    const found = resolveToken(d, t);
    if (!found || found[1] === 'exact') return t;
    corrected = true;
    return found[0];
  });
  // "with cream cheese" on its own has no main food: treat everything as the food.
  const mainCount = seg.main || stemmed.length;
  const terms = [];
  const missing = [];
  let approx = false;
  for (let i = 0; i < raw.length;) {
    let len = Math.min(3, raw.length - i);
    while (len > 1 && !SYNONYM_KEYS.has(stemmed.slice(i, i + len).join(' '))) len--;
    const syn = SYNONYM_KEYS.get(stemmed.slice(i, i + len).join(' '));
    const alts = [];
    if (syn?.self !== 0)
      alts.push({ tokens: stemmed.slice(i, i + len), weight: syn?.self ?? 1, literal: true });
    for (const [alt, weight] of syn?.alts ?? []) alts.push({ tokens: tokens(alt), weight });
    if (!syn && len === 1) {
      const parts = splitCompound(d, stemmed[i]);
      if (parts) alts.push({ tokens: parts, weight: 0.9 });
      const twin = commonTwin(d, stemmed[i]);
      if (twin) alts.push({ tokens: [twin], weight: 1 });
    }
    const usable = [];
    for (const alt of alts) {
      const found = alt.tokens.map((t) => resolveToken(d, t, false));
      const kept = found.filter(Boolean);
      if (!kept.length) continue;
      const resolved = kept.map(([t]) => t);
      usable.push({
        ...alt,
        tokens: resolved,
        // Weighted by how much of the alternative exists in the index at all.
        weight: alt.weight * (kept.length / found.length),
        ideal: resolved.reduce((sum, t) => sum + d.idf.get(t), 0),
      });
    }
    const minor = i >= mainCount;
    if (usable.length) {
      const literal = usable.find((a) => a.literal);
      const ideal = literal?.ideal ?? Math.max(...usable.map((a) => a.ideal));
      // Accompaniments ("with cream cheese") count half: the first food named decides the match.
      terms.push({
        alts: usable,
        ideal,
        weight: minor ? 0.5 : 1,
        minor,
        words: raw.slice(i, i + len),
      });
      approx ||= Boolean(syn?.approx);
    } else missing.push(...raw.slice(i, i + len));
    i += len;
  }
  const main = terms.filter((term) => !term.minor);
  const literalTokens = (list) =>
    new Set(list.flatMap((term) => term.alts.flatMap((a) => a.tokens)));
  return {
    terms,
    missing,
    approx,
    corrected,
    noun: terms.length > 1 ? seg.noun && resolveToken(d, seg.noun)?.[0] : undefined,
    mainTokens: literalTokens(main),
    minorTokens: literalTokens(terms.filter((term) => term.minor)),
    stems: new Set(stemmed),
  };
}

function scoreDoc(d, doc, query, totalIdeal) {
  const { terms } = query;
  const matched = new Set();
  let value = 0;
  let covered = 0;
  const best = [];
  const hits = [];
  for (const term of terms) {
    let top = { value: 0, frac: 0, tokens: [] };
    for (const alt of term.alts) {
      let plain = 0;
      let boosted = 0;
      const hit = [];
      for (const t of alt.tokens) {
        const s = doc.segment.get(t);
        if (s === undefined) continue;
        const idf = d.idf.get(t);
        plain += idf;
        // A word of the food's name in the query that is only an accompaniment in the record
        // ("egg" in "Macaroni with cheese and egg" for "egg noodles") is a weak match.
        boosted += idf * (!term.minor && doc.minor.has(t) ? 0.7 : (HEAD_BONUS[s] ?? 1));
        hit.push(t);
      }
      if (!hit.length) continue;
      const frac = (plain / alt.ideal) * (hit.length / alt.tokens.length) * alt.weight;
      const v = frac * term.ideal * (boosted / plain);
      if (v > top.value) top = { value: v, frac: Math.min(1, frac), tokens: hit };
    }
    // "sugar cube", "juice box", "pizza slice": the word is one of this food's own measures.
    if (
      !top.value &&
      term.alts.some((alt) => alt.literal && alt.tokens.every((t) => doc.measures.has(t)))
    )
      top = { value: 0.3 * term.ideal, frac: 0.6, tokens: [] };
    value += top.value * term.weight;
    covered += top.frac * term.ideal * term.weight;
    best.push(top.tokens);
    hits.push(top.frac);
    for (const t of top.tokens) matched.add(t);
  }
  if (!matched.size) return null;
  const coverage = covered / totalIdeal;
  // Naming one "or" alternative covers the rest of its group.
  const excused = (t) => doc.groupOf.get(t)?.some((other) => matched.has(other));
  let unmatched = 0;
  let marked = 0;
  let addition = false;
  const extras = [];
  for (const t of doc.segment.keys()) {
    if (matched.has(t) || /^\d+$/.test(t) || excused(t)) continue;
    extras.push(t);
    if (t.startsWith('!')) {
      if (PLAIN_WITHOUT.has(t.slice(1))) continue;
      marked++;
      unmatched += d.idf.get(t.slice(1)) ?? 3;
      continue;
    }
    // "Pasta with sauce" for "pasta": the record adds a component nobody asked for.
    if (doc.minor.has(t) && !doc.soft.has(t)) addition = true;
    if (NEUTRAL.has(t) || (t === 'raw' && doc.fndds)) continue;
    unmatched += d.idf.get(t) * (doc.soft.has(t) ? 0.3 : 1);
    if (MARKED.has(t)) marked++;
  }
  // Consecutive query terms that are adjacent in the description: in query order ("spaghetti
  // with meat sauce") counts fully, reversed across a comma ("Pizza, cheese" for "cheese pizza")
  // partly. Reversed inside one name is a different food ("Chocolate milk" for "milk chocolate");
  // across "with" it is not ("Pizza with pepperoni" for "pepperoni pizza").
  // Unnamed "or" alternatives are skipped: "Chicken or turkey salad" reads "chicken salad".
  const order = doc.groupOf.size
    ? doc.seq.map((_, p) => p).filter((p) => matched.has(doc.seq[p]) || !excused(doc.seq[p]))
    : null;
  const count = order ? order.length : doc.seq.length;
  const at = (k) => (order ? order[k] : k);
  let adjacent = 0;
  let flipped = false;
  for (let i = 1; i < best.length; i++) {
    let pair = 0;
    let reversedInPhrase = false;
    for (let k = 0; k < count; k++) {
      const p = at(k);
      if (!best[i - 1].includes(doc.seq[p])) continue;
      if (k + 1 < count && best[i].includes(doc.seq[at(k + 1)])) pair = 1;
      else if (k > 0 && best[i].includes(doc.seq[at(k - 1)])) {
        pair = Math.max(pair, 0.4);
        if (doc.segAt[at(k - 1)] === doc.segAt[p] && doc.mainAt[p]) reversedInPhrase = true;
      }
    }
    if (pair < 1 && reversedInPhrase) flipped = true;
    adjacent += pair;
  }
  // The first segment is the food's name. Covering all of it is a strong signal; covering only
  // part of it ("Whiskey and ginger ale" for "ginger ale", "Sweet potato" for "potato") means a
  // different food that merely contains the words.
  let headTotal = 0;
  let headHit = 0;
  let headAny = false;
  const openGroups = new Set();
  for (const t of doc.head) {
    const idf = d.idf.get(t);
    const group = doc.groupOf.get(t);
    if (matched.has(t)) {
      headTotal += idf;
      headHit += idf;
      headAny = true;
    } else if (excused(t)) continue;
    // "Taco or tostada salad": the alternatives count as one missing word, not two.
    else if (!group || !openGroups.has(group)) {
      headTotal += idf;
      if (group) openGroups.add(group);
    }
  }
  const headCovered = doc.head.length > 0 && headHit >= headTotal - 1e-9;
  const headPartial = headAny && !headCovered ? Math.max(0.35, (headHit / headTotal) ** 1.5) : 1;
  const nounBonus = !query.noun
    ? 1
    : doc.headNouns.has(query.noun)
      ? 1.3
      : doc.nouns.has(query.noun)
        ? 1.2
        : 1;
  // "Pancake syrup" for "pancakes with syrup": the record is the accompaniment, not the food.
  const accompaniment =
    doc.noun && query.minorTokens.has(doc.noun) && !query.mainTokens.has(doc.noun) ? 0.2 : 1;
  const score =
    (value *
      coverage ** 2 *
      (1 + (0.5 * adjacent) / Math.max(1, best.length - 1)) *
      (flipped ? 0.6 : 1) *
      (headCovered ? 1.25 : 1) *
      headPartial *
      (doc.generic ? 1.2 : 1) *
      nounBonus *
      accompaniment *
      (addition ? 0.85 : 1) *
      Math.max(0.45, 0.8 ** marked) *
      (doc.component ? 0.6 : 1)) /
    (1 + 0.035 * unmatched + 0.01 * doc.seq.length);
  return { score, coverage, hits, headCovered, extras, matched };
}

function toFood(d, i) {
  const [id, description, dataset, values, portions] = d.rows[i];
  const per100g = {};
  d.nutrients.forEach((name, n) => {
    if (values[n] != null) per100g[name] = values[n];
  });
  const food = {
    id,
    description,
    dataset,
    per100g,
    portions: portions.map(([label, grams]) => ({ label, grams })),
  };
  if (d.sources.has(id)) food.source = d.sources.get(id);
  const caution = d.cautions.get(id);
  if (caution?.note) food.caution = caution.note;
  if (caution?.carbsRange) food.carbsPer100gRange = caution.carbsRange;
  return food;
}

// Number of USDA foods (the few label-based extras are not counted).
export function foodCount() {
  return load().usdaCount;
}

export function getFood(id) {
  const d = load();
  const i = d.byId.get(Number(id));
  return i === undefined ? undefined : toFood(d, i);
}

// Ranked matches with the evidence behind each score. `missing` lists query words that exist
// nowhere in the database; `unmatched` the query words this record does not cover.
function rank(query, { limit = 8, dataset } = {}) {
  if (typeof query !== 'string' || !query.trim()) return { results: [], missing: [] };
  const d = buildIndex();
  if (!d.rows.length) return { results: [], missing: [] };
  const parsed = parseQuery(d, query);
  const { terms } = parsed;
  if (!terms.length) return { results: [], missing: parsed.missing, parsed };
  const totalIdeal = terms.reduce((sum, t) => sum + t.ideal * t.weight, 0);
  const candidates = new Set();
  for (const term of terms)
    for (const alt of term.alts)
      for (const t of alt.tokens) for (const i of d.postings.get(t)) candidates.add(i);
  const scored = [];
  for (const i of candidates) {
    if (dataset && d.rows[i][2] !== dataset) continue;
    const detail = scoreDoc(d, d.docs[i], parsed, totalIdeal);
    if (!detail) continue;
    if (d.rows[i][2] !== 'sr') detail.score *= FNDDS_BOOST;
    scored.push([i, detail]);
  }
  scored.sort((a, b) => b[1].score - a[1].score || a[0] - b[0]);
  const seen = new Set();
  const results = [];
  for (const [i, detail] of scored) {
    const key = d.docs[i].key;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      food: { ...toFood(d, i), score: Math.round(detail.score * 1000) / 1000 },
      doc: d.docs[i],
      ...detail,
      unmatched: terms.filter((_, t) => detail.hits[t] < 0.5).flatMap((term) => term.words),
    });
    if (results.length >= limit) break;
  }
  return { results, missing: parsed.missing, parsed };
}

export function searchFoods(query, options) {
  return rank(query, options).results.map((result) => result.food);
}

// Like searchFoods, with what each match does and does not cover. Used by the local "describe a
// meal" engine to decide whether a phrase really names the record it found.
//   coverage   share of the query's information the record matches (1 = every word)
//   unmatched  query words the record does not contain; missing: words no USDA record contains
//   approx     the match came from a nearest-record synonym ("chana masala" → lentil curry)
//   corrected  a word was completed or spell-corrected to find it
//   headNoun   whether the phrase's last food word (its head noun) is part of the match
//   named      every word of the record's own name is in the phrase
//   together   the matched words sit in one part of the record's name ("Beans and rice"), not
//              scattered over its qualifiers ("Milk, chocolate, lowfat, reduced sugar")
export function matchFoods(query, options) {
  const { results, missing, parsed } = rank(query, options);
  return results.map((result) => ({
    food: result.food,
    coverage: Math.round(result.coverage * 1000) / 1000,
    unmatched: result.unmatched,
    missing,
    approx: parsed.approx,
    corrected: parsed.corrected,
    headNoun: result.hits.length > 0 && result.hits[lastMain(parsed.terms)] >= 0.5,
    named: result.headCovered,
    together: new Set([...result.matched].map((t) => result.doc.segment.get(t))).size === 1,
  }));
}
const lastMain = (terms) => {
  for (let i = terms.length - 1; i >= 0; i--) if (!terms[i].minor) return i;
  return terms.length - 1;
};

// ---------------------------------------------------------------------------------------------
// Automatic matching without a language model. Accepts the top result only when it is the same
// food for carbohydrate purposes; otherwise returns null and the caller keeps its own estimate.
//   1. Every word of the search phrase exists in the database and is in the record (so "chicken
//      curry" never becomes plain chicken, "rice, cooked" never dry rice, "diet cola" never
//      regular cola). No typo corrections, no nearest-record stand-ins.
//   2. The record is named by the phrase: every word of its name segment is in the phrase.
//   3. The record adds nothing that changes the food: its extra words may only describe the
//      default form or added fat/salt. A marked form the phrase did not ask for (diet, dry, mix,
//      canned, sweetened…) or anything else (a second ingredient, "with rice") rejects it.
//   4. Nothing in the record contradicts the phrase or the described preparation (cooked vs
//      raw/dry, fried vs boiled, diet vs regular, sweetened vs unsweetened), and a preparation
//      that changes carbohydrate (fried, breaded, sweetened, diet…) is named by the record too.
//   5. No equally plausible record disagrees on carbohydrate: any other result that also passes
//      1–4 and scores within 25% of the top must be within 15% (or 2 g/100 g) of its carbs.
// ---------------------------------------------------------------------------------------------
function plausible(result, parsed, preparation) {
  if (result.coverage < 0.999 || !result.headCovered) return false;
  const { doc } = result;
  for (const t of result.extras) {
    if (t.startsWith('!')) continue;
    if (doc.soft.has(t) && !MARKED.has(t)) continue;
    if (NEUTRAL.has(t) || CARB_NEUTRAL.has(t) || (t === 'raw' && doc.fndds)) continue;
    return false;
  }
  for (const t of preparation) if (CARB_PREPARATION.has(t) && !doc.segment.has(t)) return false;
  const said = new Set([...parsed.stems, ...preparation]);
  for (const [a, b] of OPPOSITES)
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ]) {
      if (![...mine].some((t) => said.has(t))) continue;
      // A word both sides list ("baked" is cooked, and the opposite of fried) only contradicts
      // when the phrase does not say it itself.
      if ([...theirs].some((t) => doc.segment.has(t) && !said.has(t))) return false;
    }
  return true;
}

export function confidentMatch(search, { preparation = '', dataset } = {}) {
  const { results, missing, parsed } = rank(search, { limit: 12, dataset });
  if (!results.length || missing.length || parsed.approx || parsed.corrected) return null;
  const prep = new Set(/^unknown$/i.test(preparation.trim()) ? [] : tokens(preparation));
  const [top, ...rest] = results;
  if (!plausible(top, parsed, prep)) return null;
  const carbs = top.food.per100g.carbs ?? 0;
  for (const other of rest) {
    if (other.score < top.score * 0.75) break;
    if (!plausible(other, parsed, prep)) continue;
    const gap = Math.abs((other.food.per100g.carbs ?? 0) - carbs);
    if (gap > Math.max(2, 0.15 * carbs)) return null;
  }
  return top.food;
}

const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const BARE_UNITS = ['g', 'kg', 'lb', 'oz', 'ml', 'l', 'tsp', 'tbsp', 'floz', 'pint', 'quart'];
// Split "1 1/2 cups" into 1.5 and the normalized unit words ["cup"].
function parseMeasure(text) {
  let s = String(text)
    .toLowerCase()
    .replace(/[½¼¾⅓⅔⅛]/g, (c) => ` ${FRACTIONS[c]} `)
    .replace(/"/g, ' in ')
    .trim();
  let amount = null;
  const m = s.match(
    /^(\d+(?:\.\d+)?)\s+(\d+)\/(\d+)|^(\d+)\/(\d+)|^(\d*\.?\d+)\s+(0?\.\d+)|^(\d*\.?\d+)/,
  );
  if (m) {
    if (m[1]) amount = Number(m[1]) + Number(m[2]) / Number(m[3]);
    else if (m[4]) amount = Number(m[4]) / Number(m[5]);
    else if (m[6]) amount = Number(m[6]) + Number(m[7]);
    else amount = Number(m[8]);
    s = s.slice(m[0].length);
  }
  const unit = (part) =>
    part
      .replace(/\bfl(uid)?\.?\s*(ounces?|oz)\b/g, ' floz ')
      .replace(/\b(tablespoons?|tbsps?|tbs|tbl)\b/g, ' tbsp ')
      .replace(/\b(teaspoons?|tsps?)\b/g, ' tsp ')
      .replace(/\b(ounces?|oz)\b/g, ' oz ')
      .replace(/\b(grams?|gm|gr)\b/g, ' g ')
      .replace(/\b(kilograms?|kgs?)\b/g, ' kg ')
      .replace(/\b(pounds?|lbs?)\b/g, ' lb ')
      .replace(/\b(milliliters?|millilitres?|mls?)\b/g, ' ml ')
      .replace(/\b(liters?|litres?)\b/g, ' l ')
      .replace(/\b(pints?|pts?)\b/g, ' pint ')
      .replace(/\b(quarts?|qts?)\b/g, ' quart ')
      .replace(/\b(servings?|portions?)\b/g, ' serving ');
  const norm = (part) =>
    (unit(part).match(/[a-z0-9]+/g) ?? [])
      .filter((w) => !STOP.has(w))
      .map((w) => (BARE_UNITS.includes(w) ? w : stem(w)));
  return { amount, words: norm(s), main: norm(s.split(/[,(]/)[0]) };
}

const same = (a, b) => a.length === b.length && a.every((w, i) => w === b[i]);
const round1 = (v) => Math.round(v * 10) / 10;

// Size words on portion labels, folded to five sizes.
const SIZE_OF = {};
for (const [size, list] of Object.entries({
  miniature: 'miniature mini bite tiny fun snack silver dollar',
  small: 'small thin individual slider junior',
  medium: 'medium regular standard average normal',
  large: 'large big thick',
  'extra large': 'extra jumbo xl king giant',
}))
  for (const word of list.split(' ')) SIZE_OF[stem(word)] = size;
const SIZE_FILLER = stems('size sized any');
const SIZE_SCALE = { miniature: 0.35, small: 0.75, medium: 1, large: 1.3, 'extra large': 1.6 };
// Units that mean "one of them" rather than a measure.
const COUNT_UNITS = stems('each item piece pc pcs whole unit count ea');
// Label nouns that stand for the food itself whatever it is.
const SELF_NOUNS = stems('item piece fruit whole each unit order drink vegetable');
const UNIT_ALIASES = { [stem('slice')]: ['piece'], [stem('piece')]: ['slice'] };

function portionsOf(food) {
  return (food?.portions ?? []).map((p) => ({
    ...parseMeasure(p.label),
    label: p.label,
    grams: p.grams,
  }));
}

// Best portion label for a unit ("cup", "slice", "can"). `strict` only accepts labels that are
// that unit ("1 cup", "1 cup, cooked"), not ones that merely mention it.
function labelMatch(portions, words, strict = false) {
  const isServing = same(words, ['serving']);
  let best = null;
  let bestRank = 0;
  for (const p of portions) {
    let rank = 0;
    if (same(p.words, words)) rank = 4;
    // FNDDS "1 medium or regular slice" is the typical slice; "1 slice, crust not eaten" is not.
    else if (words.every((w) => p.words.includes(w)) && /\b(medium|regular)\b/.test(p.label))
      rank = 3.5;
    else if (same(p.main, words)) rank = 3;
    else if (words.every((w, i) => p.main[i] === w)) rank = 2;
    else if (words.every((w) => p.words.includes(w))) rank = 1;
    if (isServing && same(p.words, ['quantiti', 'specifi'])) rank = 5;
    if (strict && rank < 3) continue;
    // Among equally good labels the plain one is the standard ("1 juice box", not "1 fun size box").
    if (rank && !p.main.some((w) => SIZE_OF[w])) rank += 0.1;
    if (rank > bestRank) [best, bestRank] = [p, rank];
  }
  return best;
}

// One of the food itself: "1 banana", "1 medium cookie", "1 regular" (bagel), "1 item", "1 fruit".
// Labels that name a different measure (cup, slice, bag) or a different thing are not candidates.
function singleOf(food, portions, size) {
  const named = new Set(tokens(food.description.replace(/[()]/g, ' ')));
  const pool = [];
  for (const p of portions) {
    if (!p.main.length || /\d/.test(p.main.join(''))) continue;
    const sizes = new Set(p.main.map((w) => SIZE_OF[w]).filter(Boolean));
    const core = p.main.filter((w) => !SIZE_OF[w] && !SIZE_FILLER.has(w));
    const own = core.length > 0 && core.every((w) => named.has(w));
    const generic = core.length > 0 && core.every((w) => SELF_NOUNS.has(w) || named.has(w));
    if (!own && !generic && !(core.length === 0 && sizes.size)) continue;
    pool.push({
      ...p,
      sizes,
      tier: own || !core.length ? 0 : 1,
      perOne: p.grams / (p.amount || 1),
    });
  }
  if (!pool.length) return null;
  const pick = (test) =>
    pool.filter(test).sort((a, b) => a.tier - b.tier || a.sizes.size - b.sizes.size)[0];
  // USDA's "medium"/"regular" is the typical one; an unsized "1 muffin" can be a mini.
  const medium = () => pick((p) => p.sizes.has('medium')) ?? pick((p) => !p.sizes.size) ?? null;
  if (size) {
    const exact = pick((p) => p.sizes.has(size));
    if (exact) return { grams: exact.perOne, label: exact.label, basis: 'usda' };
    const base = medium();
    if (!base) return null;
    return { grams: base.perOne * SIZE_SCALE[size], label: base.label, basis: 'scaled' };
  }
  const base = medium();
  if (base) return { grams: base.perOne, label: base.label, basis: 'usda' };
  // Only sized labels exist ("1 small", "1 large"): take the middle of what USDA lists.
  const sorted = pool.filter((p) => p.tier === 0).sort((a, b) => a.perOne - b.perOne);
  if (!sorted.length) return null;
  const middle = sorted[Math.floor((sorted.length - 1) / 2)];
  return { grams: middle.perOne, label: middle.label, basis: 'scaled' };
}

// Resolve `quantity` × `unit` of a food to grams, saying how it was resolved.
//   basis 'weight'  a stated mass ("150 g", "2 oz")
//         'usda'    a USDA household portion for this food ("1 cup, cooked", "1 banana")
//         'volume'  converted from another USDA volume portion (tbsp from a cup weight)
//         'scaled'  a USDA portion scaled for size ("large banana" where USDA lists one banana)
// Returns null when USDA has no weight for that measure of this food.
export function portionFor(food, unit, quantity = 1) {
  const f = typeof food === 'object' && food ? food : getFood(food);
  if (!Number.isFinite(quantity) || quantity < 0 || unit == null) return null;
  const want = parseMeasure(unit);
  const count = (want.amount ?? 1) * quantity;
  if (!want.words.length) return null;
  const done = (grams, label, basis) => ({ grams: round1(grams * count), label, basis });
  if (want.words.length === 1 && MASS[want.words[0]])
    return done(MASS[want.words[0]], null, 'weight');
  const portions = portionsOf(f);
  const per = (p, basis = 'usda') => done(p.grams / (p.amount || 1), p.label, basis);
  const sizes = want.words.map((w) => SIZE_OF[w]);
  const bareSize = sizes.every(Boolean) ? sizes[0] : null;
  const counting = want.words.every((w) => COUNT_UNITS.has(w));
  if (bareSize || counting) {
    const exact = labelMatch(portions, want.words, true);
    if (exact) return per(exact);
    const single = f && singleOf(f, portions, bareSize);
    if (single?.basis === 'usda') return done(single.grams, single.label, 'usda');
    const loose = labelMatch(portions, want.words);
    if (loose) return per(loose);
    if (single) return done(single.grams, single.label, single.basis);
  } else {
    const best = labelMatch(portions, want.words);
    if (best) return per(best);
  }
  for (const alias of UNIT_ALIASES[want.words.join(' ')] ?? []) {
    const other = labelMatch(portions, [stem(alias)]);
    if (other) return per(other);
  }
  // Volume fallback: convert through any plain volume portion (e.g. tbsp from a cup weight).
  const ml = want.words.length === 1 && VOLUME_ML[want.words[0]];
  if (ml) {
    const ref = portions.find((p) => p.main.length === 1 && VOLUME_ML[p.main[0]]);
    if (ref)
      return done(
        (ref.grams / (ref.amount || 1) / VOLUME_ML[ref.main[0]]) * ml,
        ref.label,
        'volume',
      );
  }
  return null;
}

// Grams for `quantity` x `unit` of a food (object from getFood/searchFoods, or an FDC id).
export function gramsFor(food, unit, quantity = 1) {
  return portionFor(food, unit, quantity)?.grams ?? null;
}

// USDA's "quantity not specified" weight: the amount it assumes when a survey respondent names a
// food without saying how much.
export function typicalGrams(food) {
  return food?.portions.find((p) => /^quantity not specified$/i.test(p.label))?.grams ?? null;
}
