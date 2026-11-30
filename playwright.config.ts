import { defineConfig, devices } from '@playwright/test';
import 'dotenv/config';
// WATCH=true (or npm run watch:*) runs scripted tests headed at a human pace; see src/watch.ts.
const watching = process.env.WATCH === 'true';
const { deviceScaleFactor, isMobile, ...desktopChrome } = devices['Desktop Chrome'];
const desktop = { ...desktopChrome, viewport: { width: 1366, height: 768 } };
// Saved bug checks (tests/generated/<site>/failed/) fail until their bug is fixed, so normal runs
// leave them out; npm run bugs sets KNOWN_FAILURES=true to re-check them.
const browserIgnore = ['**/api/**', ...(process.env.KNOWN_FAILURES === 'true' ? [] : ['**/generated/*/failed/**'])];
export default defineConfig({
  testDir: './tests',
  timeout: watching ? 600_000 : 45_000,
  expect: { timeout: 10_000 },
  retries: 0,
  // Test files run side by side (tests inside a file still run in order). Watch mode shows one
  // browser at a time; data-changing journeys run one at a time (npm run test:journeys).
  workers: watching ? 1 : Number(process.env.PW_WORKERS) || 3,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'artifacts/test-results.json' }],
    ['./src/test-summary.ts'],
    // After the HTML report is written: zip it into artifacts/reports/ as one downloadable file.
    ['./src/zip-report.ts']
  ],
  use: {
    baseURL: process.env.BASE_URL || 'https://skillpassport.hireacoder.in',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: watching ? 'on' : 'retain-on-failure',
    actionTimeout: watching ? 30_000 : 10_000,
    navigationTimeout: 30_000,
    ignoreHTTPSErrors: false,
    ...(watching
      ? {
          headless: false,
          launchOptions: { slowMo: Number(process.env.WATCH_SLOWMO_MS || 150), args: ['--start-maximized'] }
        }
      : {})
  },
  // One project per device type. Mutating journeys skip every project except desktop-chromium.
  // API tests (tests/api) need no browser, so they run once, in the "api" project only.
  projects: [
    { name: 'desktop-chromium', testIgnore: browserIgnore, use: desktop },
    {
      name: 'laptop-chromium',
      testIgnore: browserIgnore,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } }
    },
    { name: 'tablet-chromium', testIgnore: browserIgnore, use: { ...devices['Galaxy Tab S4'] } },
    { name: 'mobile-chromium', testIgnore: browserIgnore, use: { ...devices['Pixel 7'] } },
    // Cross-browser desktop runs use the same 1366x768 viewport. npm run test:browsers
    {
      name: 'firefox-desktop',
      testIgnore: browserIgnore,
      use: { ...devices['Desktop Firefox'], viewport: { width: 1366, height: 768 } }
    },
    {
      name: 'webkit-desktop',
      testIgnore: browserIgnore,
      use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 768 } }
    },
    { name: 'api', testMatch: '**/api/**/*.spec.ts', timeout: 30_000 }
  ]
});
