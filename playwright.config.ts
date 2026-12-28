import { defineConfig } from '@playwright/test';

// PLAYWRIGHT_CHANNEL=msedge (or chrome) runs the suite in a browser that is already installed,
// and PLAYWRIGHT_PORT moves the preview off a port that is in use.
const port = process.env.PLAYWRIGHT_PORT ?? '8081';
const channel = process.env.PLAYWRIGHT_CHANNEL ?? 'chromium';

export default defineConfig({
  webServer: {
    command: `npx expo start --web --localhost --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { EXPO_NO_DOTENV: '1', EXPO_PUBLIC_ANALYSIS_URL: '' },
  },
  testDir: './tests/ui',
  outputDir: './test-results/ui',
  timeout: 45_000,
  fullyParallel: true,
  retries: 0,
  use: {
    channel,
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1440, height: 1050 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1050 } } },
    {
      name: 'phone',
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
});
