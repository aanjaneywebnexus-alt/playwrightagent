// Real browsers under load: each virtual user is a Chromium that logs in as a
// candidate and clicks through pages, so you get what users actually feel
// (page render time, Core Web Vitals) while the other scenarios add backend load.
// Browsers are heavy, so this is capped at LOAD_BROWSER_MAX_VUS (default 5).
import { browser } from 'k6/browser';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';
import { BASE_URL, PROFILE, thinkTime } from './lib/config.js';
import { credentials } from './lib/auth.js';
import { DEVICES, browserDevices } from './lib/devices.js';

const BROWSER_MAX = Math.max(1, Number(__ENV.LOAD_BROWSER_MAX_VUS || 5));
const ROLE = __ENV.LOAD_BROWSER_ROLE || 'candidate';
const loginTime = new Trend('ui_login_time', true);
const pageTime = new Trend('ui_page_time', true);
// Each browser VU is one device, rotating through LOAD_BROWSER_DEVICES (default all four).
// Web Vitals are built-in k6 metrics without our device tag, so they are reported overall only.
const DEVICE_IDS = browserDevices();
const perDevice = {};
for (const d of DEVICE_IDS) {
  perDevice[`ui_page_time{device:${d}}`] = ['p(95)<6000'];
  perDevice[`ui_login_time{device:${d}}`] = ['p(95)<8000'];
}

const STAGES = {
  smoke: [
    { duration: '1s', target: DEVICE_IDS.length },
    { duration: __ENV.LOAD_DURATION || '1m', target: DEVICE_IDS.length }
  ], // one browser per device
  load: [
    { duration: '1m', target: BROWSER_MAX },
    { duration: __ENV.LOAD_DURATION || '3m', target: BROWSER_MAX },
    { duration: '30s', target: 0 }
  ],
  stress: [
    { duration: '1m', target: BROWSER_MAX },
    { duration: __ENV.LOAD_DURATION || '5m', target: BROWSER_MAX },
    { duration: '30s', target: 0 }
  ],
  spike: [
    { duration: '10s', target: BROWSER_MAX },
    { duration: __ENV.LOAD_DURATION || '1m', target: BROWSER_MAX },
    { duration: '10s', target: 0 }
  ],
  soak: [
    { duration: '1m', target: BROWSER_MAX },
    { duration: __ENV.LOAD_DURATION || '30m', target: BROWSER_MAX },
    { duration: '30s', target: 0 }
  ]
};

export const options = {
  scenarios: {
    ui: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: STAGES[PROFILE],
      gracefulRampDown: '30s',
      exec: 'uiUsers',
      options: { browser: { type: 'chromium' } }
    }
  },
  thresholds: {
    checks: ['rate>0.9'],
    ui_login_time: ['p(95)<8000'],
    ui_page_time: ['p(95)<6000'],
    browser_web_vital_lcp: ['p(75)<4000'],
    browser_web_vital_cls: ['p(75)<0.25'],
    ...perDevice
  }
};

// Pages to visit after login, per role (paths from the live app's navigation).
const PAGES = {
  candidate: [
    '/candidate/applications/find-job',
    '/candidate/documents',
    '/candidate/my-assessments',
    '/candidate/notifications'
  ],
  reviewerCompany: ['/reviewer/reviews', '/reviewer/my-reviews', '/reviewer/forms', '/reviewer/reporting'],
  superAdmin: ['/super-admin'],
  verifierCompany: ['/verifier-company'],
  jobCompanyAdmin: ['/job-company/dashboard']
};

export async function uiUsers() {
  const creds = credentials(ROLE);
  if (!creds) throw new Error(`No credentials for LOAD_BROWSER_ROLE=${ROLE}`);
  const device = DEVICE_IDS[(exec.vu.idInTest - 1) % DEVICE_IDS.length];
  const context = await browser.newContext(DEVICES[device]);
  const page = await context.newPage();
  try {
    let t = Date.now();
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    pageTime.add(Date.now() - t, { page: '/login', device });
    await page.getByRole('textbox', { name: 'Work Email Address', exact: true }).fill(creds.email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(creds.password);
    // Login time = click "Log In" until the app has left /login (what the user waits for).
    t = Date.now();
    await Promise.all([
      // k6's waitForURL takes a string or RegExp (not a function): any URL that isn't /login.
      page.waitForURL(/^https:\/\/[^/]+\/(?!login(?:[/?#]|$)).+/, { timeout: 30000 }),
      page.getByRole('button', { name: 'Log In', exact: true }).click()
    ]);
    loginTime.add(Date.now() - t, { device });
    const url = await page.url();
    check(url, { 'ui: logged in': u => !String(u).includes('/login') }, { device });

    for (const path of PAGES[ROLE] || []) {
      sleep(thinkTime());
      t = Date.now();
      await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
      pageTime.add(Date.now() - t, { page: path, device });
      const ok = await page.locator('main, [role=main], h1').first().isVisible();
      check(ok, { [`ui: ${path} rendered`]: v => v }, { device });
    }
  } finally {
    await page.close();
    await context.close();
  }
}
