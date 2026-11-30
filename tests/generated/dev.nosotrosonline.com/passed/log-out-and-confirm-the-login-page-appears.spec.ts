// Saved by npm run prompt:save from prompt run PROMPT-20261117073324-desktop-ds54h on 2026-11-17.
// Fingerprint bbad0bee200f: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   This is an END-TO-END journey: do every step in order, check each intermediate state, and verify the final outcome where a user would see it. If a step fails, say where the journey broke and report the steps after it as not done. If data was created, do the cleanup steps even when a later check failed.
//   Test case TC-07 (functional, medium priority): Log out and confirm the login page appears
//   Overall objective this case belongs to: As a logged-in teacher on https://dev.nosotrosonline.com, verify the main teacher journeys end to end. (1) Create the class 'QA-AUTO Class' with one book group, confirm it appears under Active Classes with its books on its class home, and open an ebook in it to check pages, page navigation and the Activities panel. (2) Rename the QA-AUTO class, change its theme, hide it and confirm it moves to Archived Classes. (3) Open the Gradebook of 'Spanish Art - 3' and check the week calendar, semester tabs, and student and assignment search. (4) Check Class Data for the semester, the resources library search and filters, and the exams pages. (5) Open Notifications and confirm assignment submissions are listed, then browse Student activity, Messages, How to Videos, the top menus and the user menu read-only. (6) Log out and confirm the login page appears. Passing means every page loads, shows the expected content and controls respond correctly. Only the QA-AUTO class may be changed. Out of scope: hiding, closing, renaming or editing any other class, adding or removing students, sending messages, announcements or notifications, resetting the password, marking notifications as viewed, and load or security testing.
//   Start page: /teacher/home
//   You start logged in with the test account; no login steps needed.
//   Steps:
//   1. Click the user menu at the top right (the 'Test Two' name with the dropdown arrow).
//   2. Click the Log out / Sign out option.
//   3. Confirm any dialog.
//   4. Check the page that appears.
//   5. Navigate directly to /teacher/home.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - The user is redirected to the login page showing 'Welcome Back!' and the User Name and Password fields.
//   - The Sign In button is visible.
//   - Opening /teacher/home while logged out does not show the teacher dashboard and redirects to the login page.
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 5 check(s) from the run, plus the page it ended on (the assertions below).
import { test, expect, type Page } from '@playwright/test';
import { locatorFor, single } from '../../../../src/replay.js';
import { attachFailure, runVerify } from '../../../../src/prompt/verify.js';
import { resolveDevices } from '../../../../src/devices.js';
import { siteLogin, resolveCredentials } from '../../../../src/site/login.js';

const BASE = 'https://dev.nosotrosonline.com';
const device = resolveDevices('desktop')[0];
test.use({ ...device.context, browserName: device.browser });

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
}

test('log-out-and-confirm-the-login-page-appears [desktop]', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Saved tests run once, in desktop-chromium; the device is set by test.use above.'
  );
  const account = resolveCredentials(BASE, {});
  test.skip(!account, 'Needs the test account for this site in .env (SITE_URL, SITE_USERNAME, SITE_PASSWORD).');
  await page.goto(new URL('/teacher/home', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  {
    const r = await siteLogin(page, BASE, account!);
    expect(r.ok, r.message).toBe(true);
  }
  await page.goto(new URL('/teacher/home', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 2: click
  await (await single(locatorFor(page, 'button', 'User menu', false, null), 'button "User menu"', null)).click();
  await settle(page);
  // step 3: click
  await (await single(locatorFor(page, 'menuitem', 'Logout', true, null), 'menuitem "Logout"', null)).click();
  await settle(page);
  // step 4: verify
  {
    const v = {
      check: 'Login page shows Welcome Back',
      kind: 'text_visible',
      text: 'Welcome Back!',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Login page shows Welcome Back' + ': ' + r.measured).toBe(true);
  }
  // step 4: verify
  {
    const v = {
      check: 'User Name field',
      kind: 'text_visible',
      text: 'User Name',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'User Name field' + ': ' + r.measured).toBe(true);
  }
  // step 4: verify
  {
    const v = {
      check: 'Sign In button visible',
      kind: 'count',
      text: null,
      role: 'button',
      name: 'Sign In',
      within: null,
      compare: 'equals',
      number: 1
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Sign In button visible' + ': ' + r.measured).toBe(true);
  }
  // step 4: navigate
  await page.goto(new URL('/teacher/home', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 4: verify
  {
    const v = {
      check: 'Redirected to login when logged out',
      kind: 'url_contains',
      text: '/login',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Redirected to login when logged out' + ': ' + r.measured).toBe(true);
  }
  // step 4: verify
  {
    const v = {
      check: 'Dashboard not shown',
      kind: 'text_absent',
      text: 'Active Classes',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Dashboard not shown' + ': ' + r.measured).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/login');
});
