// Saved by npm run prompt:save from prompt run PROMPT-20261116060521-desktop-knbfl on 2026-11-16.
// Fingerprint 546c861349c8: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Test case TC-06 (functional, medium priority): User info panel shows username and closes
//   Overall objective this case belongs to: Verify, read-only and logged in as the teacher test account on the desktop viewport (1920x1080), that the teacher area of dev.nosotrosonline.com works: (1) Teacher home heading and the Active/Upcoming/Archived Classes tabs with the expected classes (Spanish Art - 3, Test Account - 2026 active; hello class archived); (2) Class home for Spanish Art - 3 with main navigation, the Anécdotas Inicial 1 shelf and two navigation sections showing their own content; (3) Gradebook with heading, week navigation, Search students/assignments filtering and semester tabs; (4) User menu items: User info (username tests2), Whats New (search and Filter by date), Placement Exam (tabs, search, pagination) and Fall SGM (Exam dropdown, table, Search); (5) Notifications and Messages panels opening and closing. Passing means each page and control behaves as described, with no console errors, failed requests, broken pages, layout problems or controls lacking accessible names. Out of scope: creating, editing, hiding, deleting or saving anything (including Create classes), changing account settings, logging out, login/password tests, load or security testing, and other viewports.
//   Start page: /teacher/home
//   You start logged in with the test account; no login steps needed.
//   Steps:
//   1. Click the user menu button ('Test Two ABC SCHOOL...') at top right
//   2. Click 'User info'
//   3. Read the displayed details
//   4. Close the panel using its close control or by pressing Escape
//   Expected results (verify each one and report it as its own check, with evidence):
//   - The user menu opens with the User info option
//   - The User info panel shows the username 'tests2'
//   - The panel closes and the teacher home page is visible again
//   - No fields are edited or saved
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 2 check(s) from the run (the assertions below).
// KNOWN BUG(S): this test fails until they are fixed (npm run bugs -- dev.nosotrosonline.com re-checks them):
//   - Username tests2 shown (case-insensitive: testS2): measured "tests2" was not visible within 5s
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - User menu opens with User info option
//   - No fields edited or saved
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

test('bug: user-info-panel-shows-username-and-closes [desktop]', async ({ page }, testInfo) => {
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
  // step 1: navigate
  await page.goto(new URL('/teacher/home', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 2: click
  await (await single(locatorFor(page, 'button', 'User menu', true, null), 'button "User menu"')).click();
  await settle(page);
  // step 3: click
  await (await single(locatorFor(page, 'menuitem', 'User info', true, null), 'menuitem "User info"')).click();
  await settle(page);
  // step 5: verify
  // Known bug: when saved, this measured "tests2" was not visible within 5s
  {
    const v = {
      check: 'Username tests2 shown (case-insensitive: testS2)',
      kind: 'text_visible',
      text: 'tests2',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect.soft(r.passed, 'BUG: Username tests2 shown (case-insensitive: testS2)' + ': ' + r.measured).toBe(true);
  }
  // step 5: press_key
  await page.keyboard.press('Escape');
  await settle(page);
  // step 5: verify
  {
    const v = {
      check: 'Panel closed',
      kind: 'text_absent',
      text: 'User Information',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Panel closed' + ': ' + r.measured).toBe(true);
  }
  // step 5: verify
  {
    const v = {
      check: 'Teacher home visible',
      kind: 'text_visible',
      text: 'Welcome to',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Teacher home visible' + ': ' + r.measured).toBe(true);
  }
});
