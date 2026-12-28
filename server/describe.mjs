// Local "describe a meal" engine: free text → USDA-grounded journal items, with no language model.
//
//   "2 eggs, a slice of toast with butter and a glass of orange juice"
//
// 1. Split the text into food phrases (commas, new lines, "and", "with"…), keeping single dishes
//    whole when USDA lists them as one food ("mac and cheese", "rice and beans").
// 2. Read the amount off each phrase (numbers, fractions, number words, household units, sizes).
// 3. Match the food by name in the bundled USDA database and turn the amount into grams with
//    USDA's own household weights.
// 4. Say how sure the number is: a stated, weighed amount gets a tight range; a missing amount
//    falls back to USDA's typical serving with a wide range and a note.
// Items have exactly the shape of the AI path (they are built by the same groundItem).
import { groundItem } from './analysis.mjs';
import { matchFoods, portionFor, searchFoods, stem, typicalGrams } from './foods.mjs';
import { carbConfidence, round } from './nutrition.mjs';

const failure = (message, status) => Object.assign(new Error(message), { status });

const WORD_NUMBERS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
const UNICODE_FRACTIONS = {
  '½': '1/2',
  '¼': '1/4',
  '¾': '3/4',
  '⅓': '1/3',
  '⅔': '2/3',
  '⅛': '1/8',
};
// Units that are a measure wherever they appear ("2 slices pizza", "1 cup rice").
const UNITS =
  'cups?|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|slices?|pieces?|pcs?|fl\\.? ?oz|fluid ounces?|ounces?|oz|grams?|g|kilograms?|kgs?|kg|millilit(?:er|re)s?|mls?|lit(?:er|re)s?|l|pounds?|lbs?|pints?|quarts?|cans?|bottles?|glass(?:es)?|mugs?|bowls?|plates?|handfuls?|scoops?|servings?|portions?|shots?';
// Words that are a measure only before "of" ("a bag of chips"); otherwise they are part of the
// food's name ("granola bar", "fish sticks", "juice box").
const OF_UNITS =
  'bars?|sticks?|box(?:es)?|bags?|packets?|packs?|packages?|pouch(?:es)?|tubes?|cubes?|cartons?|containers?|tubs?|jars?|strips?|wedges?|pats?|links?|patt(?:y|ies)|fillets?|tablets?|squares?|stalks?|ears?|orders?|sides?|cones?|splash(?:es)?|drizzles?|dollops?|spoonfuls?|loaf|loaves|rolls?';
const SIZES = {
  mini: 'miniature',
  miniature: 'miniature',
  small: 'small',
  little: 'small',
  medium: 'medium',
  regular: 'medium',
  large: 'large',
  big: 'large',
  'extra large': 'extra large',
  'extra-large': 'extra large',
  xl: 'extra large',
  jumbo: 'extra large',
};
const SIZE_FACTOR = { miniature: 0.4, small: 0.75, medium: 1, large: 1.3, 'extra large': 1.6 };
// Coffee-shop cup names, in fluid ounces.
const CUP_NAMES = { short: 8, tall: 12, grande: 16, venti: 20 };
// Containers with no fixed size. When USDA has no weight for one, assume this much.
const CONTAINERS = {
  glass: ['cup', 1],
  mug: ['cup', 1.25],
  bowl: ['cup', 1.5],
  plate: ['cup', 2],
  scoop: ['cup', 0.5],
  handful: ['cup', 0.25],
  spoonful: ['tbsp', 1],
  dollop: ['tbsp', 1],
  splash: ['tbsp', 1],
  drizzle: ['tbsp', 1],
  shot: ['fl oz', 1.5],
  can: ['fl oz', 12],
  bottle: ['fl oz', 16.9],
  carton: ['cup', 1],
};
const EXACT_MEASURES = new Set(
  'cup tbsp tsp floz ml l pint quart g kg oz lb'.split(' ').map((unit) => unit),
);
// Dishes named as two foods that USDA lists separately.
const EXPANSIONS = {
  'fish and chips': ['fish, fried', 'french fries'],
  'bangers and mash': ['pork sausage', 'mashed potatoes'],
  'dal bhat': ['dal', 'cooked rice'],
  'steak frites': ['beef steak', 'french fries'],
};
const SOFT_SPLIT = /\s+(?:and|with|plus|&|w\/|on|in|over|topped with|alongside)\s+/g;
const ACCOMPANIES = /^(?:with|w\/|on|in|over|topped with)$/;

