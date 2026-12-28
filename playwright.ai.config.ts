import { defineConfig } from '@playwright/test';

// PLAYWRIGHT_CHANNEL=msedge (or chrome) runs the suite in a browser that is already installed,
// and PLAYWRIGHT_PORT moves the preview off a port that is in use.
const port = process.env.PLAYWRIGHT_PORT ?? '8082';
const channel = process.env.PLAYWRIGHT_CHANNEL ?? 'chromium';

export default defineConfig({
  webServer: {
    command: `npx expo start --web --localhost --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { EXPO_NO_DOTENV: '1', EXPO_PUBLIC_ANALYSIS_URL: 'http://localhost:3001' },
  },
  testDir: './tests/ai',
  outputDir: './test-results/ai',
  timeout: 30_000,
  use: {
    channel,
    baseURL: `http://localhost:${port}`,
    viewport: { width: 390, height: 844 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
});
