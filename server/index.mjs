import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { estimate, validateInput } from './analysis.mjs';
import { describeMeal } from './describe.mjs';
import { serviceRuntime } from './runtime.mjs';
import { analysisConfig } from './config.mjs';
import { foodCount, getFood, searchFoods } from './foods.mjs';
import { lookupBarcode, searchBranded } from './sources.mjs';
const MAX_BODY = 6_100_000;
// A typed description is at most 600 characters plus a 300 character note.
const MAX_TEXT_BODY = 8192;
const NOT_CONNECTED =
  'AI estimates aren’t connected yet. Once connected, a snap automatically fills in calories and carbs. You can enter them yourself for now.';
function readJson(req, uploadTimeoutMs, maxBody = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let failed = false;
    const timer = setTimeout(() => {
      failed = true;
      chunks.length = 0;
      reject(Object.assign(new Error('Upload took too long. Please try again.'), { status: 408 }));
    }, uploadTimeoutMs);
    timer.unref();
    const clear = () => clearTimeout(timer);
    req.once('end', clear);
    req.once('error', clear);
    req.once('aborted', clear);
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > maxBody) {
        failed = true;
        clear();
        chunks.length = 0;
        reject(
          Object.assign(new Error('This photo is too large. Please use a smaller photo.'), {
            status: 413,
          }),
        );
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid request.'), { status: 400 }));
      }
    });
    req.on('error', reject);
    req.on('aborted', () =>
      reject(Object.assign(new Error('Request cancelled.'), { status: 400 })),
    );
  });
}
export function createApp({
  provider = analysisConfig().provider,
  apiKey = analysisConfig().apiKey,
  model = analysisConfig().model,
  matchModel = analysisConfig().matchModel,
  usdaKey = analysisConfig().usdaKey,
  reasoningEffort = analysisConfig().reasoningEffort,
  textEngine = analysisConfig().textEngine,
  origins = (process.env.ALLOWED_ORIGINS || 'http://localhost:8081,http://127.0.0.1:8081').split(
    ',',
  ),
  fetchImpl = fetch,
  now = Date.now,
  timeoutMs,
  uploadTimeoutMs = 15_000,
} = {}) {
  serviceRuntime();
  const limits = new Map();
  let activeScans = 0;
  const server = createServer(async (req, res) => {
    const send = (status, data) => {
      if (res.writableEnded || res.destroyed) return;
      if (status === 408 || status === 413) {
        res.setHeader('Connection', 'close');
        res.once('finish', () => req.destroy());
      }
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(data));
    };
    const origin = req.headers.origin;
    if (origin && !origins.includes(origin)) {
      send(403, { error: 'This origin isn’t allowed.' });
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return send(400, { error: 'Invalid request URL.' });
    }
    if (url.pathname === '/health' && req.method === 'GET') {
      send(200, {
        ok: true,
        configured: Boolean(apiKey),
        provider,
        foods: foodCount(),
        branded: Boolean(usdaKey),
        // Typed meal descriptions are answered by the local USDA engine even without an AI key.
        describe: true,
      });
      return;
    }
    const limited = (bucket, max) => {
      const key = `${bucket}:${req.socket.remoteAddress}`;
      const time = now();
      for (const [k, entry] of limits) if (entry.reset <= time) limits.delete(k);
      const limit = limits.get(key) || { count: 0, reset: time + 60_000 };
      limits.set(key, limit);
      return ++limit.count > max;
    };
    if (req.method === 'GET' && url.pathname === '/foods/search') {
      if (limited('search', 120))
        return send(429, { error: 'Searching a little fast. Wait a moment.' });
      const query = (url.searchParams.get('q') || '').trim().slice(0, 100);
      if (!query) return send(400, { error: 'Type a food to search.' });
      const foods = searchFoods(query, { limit: 12 });
      let branded = [];
      try {
        branded = await searchBranded(query, {
          fetchImpl,
          usdaKey,
          limit: 5,
          signal: AbortSignal.timeout(4000),
        });
      } catch {
        // Branded results are optional; the bundled USDA database still answers.
      }
      return send(200, { foods, branded });
    }
    const foodMatch = url.pathname.match(/^\/foods\/(\d{1,9})$/);
    if (req.method === 'GET' && foodMatch) {
      const food = getFood(Number(foodMatch[1]));
      return food ? send(200, food) : send(404, { error: 'That food isn’t in the database.' });
    }
    const barcodeMatch = url.pathname.match(/^\/barcode\/([0-9]{6,14})$/);
    if (req.method === 'GET' && barcodeMatch) {
      if (limited('barcode', 30))
        return send(429, { error: 'A few too many scans. Wait a minute.' });
      try {
        const product = await lookupBarcode(barcodeMatch[1], {
          fetchImpl,
          usdaKey,
          signal: AbortSignal.timeout(8000),
        });
        return product
          ? send(200, product)
          : send(404, {
              error: 'We couldn’t find that barcode yet. Snap the nutrition label instead.',
            });
      } catch (error) {
        return send(error.status || 502, {
          error: error.status ? error.message : 'The food databases couldn’t be reached.',
        });
      }
    }
    if (url.pathname !== '/analyze' || req.method !== 'POST') {
      send(404, { error: 'Not found.' });
      return;
    }
    const isJson = req.headers['content-type']?.startsWith('application/json');
    // A typed description is a small JSON body; photos are far larger. Read small bodies up
    // front, because a description can be answered locally: no model, no paid call, a few
    // milliseconds. Local answers have their own generous rate limit and never take one of the
    // two scan slots.
    let body;
    if (isJson && Number(req.headers['content-length']) <= MAX_TEXT_BODY) {
      try {
        body = await readJson(req, uploadTimeoutMs, MAX_TEXT_BODY);
      } catch (error) {
        return send(error.status || 400, { error: error.message });
      }
    }
    const typed = body?.image === undefined && typeof body?.text === 'string';
    // Answer in place of a configured AI that is busy or failed. Returns false when the local
    // engine cannot answer either, so the caller reports its own error.
    const describeInstead = (text) => {
      if (limited('describe', 60)) return false;
      try {
        send(200, { ...describeMeal(text), engine: 'local', aiFailed: true });
        return true;
      } catch {
        return false;
      }
    };
    if (typed && (!apiKey || textEngine === 'local')) {
      if (limited('describe', 60))
        return send(429, { error: 'A few too many at once. Please wait a minute.' });
      try {
        const input = validateInput(body);
        return send(200, { ...describeMeal(input.text), engine: 'local' });
      } catch (error) {
        return send(error.status || 500, {
          error: error.status ? error.message : 'That description couldn’t be read.',
        });
      }
    }
    // With an AI key a description goes to the model. When the model is rate limited, busy or
    // fails, the local engine answers instead (marked aiFailed) rather than leaving nothing.
    const fallbackText = () => {
      if (!typed) return null;
      try {
        return validateInput(body).text;
      } catch {
        return null;
      }
    };
    if (limited('analyze', 10)) {
      const text = fallbackText();
      if (text && describeInstead(text)) return;
      send(429, { error: 'A few too many snaps at once. Please wait a minute.' });
      return;
    }
    if (!apiKey) {
      send(503, { error: NOT_CONNECTED });
      return;
    }
    if (!isJson) {
      send(415, { error: 'Use a JSON photo request.' });
      return;
    }
    if (Number(req.headers['content-length']) > MAX_BODY) {
      send(413, { error: 'This photo is too large.' });
      req.resume();
      return;
    }
    // Bound total uploads and paid scans, including clients using different addresses.
    if (activeScans >= 2) {
      const text = fallbackText();
      if (text && describeInstead(text)) return;
      res.setHeader('Retry-After', '5');
      return send(429, { error: 'Two scans are already running. Please try again shortly.' });
    }
    activeScans++;
    const controller = new AbortController();
    const cancel = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', cancel);
    let input;
    try {
      input = validateInput(body ?? (await readJson(req, uploadTimeoutMs)));
      const result = await estimate(input, {
        provider,
        apiKey,
        model,
        matchModel,
        reasoningEffort,
        fetchImpl,
        timeoutMs,
        signal: controller.signal,
      });
      send(200, { ...result, engine: 'ai', unmatched: [] });
    } catch (error) {
      // A description the AI could not handle (outage, timeout, unusable answer) is still
      // answerable from the USDA database, unless the client has gone away.
      if (input?.text && !controller.signal.aborted && describeInstead(input.text)) return;
      // Never log photographs, keys, or upstream response bodies.
      const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
      send(error.status || (timedOut ? 504 : 502), {
        error: timedOut
          ? 'That estimate took too long. Try again or review manually.'
          : error.status
            ? error.message
            : 'The photo service is unavailable. You can still save your snap manually.',
      });
    } finally {
      activeScans--;
      res.off('close', cancel);
    }
  });
  server.requestTimeout = 90_000;
  server.headersTimeout = 15_000;
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let runtime;
  try {
    runtime = serviceRuntime();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  const server = createApp();
  const { host, port } = runtime;
  server.once('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Photo service port ${port} is already in use. Stop the previous server, or set PORT to a free port.`
        : `The photo service could not listen on port ${port} (${error.code}).`,
    );
    process.exitCode = 1;
  });
  server.listen(port, host, () =>
    console.log(
      `Carbsy local photo service: http://localhost:${port}\nPhoto estimates: ${analysisConfig().apiKey ? `configured (${analysisConfig().provider})` : 'not configured (typed descriptions use the local USDA engine; photos need an AI key)'}`,
    ),
  );
  const stop = () => {
    server.close();
    setTimeout(() => server.closeAllConnections(), 5000).unref();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