function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/'s\b/g, '')
    .replace(/(\d)\s*([½¼¾⅓⅔⅛])/g, '$1 $2')
    .replace(/[½¼¾⅓⅔⅛]/g, (c) => UNICODE_FRACTIONS[c])
    .replace(/×/g, 'x')
    .replace(/\b(\d+) and (?:a half|1\/2)\b/g, (_, n) => `${Number(n) + 0.5}`)
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten) and a half\b/g,
      (_, w) => `${WORD_NUMBERS[w] + 0.5}`,
    )
    .replace(/\bhalf and half\b/g, 'half-and-half')
    .replace(/\b(\d+),(\d{3})\b/g, '$1$2');
}

const FILLER =
  /^(?:(?:i|we)\s+)?(?:just\s+)?(?:had|ate|drank|have|having|eating|got|grabbed)\b|^(?:and|also|then|plus|with|about|around|approximately|approx\.?|roughly|maybe|like|some|the|my|of|for)\b/;
const MEAL_WORDS =
  /\b(?:for|at|as (?:a|my))\s+(?:breakfast|brunch|lunch|dinner|supper|dessert|a snack|snack)\b|\b(?:today|tonight|yesterday|this (?:morning|afternoon|evening)|last night)\b/g;

function clean(phrase) {
  let s = phrase.replace(MEAL_WORDS, ' ').replace(/\s+/g, ' ').trim();
  for (let previous; previous !== s;) {
    previous = s;
    s = s
      .replace(FILLER, '')
      .replace(/^[\s:.\-–•*]+/, '')
      .trim();
  }
  return s.replace(/[\s.!?:]+$/, '');
}

