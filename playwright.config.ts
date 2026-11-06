import { defineConfig, devices } from '@playwright/test';
import 'dotenv/config';
// WATCH=true (or npm run watch:*) runs scripted tests headed at a human pace; see src/watch.ts.
const watching = process.env.WATCH === 'true';
// A fixed 1920x1080 viewport overflows a maximized window on a scaled (125%/150%) Windows display,
// so in watch mode the desktop page follows the real window size instead.
const { deviceScaleFactor, isMobile, ...desktopChrome } = devices['Desktop Chrome'];
const desktop = watching
  ? { ...desktopChrome, viewport: null }
  : { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } };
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
    ['json', { outputFile: 'artifacts/test-results.json' }]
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
    { name: 'desktop-chromium', testIgnore: '**/api/**', use: desktop },
    {
      name: 'laptop-chromium',
      testIgnore: '**/api/**',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } }
    },
    { name: 'tablet-chromium', testIgnore: '**/api/**', use: { ...devices['Galaxy Tab S4'] } },
    { name: 'mobile-chromium', testIgnore: '**/api/**', use: { ...devices['Pixel 7'] } },
    // Cross-browser: the same desktop size in Firefox and WebKit (Safari's engine). npm run test:browsers
    {
      name: 'firefox-desktop',
      testIgnore: '**/api/**',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1920, height: 1080 } }
    },
    {
      name: 'webkit-desktop',
      testIgnore: '**/api/**',
      use: { ...devices['Desktop Safari'], viewport: { width: 1920, height: 1080 } }
    },
    { name: 'api', testMatch: '**/api/**/*.spec.ts', timeout: 30_000 }
  ]
});
