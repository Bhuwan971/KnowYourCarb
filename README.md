# Carbsy · KnowYourCarb

A carb journal that also keeps glucose and insulin in the same place, built for people who count carbs every day, including people living with Type 1 diabetes. Snap, scan, describe or search a meal to get its carbs; log readings and doses next to it; see what each meal did afterwards. Built with TypeScript, React Native, and Expo SDK 58, for iOS, Android, and the web.

> Carbsy is a logbook and a calculator for arithmetic you already do. It is not a medical device, has not been clinically validated or reviewed by any regulator, and does not replace your care team. Read [Safety](#safety) before using the dose helper.

| Today                                                                                                                           | Trends                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| ![Today: latest glucose, the day's chart with meals and doses, active insulin, and the log](docs/screenshots/today-desktop.jpg) | ![Trends: readings in range against the usual goals, average, GMI, variability and lows](docs/screenshots/trends-desktop.jpg) |

| Describe a meal                                                                                                                                                     | On a phone                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ![A described meal matched to USDA foods, one unrecognised food called out as not counted, and the dose helper's arithmetic](docs/screenshots/describe-desktop.jpg) | <img src="docs/screenshots/today-phone.jpg" alt="Today on a phone" width="260"> |

The screenshots show the built-in sample data and a few test entries, not a real person's readings.

## Run locally

Install [Node.js](https://nodejs.org/) 22.13 or newer (Node 24 recommended), then run these commands in your clone:

```sh
npm ci
cp .env.example .env
npm start
```

For phone testing on a trusted Wi-Fi network, use `npm run start:lan` instead of `npm start`. Open **Expo Go** on your phone and scan the QR code. Keep your computer and phone on the same Wi-Fi. Use an Expo Go version that supports SDK 58. On iPhone, Expo may require signing into the same Expo account on the CLI and Expo Go. See the [Expo setup guide](https://docs.expo.dev/tutorial/create-your-first-app/) and [compatible Expo Go versions](https://expo.dev/go).

For a browser preview:

```sh
npm run web
```

Use Node 22.13 or newer (Node 24 LTS recommended). Camera support requires a phone or a browser with camera access; browser camera capture needs localhost or HTTPS. Importing a photo and trying a sample work without camera access.

## What works

### Carbs

- Log a meal four ways: **snap a photo** (or import one), **scan a barcode**, **describe it** in words ("2 slices of pepperoni pizza and a coke"), or **search** the bundled USDA database and type it in.
- Every food shows **where its numbers came from** (USDA, label, barcode, AI guess or you) and **how solid the estimate is** (solid / good guess / rough guess), with a likely carb range for the whole meal.
- **Quick check** asks the one question that moves the total most, such as "Which one is it? Cola · Diet cola" or "How much rice? ½ · 1 · 1½ · 2 cups". Answers recalculate instantly from USDA data, with no rescan.
- Tap a food to swap look-alikes, pick a USDA household portion, change portions eaten in quarter steps, enter a weight, or override any value.
- "Not quite right?" rescans with your note ("brown rice, about half eaten").
- **Having it again?** logs a past meal in one tap with your corrections. Search also offers your own past foods.

### Glucose and insulin

Onboarding asks what you want to track: Type 1, Type 2, watching glucose, or just carbs. Carbs-only hides everything below.

- **Readings** in mg/dL or mmol/L, with a tag (fasting, before or after a meal, bedtime, overnight, exercise, feeling low) and a note. Each one is coloured and labelled against your own target range (default 70–180 mg/dL / 3.9–10.0 mmol/L).
- **Doses**: mealtime and correction (bolus) and long-acting (basal), with the time taken. Rapid-acting doses feed an **active insulin** estimate.
- **Today** shows the latest reading with how old it is, active insulin, carbs, time in range, a day chart with meals and doses on their own rows under the glucose line, and reminders worth acting on: recheck after a low, a reading that is getting old, a high that has lasted, tonight's long-acting dose not logged yet.
- A low reading brings up plain first-aid steps (fast-acting carbs, recheck in 15 minutes, when to get help). A very high one brings up ketone and sick-day guidance.
- **What it did**: every saved meal shows the reading before it, the highest reading in the three hours after, and where it landed, so you can see how the same meal behaved last time before you dose for it again.
- **Trends** over 7, 14, 30 or 90 days: time in range against the usual goals, average, variability (CV), an estimated A1C (GMI) once there are at least 20 readings over 7 days, a typical-day chart, carbs and insulin per day, the meals followed by the largest rises, and observations such as "often above range in the morning". Observations are worded as things to look at, not instructions.
- **Report**: a one-page summary of any period for an appointment, to print or save as a PDF from the browser, or share as text on a phone.

### Dose helper (optional, off by default)

Switched on in Settings with your own numbers: carb ratio (with optional per-meal ratios), correction factor, target, insulin action time, the smallest step your pen or pump gives, and a largest single dose. On a new meal it then shows the working, line by line:

```
carbs ÷ ratio   +   (glucose − target) ÷ correction factor   −   active insulin
```

- It uses only the numbers you entered. Nothing is learned, predicted or adjusted on your behalf.
- It **will not suggest insulin when the reading is under 70 mg/dL (3.9 mmol/L)**; it tells you to treat the low first. A low from the last four hours with no newer reading after it still counts: no dose is shown until you recheck.
- It works only from entries you logged yourself. The built-in sample data never counts as a reading or as active insulin.
- A meal logged after the fact (more than ten minutes back) gets no suggestion. The card asks what your glucose was and what you took then, and saves both at the meal's time.
- With per-meal ratios, the card names the ratio it used ("your dinner ratio") and lets you switch the meal slot there, because the slot is guessed from the clock.
- It asks for a fresh reading (within 20 minutes) before adding a correction, never exceeds your largest single dose, and rounds to your step.
- Active insulin follows the exponential curve used by the open-source Loop and OpenAPS projects (peak at 75 minutes). Above target it is taken off the correction only; at or under target it is taken off the whole dose.
- The number is a suggestion you can change before logging, and logging it is always a separate tap. If the meal changes after you tapped a suggestion in, the card says so rather than leaving the old number looking current.

### Your data

- Everything stays on the device. No account, no sync, no analytics.
- **Back up everything** to a JSON file and **restore** it on another device (photos are not included). **Export a spreadsheet** (CSV) of meals, readings and doses.
- Load two weeks of sample data to look around, and remove it again without touching your own entries.

## What needs an AI key, and what doesn't

`npm start` runs the app and a small local service together. With **no key at all** you get food search over the bundled USDA database, **describe a meal** (answered by a built-in engine that matches your words to USDA records), barcodes, manual entry, and everything under glucose and insulin. Only **photo estimates** need an AI provider key.

## Connect AI with OpenRouter and Infisical

The photo service supports OpenRouter and direct Gemini. With either provider, capturing or importing a photo automatically estimates food names, portions, calories and total carbs. Values remain editable; check them before saving. Cancel or retry a scan, and reopen saved meals without rescanning.

### Recommended: Infisical secrets

Install the Infisical CLI using its [installation guide](https://infisical.com/docs/cli/overview). In this project folder:

```sh
infisical login
infisical init
```

Select your Infisical project. This creates an ignored `.infisical.json` project link. Keep your own project link local. Alternatively, copy `.infisical.json.example` to `.infisical.json` and replace its project ID after logging in.

Add these values in your Infisical project's **dev** environment at **/**:

| Name                 | Value                                                          |
| -------------------- | -------------------------------------------------------------- |
| `AI_PROVIDER`        | `openrouter`                                                   |
| `OPENROUTER_API_KEY` | Your [OpenRouter API key](https://openrouter.ai/settings/keys) |
| `OPENROUTER_MODEL`   | `google/gemini-2.5-flash` (optional default)                   |
| `USDA_API_KEY`       | Optional, enables USDA Branded Foods barcode lookups           |

The default model supports [images and structured output](https://openrouter.ai/google/gemini-2.5-flash). You can select another OpenRouter model that supports both features. The service requires schema support from the selected endpoint and requests providers that disallow data collection. Provider availability and OpenRouter account policies still apply.

Start everything with:

```sh
npm run start:infisical
# Browser preview:
npm run start:infisical -- --web
# Or start just the photo service:
npm run server:infisical
```

Infisical injects secrets into **only the server process**, not Expo. No secrets are exported to a file, logged by the service, or given an `EXPO_PUBLIC_` prefix. Expo receives the public service URL; the launcher strips provider keys and Infisical credentials and disables Expo's automatic dotenv loading. Do not wrap the entire Expo command in `infisical run`.

To change scope, use `INFISICAL_ENV` and `INFISICAL_SECRET_PATH` in the local `.env` (these values are not secrets). Set `INFISICAL_API_URL` for an EU Cloud or self-hosted instance and log in to that same domain. For a machine identity, supply `INFISICAL_TOKEN` through your host's secret store and set `INFISICAL_PROJECT_ID`; the CLI reads the token from the server environment. Restart after changing secrets. See the [Infisical CLI guide](https://infisical.com/docs/cli/overview).

### Plain local setup

Copy `.env.example` to `.env`, set `OPENROUTER_API_KEY`, and run `npm start` or `npm run web`. Direct Gemini remains available by setting `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, and optionally `GEMINI_MODEL` (default `gemini-3.8-flash`). Keep all provider keys server-only.

The launcher starts Expo and the service together on localhost by default. Pass `--lan` (for example `npm run start:infisical -- --lan`) to use your computer's Wi-Fi address for phone requests. Keep your phone and computer on the same Wi-Fi. With multiple network adapters, override `EXPO_PUBLIC_ANALYSIS_URL=http://YOUR_WIFI_IP:3001`. Remote photo services can also use this variable; Expo tunnels forward Expo only, so remote testing needs an accessible analysis service.

Missing keys, exhausted credits, unrecognizable food, and service errors show a clear retry/manual fallback. A real provider scan still requires your Infisical project, login, and OpenRouter key. Tests use mocked responses; no credentials or provider credits are used by the test suites.

Scans use low reasoning effort and retain nutrition validation. The service gives the entire estimate, including one nutrition correction and the USDA matching call, a shared 90-second deadline; the app stops waiting after 120 seconds, including photo preparation and upload. This leaves room for slower provider responses and a correction pass. Cancelled scans stop upstream work and late results cannot replace manual edits. Restart the photo service after changing its code or configuration.

The service uses the [OpenRouter Chat Completions API](https://openrouter.ai/docs/guides/overview/multimodal/image-understanding) or the [Gemini Interactions API](https://ai.google.dev/api/interactions-api). It validates input and nutrition results, limits request size and rate, and times out requests. Gemini interaction storage is disabled; OpenRouter provider routing disallows data collection. These settings are not a guarantee of zero retention across every service.

This is a **local development server** bound to loopback by default. LAN exposure requires `--lan` in the launcher, or `SERVICE_HOST=0.0.0.0` for a standalone service, and should only be used on trusted Wi-Fi. The service refuses `NODE_ENV=production` until public hosting controls are implemented. At most two uploads/scans run concurrently; incomplete uploads time out after 15 seconds. Before public hosting, add authentication, HTTPS, persistent/distributed rate limiting, monitoring, and a reviewed privacy policy. CORS is configured for local browser preview; edit `ALLOWED_ORIGINS` if you use a different browser origin. Native requests do not use browser CORS. Hosting, cloud accounts, and provider billing are not set up.

## Accuracy and data

Carbsy records **total carbohydrate**, calories, protein and fat, with optional sugar, fiber, added sugar, saturated fat, sodium, potassium, calcium and iron. Sugar and fiber are already included in total carbs. Unknown nutrients stay unknown, never zero.

### How a carb number is made

A photo (or a description, when an AI key is configured) goes through two stages on the server:

1. **Perception (vision or text model).** The model first describes the scene: the plates and their likely size, objects of known size it can use for scale, the camera angle, and any readable label. It then identifies each food and its preparation, writes a USDA-style lookup phrase, says in one sentence how it sized the portion (shown in the app under each food), and estimates the portion twice: as a household measure ("1 cup", "2 slices", "1 can") and as cooked edible grams with a min–max range. The prompt lists the carb-count traps to check on every item (sweetened drinks, sauces and glazes, breading, hidden rice or noodles, cooked versus dry weight). It also gives its own nutrition estimate, but only as a **cross-check**. For ambiguous look-alikes that differ in carbs (regular vs diet, juice vs water, flour vs corn tortilla), it lists alternatives.
2. **Grounding (USDA FoodData Central).** For each food, and each alternative, the server retrieves candidates from a bundled database of **12,826 USDA foods**: FNDDS 2021–2023 (foods as eaten, including mixed dishes such as curries, pizza and pad thai) and SR Legacy (basic foods). A text-only matching call picks the record that matches the food _and its preparation_, or none. It may only choose IDs the server offered. Nutrition is then calculated as **USDA per-100 g composition × grams**. When the household measure matches a USDA portion (e.g. FNDDS "1 cup, cooked" white rice = 163 g), USDA's weight replaces the photo's gram guess.

Safeguards:

- **Cross-check.** If the USDA result and the model's independent estimate disagree substantially, the food is flagged ("check the food type and amount"), its confidence drops to _rough_, and its range widens to include both.
- **Measure vs weight.** If the household measure and the gram estimate disagree by more than 2×, they are averaged and flagged.
- **Labels.** Readable labels and barcodes bypass the database and use label values.
- **No match.** Unmatched foods stay explicit **AI guesses**.
- **Matching failure.** If the matching call fails or invents an ID, the server tries its own deterministic match. It accepts one only when every word of the lookup is covered, the record adds nothing that changes the carbs, the preparation does not contradict it, and no equally plausible record has different carbs. Confidence is then capped at "good guess". Otherwise the photo estimate is returned, labelled as unmatched.
- **Validation.** Nutrient bounds, sugar/fiber ⊂ carbs, mass balance and energy plausibility are validated. One correction pass is allowed, and values are never silently clamped.

### Describing a meal without AI

A typed description is answered by a built-in engine when there is no AI key, when `TEXT_ENGINE=local`, or when the AI call fails:

1. The text is split into foods ("2 eggs, 1 slice of toast with butter and a can of cola" → four foods) and each amount is parsed: digits, fractions, number words, "a couple of", weights, volumes, sizes.
2. Each food is matched to a USDA record by a search that weighs the head noun, preparation words, negations ("no sugar", "diet") and synonyms (chapati → roti, soda → soft drink).
3. The amount becomes grams from USDA's own portion weights for that record ("1 cup, cooked", "1 medium", "1 slice"). With no amount, USDA's typical serving is used, flagged, and given a wide range.
4. **Nothing is guessed.** Words the engine does not recognise are listed back as "Not counted" and left out of the total, so you can add them yourself. Look-alikes with different carbs (cola / diet cola) come back as alternatives for Quick check.

It reads English, knows generic foods and dishes but not brands or restaurant menus, and cannot know your recipe.

### Corrections and additions to USDA data

`server/data/extra-foods.json` holds the few places where the bundled USDA data would mislead a carb count. Each entry states its source, and the app labels these foods "Reference" instead of "USDA".

- **Glucose tablets** (4 g carbohydrate each) and **glucose gel** (15 g per tube), from standard manufacturer labels. USDA does not list them, and they are the first thing logged when treating a low. Check them against your own package.
- **Paneer.** USDA's survey record lists 22.5 g carbs per 100 g, several times what packaged paneer declares (about 1–5 g). The app uses 3.6 g from branded label data, shows a "check your package" note, and widens the range to 1–12.4 g per 100 g.
- **Rice cake.** The bundled survey record weighs "1 cake" at 3 g (a mini cake); USDA SR Legacy's 9 g for a full-size cake is used.

Foods USDA does not have at all (for example lassi, poha, khichdi, gulab jamun, sel roti) return no match, not the nearest wrong food.

### Measured: matching and portions

`npm run bench:foods` runs everyday food names through the search and the describe engine and checks them against expected carb densities and portion weights written from USDA references. No AI is involved, so it runs anywhere.

| Set                         | Engine                               | Right food first (carbs per 100 g in range) | Portion weight in range |
| --------------------------- | ------------------------------------ | ------------------------------------------- | ----------------------- |
| 335 queries used for tuning | before this work                     | 273 (81.5%)                                 | 54 / 101                |
| 335 queries used for tuning | now                                  | 328 (97.9%)                                 | 99 / 101                |
| 105 held-out queries        | before                               | 83 (79.0%)                                  | 3 / 10                  |
| 105 held-out queries        | first run, before any fixes for them | 89 (84.8%)                                  | 9 / 10                  |
| 105 held-out queries        | now (`-- --holdout`)                 | 102 (97.1%)                                 | 10 / 10                 |

Read these with care. The expectations were written by the same process that tuned the engine, some expected ranges were widened where USDA's value for the right food sat just outside the first guess, and the held-out set stopped being unseen once its failures were fixed. **84.8% is the honest figure for foods the engine was not tuned on.** The benchmark measures whether a typed name reaches the right USDA record and weight. It does not measure photo accuracy, and it says nothing about how close USDA's generic record is to the meal on your plate.

**Confidence** describes the carb number only: how wide its interval is, in grams and relative to the estimate. Ranges are assumption ranges, **not statistically calibrated confidence intervals**.

### Data sources

| Source                                                                                                                               | Used for                                                         | Setup                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [USDA FNDDS 2021–2023](https://fdc.nal.usda.gov/download-datasets) + SR Legacy (`server/data/usda-foods.json`, retrieved 2026-10-17) | Grounding photo/description estimates; food search               | Bundled. Rebuild with `npm run build:foods -- --fndds <dir> --sr <dir> --out server/data/usda-foods.json` from the USDA CSV downloads |
| [USDA Branded Foods](https://fdc.nal.usda.gov/api-guide)                                                                             | Barcode lookup (manufacturer label data), branded search results | Optional `USDA_API_KEY` ([free key](https://fdc.nal.usda.gov/api-key-signup)) in server secrets                                       |
| [Open Food Facts](https://world.openfoodfacts.org/)                                                                                  | Barcode lookup (crowdsourced; worldwide coverage)                | None                                                                                                                                  |

Barcodes query both product databases at once and prefer USDA's manufacturer data. Impossible label data, such as more than 100 g of carbs per 100 g, is rejected rather than shown. Drinks are reported per 100 ml and scaled as ml ≈ g.

### Limits

A single photo cannot reliably reveal weight, recipe or amount eaten. Grounding removes the model's _nutrient recall_ as an error source, but **portion estimation and food identification remain the dominant errors** ([image-based dietary assessment research](https://pmc.ncbi.nlm.nih.gov/articles/PMC7686022/)). That is why Quick check asks about amounts and look-alikes, and why it targets the carb-heaviest uncertainty first.

No measured photo accuracy rate has been established yet, and the changes to the photo prompt in this version (scene description, sizing notes, carb-trap checklist) have only been run against mocked model responses, not a live model. A proper benchmark would use independently weighed portions (for example [Nutrition5k](https://github.com/google-research-datasets/Nutrition5k)), measure per-food and meal-level absolute carb error, and separate identification error from portion error. For reliable counting, weigh food or use labels, barcodes or known recipes. **Do not use a photo estimate alone for medication decisions.** Carbsy shows the confidence of every estimate next to the dose helper for this reason.

On native devices, saved photos are copied out of the temporary camera cache into the app's document directory. Metadata is written only after photo persistence succeeds. Browser photos are compressed JPEG data URIs stored with the local journal. Clearing browser data or uninstalling the app deletes local data. The JSON backup contains meals, readings, doses and settings, **not photos**. There is no cloud sync or encryption layer in this version: anyone who can unlock the device or read the backup file can read the health data in it.

## Safety

- **Not a medical device.** Carbsy has not been clinically validated, and no regulator has reviewed it. In several jurisdictions software that calculates insulin doses is regulated as a medical device (for example FDA-cleared bolus calculators in the US and CE-marked ones in the EU). The dose helper here is arithmetic on numbers you supply, shown with its working; distributing it to the public may still need a regulatory assessment. Treat this repository as a personal and development tool until that is done.
- **Your numbers come from your care team.** Carb ratio, correction factor, target and action time are individual. The app ships with none of them filled in and the helper stays off until you enter them.
- **Check the inputs.** A suggestion is only as good as the carb count, the reading and the dose log behind it. A missed dose entry means active insulin is under-counted; a rough carb estimate means a rough dose.
- **Not covered:** exercise, illness, alcohol, fat- and protein-heavy meals, extended or split boluses, pump basal rates, pregnancy, and children's dosing are not modelled. Active insulin counts only doses logged in the app.
- **Readings are typed in.** There is no CGM or meter connection yet, so reminders depend on what has been logged. Do not rely on the app to alert you to a low.
- **Emergencies.** For a severe low, loss of consciousness, or signs of ketoacidosis, use your emergency plan and call your local emergency number.
- The glucose statistics follow published consensus conventions (time-in-range bands at 54 / 70 / 180 / 250 mg/dL, GMI = 3.31 + 0.02392 × mean mg/dL, variability target CV ≤ 36%). They were implemented from memory of those publications and covered by unit tests for the arithmetic, not checked line by line against the source documents.

## Validate

```sh
npm run typecheck
npm run lint
npm test
npm run bench:foods
```

`npm test` runs the Node suite: 251 tests, no network, no keys. One of them, the Infisical launcher check, is skipped on Windows. It covers:

- **Carbs**: USDA grounding against the real bundled database, household-portion weights, the local describe-a-meal engine, deterministic matching when the model's pick is missing, corrections and their cautions, cross-check flags, label bypass, barcode sources, food search, deadlines and secret isolation.
- **Glucose**: unit conversion both ways, zones, statistics, GMI's minimum-data rule, trends.
- **Insulin**: the active-insulin curve, dose arithmetic line by line, the under-70 refusal, the cap and rounding, what counts as a fresh reading, and that sample data never feeds a dose.
- **Insights and data**: reminders, patterns, meal impact, sample data, backup round-trip, spreadsheet export (including formula-injection guards), the printable report, and settings that survive a save untouched.
- **Server**: mocked provider responses for missing credentials, malformed data, unrecognisable food, CORS and safe upstream errors.

`npm run bench:foods` prints the matching and portion figures in [Measured](#measured-matching-and-portions).

An independent read-only review of the glucose and insulin screens found ten bugs after the first build (a stale clock hiding a just-logged reading, sample data feeding the dose arithmetic, settings drifting on each save in mmol/L, and others). Each is fixed and covered by `tests/review-fixes.test.mjs` where the logic is testable without a browser.

Not validated: real provider output (no key was available, so every model response in these tests is mocked), accuracy against weighed meals, and anything on a physical device (camera, haptics, the share sheet).

### Browser tests

Two Playwright suites start and stop their own isolated previews. They use ports 8081 and 8082 unless `PLAYWRIGHT_PORT` says otherwise. Install Chromium once, or point the suites at a browser you already have with `PLAYWRIGHT_CHANNEL` (for example `msedge` or `chrome`):

```sh
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" npm run test:ui
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" npm run test:ai

# or, with an installed browser
PLAYWRIGHT_CHANNEL=msedge npm run test:ui
PLAYWRIGHT_CHANNEL=msedge npm run test:ai
```

- `npm run test:ui`: 54 tests, each run at a desktop and a phone size (108 in all), against a seeded journal and a fixed clock. Onboarding, logging and editing readings and doses, lows and rechecks, typed meals, the dose helper (ratios, corrections, active insulin, the cap, after-the-fact meals, sample data never feeding a dose), settings in both units, backup, restore and spreadsheet export, the report, and a walk through every screen checking that nothing overflows sideways or logs an error.
- `npm run test:ai`: 15 tests of the photo and describe flows with every request to the service answered by the test: import and camera scans, rescans, refused, failed, hung and cancelled scans, incomplete answers, described meals, the dose worked out from an estimate, food search, typed barcodes and the Settings service check. These never call a provider.

The suites do not cover the browser's print dialog (the call is checked, not the dialog), barcode scanning through the camera, a denied camera permission, the quick portion questions, or anything native.

To work on the UI without AI credits, `node scripts/mock-service.mjs` runs the real service with a canned "AI": database search, USDA grounding, barcodes and validation are real. Then start Expo with `EXPO_PUBLIC_ANALYSIS_URL=http://localhost:3001 npx expo start --web`. Browser camera coverage uses a simulated camera feed. Actual provider accuracy and physical-device camera/haptics have not been verified.

The SDK 58 update removes the vulnerable router URL decoder and updates the certificate and Xcode dependencies. The current audit still reports 8 affected entries (3 high, 5 low), rooted in Zod 3 and deepmerge in Expo tooling. These are documented in the publication review; no unsafe major-version overrides are applied. Keep development servers private and avoid `npm audit fix --force`. The lockfile is included.

## Project layout

- `src/app/`: Expo Router screens and layouts
- `src/components/`: shared UI, shell and navigation, scanner, charts (`charts/`), and meal review (`meal/`: food cards, quick check, food search, result hero, dose card)
- `src/state/`: serialized local journal persistence
- `src/lib/`: domain types and calculations with no React in them: `glucose.ts` (units, zones, statistics), `insulin.ts` (active insulin, dose arithmetic), `insights.ts` (reminders, patterns, meal impact), `report.ts` (printable summary), `exporting.ts` (backup and CSV), plus photo storage, sample data, and the analysis client
- `server/`: Node service. `analysis.mjs` (perception → USDA grounding pipeline), `foods.mjs` (USDA database search), `sources.mjs` (barcode databases), `nutrition.mjs` (consistency checks), `data/` (bundled USDA foods)
- `tests/`: calculation, server, and browser tests

Design: a field notebook crossed with an instrument panel. Warm paper background, deep evergreen for the headline cards, one lime accent, no outlines (panels, fields and chips are told apart by tone and space; a ring appears only on the field being typed in), Instrument Serif for numbers and headings, Geist for text, and Geist Mono for labels. Glucose zones are distinguished by marker shape and label as well as colour, and no chart uses two y-axes. Animations respect reduced-motion settings; haptics are optional. Food preview photos are bundled locally from Unsplash ([salad](https://images.unsplash.com/photo-1546069901-ba9599a7e63c), [breakfast](https://images.unsplash.com/photo-1525351484163-7529414344d8), [berries](https://images.unsplash.com/photo-1464965911861-746a04b4bca6)). Sample food values are illustrative and don't claim to describe the stock photos accurately.

## Contributing, security, and licensing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and checks and [SECURITY.md](SECURITY.md) for private vulnerability reporting and secret handling. The source uses the existing [MIT license](LICENSE); third-party data, photos, and fonts retain their own terms in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The [publication review](docs/open-source-review.md) records the review scope and remaining release considerations. This repository is a local development application; publishing the source does not make its unauthenticated analysis service suitable for public hosting.