// Read the amount off the front (or the end) of a phrase.
// → { quantity, unit, size, food, vague, article }; quantity is null when none was stated.
export function parseAmount(phrase) {
  let s = clean(normalize(phrase));
  const out = { quantity: null, unit: null, size: null, food: '', vague: false, article: false };
  const eat = (re) => {
    const m = s.match(re);
    if (m) s = s.slice(m[0].length).trim();
    return m;
  };
  let m;
  if ((m = eat(/^(\d+(?:\.\d+)?)\s*(?:-|–|to|or)\s*(\d+(?:\.\d+)?)(?![\d/])/))) {
    out.quantity = (Number(m[1]) + Number(m[2])) / 2;
    out.vague = true;
  } else if ((m = eat(/^(\d+)\s+(\d+)\/(\d+)/)))
    out.quantity = Number(m[1]) + Number(m[2]) / Number(m[3]);
  else if ((m = eat(/^(\d+)\/(\d+)/))) out.quantity = Number(m[1]) / Number(m[2]);
  else if ((m = eat(/^(\d*\.?\d+)/))) out.quantity = Number(m[1]);
  else if ((m = eat(/^half (?:a |an )?dozen\b/))) out.quantity = 6;
  else if ((m = eat(/^(?:a |one )?dozen\b/))) out.quantity = 12;
  else if ((m = eat(/^(?:a |one )?(?:half|1\/2)\b(?: of)?(?: an?\b| the\b)?/))) out.quantity = 0.5;
  else if ((m = eat(/^(?:a |one )?quarter\b(?: of)?(?: an?\b| the\b)?/))) out.quantity = 0.25;
  else if ((m = eat(/^(?:a )?couple\b(?: of)?/))) [out.quantity, out.vague] = [2, true];
  else if ((m = eat(/^(?:a few|several)\b/))) [out.quantity, out.vague] = [3, true];
  else if ((m = eat(new RegExp(`^(${Object.keys(WORD_NUMBERS).join('|')})\\b`))))
    out.quantity = WORD_NUMBERS[m[1]];
  else if ((m = eat(/^an?\b/))) [out.quantity, out.article] = [1, true];
  if (out.quantity !== null && !out.article) eat(/^x\b/);
  if (!(out.quantity > 0) || out.quantity > 5000) out.quantity = out.quantity === null ? null : 1;

  if (
    (m = eat(/^(extra[- ]large|xl|small|little|medium|regular|large|big|mini|miniature|jumbo)\b/))
  )
    out.size = SIZES[m[1]];
  if ((m = eat(/^(short|tall|grande|venti)\b/))) {
    out.unit = 'fl oz';
    out.quantity = (out.quantity ?? 1) * CUP_NAMES[m[1]];
  } else if ((m = eat(new RegExp(`^(${UNITS})(?![a-z])\\.?(?:\\s+of\\b)?`)))) out.unit = m[1];
  else if ((m = eat(new RegExp(`^(${OF_UNITS})\\s+of\\b`)))) out.unit = m[1];
  if (out.unit && out.quantity === null) out.quantity = 1;
  eat(/^of\b/);

  // "rice 1 cup", "chicken breast (150 g)", "banana x2"
  if (out.quantity === null && !out.unit) {
    const tail = s.match(
      new RegExp(`^(.*?[a-z].*?)[\\s,(:\\-–]+(\\d+(?:\\.\\d+)?|\\d+\\/\\d+)\\s*(${UNITS})\\)?$`),
    );
    const times = s.match(/^(.*?[a-z].*?)\s*[\s(]x\s*(\d+)\)?$/);
    if (tail) {
      const [a, b] = tail[2].split('/');
      out.quantity = b ? Number(a) / Number(b) : Number(a);
      out.unit = tail[3];
      s = tail[1];
    } else if (times) {
      out.quantity = Number(times[2]);
      s = times[1];
    }
  }
  out.food = s
    .replace(/[()[\]"]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.-]+|[\s,.-]+$/g, '');
  return out;
}

const MEASURE_WORD = new RegExp(`^(?:${UNITS}|${OF_UNITS})$`);
const singular = (unit) =>
  unit
    .replace(/^fl\.? ?oz$|^fluid ounces?$/, 'fl oz')
    .replace(/^(glass|box|pouch|splash)es$/, '$1')
    .replace(/^patties$/, 'patty')
    .replace(/^loaves$/, 'loaf')
    .replace(/^(?!glass$|splash$)(.{3,})s$/, '$1');

const bare = (label) => label.replace(/^\s*1\s+/, '');
const amountText = (n) => `${round(n)}`.replace(/\.0$/, '');

// Does this USDA portion label name the food itself ("1 banana", "1 medium cookie")?
function ownLabel(label, food) {
  const named = new Set((food.description.toLowerCase().match(/[a-z]+/g) ?? []).map(stem));
  return (label.toLowerCase().match(/[a-z]{3,}/g) ?? []).some((w) => named.has(stem(w)));
}

// Grams for the stated amount, with how far off it may be.
// → { grams, low, high, portion, stated, notes }; low/high are factors on grams.
function resolveGrams(food, amount, accompaniment) {
  const notes = [];
  const { quantity, size } = amount;
  const unit = amount.unit && singular(amount.unit);
  const widen = amount.vague ? 0.2 : 0;
  const done = (grams, spread, portion) => ({
    grams,
    low: 1 - spread - widen,
    high: 1 + spread + widen,
    portion,
    stated: true,
    notes,
  });
  if (unit) {
    const text = `${amountText(quantity)} ${size ? `${size} ` : ''}${amount.unit}`;
    const scale = size && CONTAINERS[unit] ? SIZE_FACTOR[size] : 1;
    const direct = portionFor(food, unit, quantity);
    if (direct) {
      const exact = EXACT_MEASURES.has(unit.replace(' ', '')) || direct.basis === 'weight';
      const spread =
        direct.basis === 'weight' ? 0.05 : exact ? 0.12 : direct.basis === 'usda' ? 0.15 : 0.25;
      return done(direct.grams * scale, spread + (scale === 1 ? 0 : 0.1), text);
    }
    const fallback = CONTAINERS[unit];
    const assumed = fallback && portionFor(food, fallback[0], fallback[1] * quantity * scale);
    if (assumed) {
      notes.push(
        `A ${unit} is not a fixed measure — assumed ${amountText(fallback[1])} ${fallback[0]} each (${round(assumed.grams)} g in total).`,
      );
      return done(assumed.grams, 0.4, text);
    }
    notes.push(`USDA has no weight for “${text}” of this food — assumed a typical serving.`);
  }
  // "a juice box", "2 sugar cubes": a word of the phrase is one of this food's USDA measures.
  const named = new Set((food.description.toLowerCase().match(/[a-z]+/g) ?? []).map(stem));
  const hint =
    !unit &&
    amount.food
      .split(' ')
      .filter((w) => MEASURE_WORD.test(w) && !named.has(stem(w)))
      .map(singular)
      .map((w) => portionFor(food, w, quantity ?? 1))
      .find((p) => p?.basis === 'usda');
  if (hint) return done(hint.grams, 0.15, `${amountText(quantity ?? 1)} × ${bare(hint.label)}`);
  if (unit) {
    // fall through to the typical serving
  } else if (quantity !== null) {
    const single = portionFor(food, size ?? 'each', quantity);
    // "a coffee" names no amount unless USDA lists a single one of the food ("1 banana").
    if (single && (!amount.article || size || ownLabel(single.label ?? '', food))) {
      const spread = single.basis === 'usda' ? 0.15 : 0.25;
      const label = bare(single.label ?? 'each');
      return done(
        single.grams,
        spread,
        quantity === 1 ? `1 ${label}` : `${amountText(quantity)} × ${label}`,
      );
    }
    if (!amount.article)
      notes.push(
        `USDA lists no single-item weight for this food — assumed ${amountText(quantity)} typical serving${quantity === 1 ? '' : 's'}.`,
      );
  } else if (size) {
    const sized = portionFor(food, size, 1);
    // "large banana" is one large banana; "large fries" is a large serving, not one large fry.
    if (sized && (sized.basis === 'usda' || sized.grams >= 0.5 * (typicalGrams(food) ?? 0)))
      return done(sized.grams, sized.basis === 'usda' ? 0.15 : 0.25, `1 ${bare(sized.label)}`);
  }
  // No usable amount: USDA's "quantity not specified" serving, and a wide range.
  const typical =
    typicalGrams(food) ??
    portionFor(food, 'serving', 1)?.grams ??
    portionFor(food, 'each', 1)?.grams ??
    food.portions[0]?.grams ??
    100;
  const count = !unit && quantity !== null ? quantity : 1;
  const grams = round(typical * count * (size ? SIZE_FACTOR[size] : 1));
  const serving = size ? `${size} serving` : 'typical serving';
  if (!notes.length)
    notes.push(
      accompaniment
        ? `No amount given — assumed a ${serving} (${grams} g). As an addition it may be much less.`
        : `No amount given — assumed a ${serving} (${grams} g).`,
    );
  return {
    grams,
    low: accompaniment ? 0.15 : 0.5,
    high: accompaniment ? 1.5 : 1.75,
    portion: count === 1 ? serving : `${amountText(count)} ${serving}s`,
    stated: false,
    notes,
  };
}

// Best USDA record for a food phrase, and how well the phrase names it.
function bestMatch(phrase) {
  const results = matchFoods(phrase, { limit: 10 });
  const top = results[0];
  if (!top) return null;
  const noun = phrase
    .split(/\b(?:with|in|on|from|for)\b/)[0]
    .match(/[a-z0-9]+/g)
    ?.at(-1);
  // The word that says what the food is must be one USDA knows.
  const nounMissing = noun && top.missing.some((w) => stem(w) === stem(noun));
  const ok = !nounMissing && top.headNoun && top.coverage >= 0.5;
  const strong = ok && top.coverage >= 0.999 && !top.missing.length && top.named && top.together;
  return { ...top, ok, strong, results };
}

// Other records for the same food that differ only by sugar: diet/regular, sweetened or not.
const TOGGLES = new Set(
  'diet sugar free unsweetened sweetened presweetened pre regular zero light lite'
    .split(' ')
    .map(stem),
);
const IGNORED = new Set('with and or of no nfs ns as to'.split(' '));
function variantKey(description) {
  const base = [];
  const toggles = [];
  for (const w of description.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (IGNORED.has(w)) continue;
    (TOGGLES.has(stem(w)) ? toggles : base).push(w);
  }
  return { key: [...new Set(base.map(stem))].sort().join(' '), toggles };
}
function variantLabel(toggles) {
  const has = (...words) => words.some((w) => toggles.includes(w));
  if (has('diet')) return 'diet';
  if (has('unsweetened')) return 'unsweetened';
  if (has('free', 'zero')) return 'sugar free';
  if (has('sweetened', 'presweetened', 'pre')) return 'sweetened';
  if (has('light', 'lite')) return 'light';
  return 'regular';
}
function variants(food, grams) {
  const own = variantKey(food.description);
  const seen = new Set([food.id]);
  const found = [];
  for (const query of [
    food.description,
    `${food.description} diet`,
    `${food.description} unsweetened`,
  ])
    for (const other of searchFoods(query, { limit: 8 })) {
      if (seen.has(other.id)) continue;
      seen.add(other.id);
      const theirs = variantKey(other.description);
      if (theirs.key !== own.key || theirs.toggles.join(' ') === own.toggles.join(' ')) continue;
      const mine = ((food.per100g.carbs ?? 0) * grams) / 100;
      const other100 = ((other.per100g.carbs ?? 0) * grams) / 100;
      const gap = Math.abs(mine - other100);
      if (gap < Math.max(5, 0.3 * Math.max(mine, other100))) continue;
      found.push({ food: other, gap, label: variantLabel(theirs.toggles) });
    }
  return found.sort((a, b) => b.gap - a.gap || a.food.id - b.food.id).slice(0, 2);
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const CONFIDENCE = ['low', 'medium', 'high'];
const capAt = (confidence, max) =>
  CONFIDENCE[Math.min(CONFIDENCE.indexOf(confidence), CONFIDENCE.indexOf(max))];

// "1 cup popcorn" when the best record ("Popcorn, NFS") has no cup weight: use an equally good
// match that USDA does give that measure for, so the stated amount is not thrown away.
function measurable(match, amount) {
  const unit = amount.unit && singular(amount.unit);
  const weighs = (food) =>
    portionFor(food, unit, 1) || (CONTAINERS[unit] && portionFor(food, CONTAINERS[unit][0], 1));
  if (!unit || weighs(match.food)) return match;
  const other = match.results.find(
    (r) => r.headNoun && !r.approx && r.coverage >= match.coverage - 0.001 && weighs(r.food),
  );
  return other ? { ...match, ...other, swappedFrom: match.food.description } : match;
}

function buildItem(amount, found, accompaniment) {
  const match = measurable(found, amount);
  const { food } = match;
  const measured = resolveGrams(food, amount, accompaniment);
  const grams = round(measured.grams);
  const name = capitalize(amount.food).slice(0, 100);
  const base = {
    name,
    portion: measured.portion.slice(0, 80),
    carbs: NaN,
    portionGrams: grams,
    portionRange: { min: grams * measured.low, max: grams * measured.high },
    visibility: measured.stated ? 'clear' : 'assumed',
  };
  const item = groundItem(base, food, {});
  item.checks.push(...measured.notes);
  if (match.approx) {
    item.checks.push(
      `USDA has no record for “${amount.food}” — used the closest one: ${food.description}.`,
    );
    item.confidence = 'low';
  } else if (match.coverage < 0.999 || match.missing.length) {
    const ignored = [...new Set([...match.unmatched, ...match.missing])].join(', ');
    item.checks.push(
      `Matched to “${food.description}”${ignored ? `; “${ignored}” was not part of the match` : ''}. Check it is the right food.`,
    );
    item.confidence = capAt(item.confidence, 'medium');
  } else if (match.swappedFrom) {
    item.checks.push(
      `USDA has no weight for that measure of “${match.swappedFrom}” — used ${food.description}.`,
    );
    item.confidence = capAt(item.confidence, 'medium');
  } else if (match.corrected) {
    item.checks.push(`Read “${amount.food}” as ${food.description}.`);
    item.confidence = capAt(item.confidence, 'medium');
  }
  const alternatives = variants(food, grams).map((variant) => {
    const alt = groundItem({ ...base, name: `${name} (${variant.label})` }, variant.food, {});
    alt.checks = [];
    alt.confidence = carbConfidence(alt.carbs, alt.carbsRange, { capped: true });
    return alt;
  });
  if (alternatives.length) item.alternatives = alternatives;
  return { item, assumed: !measured.stated };
}

// One phrase → items, splitting on "and"/"with" only when the whole phrase is not one USDA food.
function resolvePhrase(phrase, accompaniment = false, depth = 0) {
  const amount = parseAmount(phrase);
  if (!/[a-z]/.test(amount.food))
    return { items: [], unmatched: phrase.trim() ? [phrase.trim()] : [] };
  const merge = (parts) => ({
    items: parts.flatMap((part) => part.items),
    unmatched: parts.flatMap((part) => part.unmatched),
  });
  const expansion = EXPANSIONS[amount.food];
  if (expansion) return merge(expansion.map((part) => resolvePhrase(part, false, depth + 1)));
  let whole = bestMatch(amount.food);
  // "1 tube glucose gel", "2 bars chocolate": a container word without "of".
  const lead =
    !amount.unit &&
    amount.quantity !== null &&
    !whole?.strong &&
    amount.food.match(new RegExp(`^(${OF_UNITS})\\s+(.+)$`));
  if (lead) {
    const inner = bestMatch(lead[2]);
    if (inner?.ok && portionFor(inner.food, singular(lead[1]), 1)) {
      Object.assign(amount, { unit: lead[1], food: lead[2] });
      whole = inner;
    }
  }
  const single = () =>
    whole?.ok
      ? { items: [buildItem(amount, whole, accompaniment)], unmatched: [] }
      : { items: [], unmatched: [amount.food] };
  const cuts = [...phrase.matchAll(SOFT_SPLIT)];
  if (!cuts.length || whole?.strong || depth > 6) return single();
  let partial = null;
  for (const cut of cuts) {
    const left = resolvePhrase(phrase.slice(0, cut.index), accompaniment, depth + 1);
    const right = resolvePhrase(
      phrase.slice(cut.index + cut[0].length),
      ACCOMPANIES.test(cut[0].trim()),
      depth + 1,
    );
    const both = merge([left, right]);
    if (!both.unmatched.length && left.items.length && right.items.length) return both;
    if (both.items.length && (!partial || both.unmatched.length < partial.unmatched.length))
      partial = both;
  }
  // Part of the phrase is a food and part is not: count the food and report the rest, rather
  // than quietly matching the whole phrase to the part that was recognised.
  return partial ?? single();
}

const list = (names) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

// Free text → { title, uncertainty, items, grounding, unmatched }. Throws a 422 when no phrase
// matches a food.
export function describeMeal(text) {
  const phrases = normalize(String(text ?? ''))
    .split(/[\n;,+]|\.\s+|\s+then\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const results = phrases.map((phrase) => resolvePhrase(phrase));
  const built = results.flatMap((result) => result.items).slice(0, 20);
  const unmatched = [...new Set(results.flatMap((result) => result.unmatched))].slice(0, 20);
  if (!built.length)
    throw failure(
      'We couldn’t match that to a food in the USDA database. Try plain names with amounts, one food at a time — for example “2 eggs, 1 slice toast, 1 cup orange juice” — or enter the carbs yourself.',
      422,
    );
  const items = built.map((entry) => entry.item);
  const assumed = built.filter((entry) => entry.assumed).map((entry) => entry.item.name);
  const notes = ['Matched by name to USDA foods without AI, so recipes and brands are generic.'];
  if (assumed.length)
    notes.push(
      `No amount was given for ${list(assumed.slice(0, 5))}; a typical serving is assumed.`,
    );
  if (unmatched.length)
    notes.push(`Not recognised and not counted: ${list(unmatched.slice(0, 5))}.`);
  return {
    title: capitalize(list(items.slice(0, 3).map((item) => item.name.toLowerCase()))).slice(0, 100),
    uncertainty: notes.join(' ').slice(0, 1000),
    items,
    grounding: { matched: items.length, total: items.length },
    unmatched,
  };
}
