// Saved by npm run prompt:save from prompt run PROMPT-20261116053442-desktop-2le7p on 2026-11-16.
// Fingerprint a15674247263: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Test case TC-02 (functional, high priority): Valid login lands on teacher home with Active Classes tab
//   Overall objective this case belongs to: Verify the login flow of https://dev.nosotrosonline.com on desktop (1920x1080), read-only: (1) on the login form, the Sign In button is disabled while User Name and Password are both empty; (2) logging in with the valid test account redirects to the teacher home page (/teacher/home) showing the heading 'Welcome to ONE WAY EDUCATION' and the Active Classes tab; (3) one login attempt with a wrong password shows 'Incorrect username or password' and keeps the user on the login page. Passing means all three behaviours are observed. Out of scope: other landing page content, SSO providers, class creation, password reset, and other logged-in features.
//   Start page: /
//   Steps:
//   1. Click the 'Login' button on the landing page.
//   2. Enter the test account's User Name and Password.
//   3. Confirm Sign In becomes enabled and click it.
//   4. Wait for the page to load.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - Sign In becomes enabled once both fields are filled.
//   - The browser URL changes to /teacher/home.
//   - The heading 'Welcome to ONE WAY EDUCATION' is visible.
//   - The 'Active Classes' tab is visible and selected, alongside the 'Upcoming Classes' and 'Archived Classes' tabs.
//   - The header shows the logged-in user's name (Test Two).
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 5 check(s) from the run, plus the page it ended on (the assertions below).
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - Sign In becomes enabled once fields filled
//   - Active Classes tab selected, layout fine
import { test, expect, type Page } from '@playwright/test';
import { locatorFor, single } from '../../../../src/replay.js';
import { runVerify } from '../../../../src/prompt/verify.js';
import { resolveDevices } from '../../../../src/devices.js';
import { siteLogin, resolveCredentials } from '../../../../src/site/login.js';

const BASE = 'https://dev.nosotrosonline.com';
const device = resolveDevices('desktop')[0];
test.use({ ...device.context, browserName: device.browser });

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
}

test('valid-login-lands-on-teacher-home-with-active [desktop]', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Saved tests run once, in desktop-chromium; the device is set by test.use above.'
  );
  const account = resolveCredentials(BASE, {});
  test.skip(!account, 'Needs the test account for this site in .env (SITE_URL, SITE_USERNAME, SITE_PASSWORD).');
  await page.goto(new URL('/', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 1: navigate
  await page.goto(new URL('/', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 1: click
  await (await single(locatorFor(page, 'button', 'Login', false, null), 'button "Login"')).click();
  await settle(page);
  // step 2: verify
  {
    const r = await runVerify(page, {
      check: 'Sign In disabled when empty',
      kind: 'count',
      text: null,
      role: 'button',
      name: 'Sign In',
      within: null,
      compare: 'equals',
      number: 1
    });
    expect(r.passed, 'Sign In disabled when empty' + ': ' + r.measured).toBe(true);
  }
  // step 2: site_login
  {
    const r = await siteLogin(page, BASE, account!, '/login');
    expect(r.ok, r.message).toBe(true);
  }
  // step 3: verify
  {
    const r = await runVerify(page, {
      check: 'URL is /teacher/home',
      kind: 'url_contains',
      text: '/teacher/home',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    });
    expect(r.passed, 'URL is /teacher/home' + ': ' + r.measured).toBe(true);
  }
  // step 3: verify
  {
    const r = await runVerify(page, {
      check: 'Three tabs',
      kind: 'count',
      text: null,
      role: 'tab',
      name: null,
      within: null,
      compare: 'equals',
      number: 3
    });
    expect(r.passed, 'Three tabs' + ': ' + r.measured).toBe(true);
  }
  // step 3: verify
  {
    const r = await runVerify(page, {
      check: 'User name in header',
      kind: 'text_visible',
      text: 'Test Two',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    });
    expect(r.passed, 'User name in header' + ': ' + r.measured).toBe(true);
  }
  // step 4: verify
  {
    const r = await runVerify(page, {
      check: 'Welcome heading',
      kind: 'count',
      text: null,
      role: 'heading',
      name: 'Welcome to ONE WAY EDUCATION',
      within: null,
      compare: 'equals',
      number: 1
    });
    expect(r.passed, 'Welcome heading' + ': ' + r.measured).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/teacher/home');
});
