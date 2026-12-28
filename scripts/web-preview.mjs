// Browser preview for UI work on any OS: Expo's web bundle pointed at a service on :3001
// (run `node scripts/mock-service.mjs` for canned AI with real USDA data, or `npm run server`).
// It does not open a browser window; visit http://localhost:8081 yourself.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expoEnvironment } from './dev-config.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const port = process.env.EXPO_PORT || '8081';
const analysisUrl = process.env.EXPO_PUBLIC_ANALYSIS_URL || 'http://localhost:3001';
const expo = spawn(
  process.execPath,
  ['node_modules/expo/bin/cli', 'start', '--localhost', '--port', port],
  { stdio: 'inherit', env: expoEnvironment(process.env, analysisUrl) },
);
const stop = () => expo.kill('SIGTERM');
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
expo.once('exit', (code) => process.exit(code || 0));
