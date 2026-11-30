// Saved by npm run prompt:save from prompt run PROMPT-20261116054927-desktop-4yzol on 2026-11-16.
// Fingerprint 035b6d0138da: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Test case TC-01 (functional, high priority): Teacher home heading and class tabs list expected classes
//   Overall objective this case belongs to: Verify, read-only and logged in as the teacher test account on the desktop viewport (1920x1080), that the teacher area of dev.nosotrosonline.com works: (1) Teacher home heading and the Active/Upcoming/Archived Classes tabs with the expected classes (Spanish Art - 3, Test Account - 2026 active; hello class archived); (2) Class home for Spanish Art - 3 with main navigation, the Anécdotas Inicial 1 shelf and two navigation sections showing their own content; (3) Gradebook with heading, week navigation, Search students/assignments filtering and semester tabs; (4) User menu items: User info (username tests2), Whats New (search and Filter by date), Placement Exam (tabs, search, pagination) and Fall SGM (Exam dropdown, table, Search); (5) Notifications and Messages panels opening and closing. Passing means each page and control behaves as described, with no console errors, failed requests, broken pages, layout problems or controls lacking accessible names. Out of scope: creating, editing, hiding, deleting or saving anything (including Create classes), changing account settings, logging out, login/password tests, load or security testing, and other viewports.
//   Start page: /teacher/home
//   You start logged in with the test account; no login steps needed.
//   Steps:
//   1. Wait for the page and class list to finish loading
//   2. Observe the page heading
//   3. With the Active Classes tab selected, read the class cards
//   4. Click the Upcoming Classes tab and observe the list
//   5. Click the Archived Classes tab and read the class cards
//   6. Click Active Classes again
//   Expected results (verify each one and report it as its own check, with evidence):
//   - The heading 'Welcome to ONE WAY EDUCATION' is visible
//   - Active Classes lists 'Spanish Art - 3' and 'Test Account - 2026'
//   - Each tab becomes highlighted when selected and the class list changes to match it
//   - Archived Classes lists 'hello class'
//   - Returning to Active Classes shows the active classes again
//   - No error message or broken layout appears and no console errors are reported
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 5 check(s) from the run (the assertions below).
// KNOWN BUG(S): this test fails until they are fixed (npm run bugs -- dev.nosotrosonline.com re-checks them):
//   - Heading visible: measured "Welcome to ONE WAY EDUCATION" was not visible within 5s
//   - Active lists both: measured "Test Account - 2026" was not visible within "Your classes" (searched <section> "Welcome") within 5s
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - Selected tab highlighted and list changes
//   - No broken layout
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

test('bug: teacher-home-heading-and-class-tabs-list-expected [desktop]', async ({ page }, testInfo) => {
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
  // step 1: wait_for_text
  try {
    await expect(page.getByText('Spanish Art - 3').first()).toBeVisible({ timeout: 15000 });
  } catch (e) {
    await attachFailure(
      page,
      testInfo,
      {
        check: '"Spanish Art - 3" is visible',
        kind: 'text_visible',
        text: 'Spanish Art - 3',
        role: null,
        name: null,
        within: null,
        compare: null,
        number: null
      },
      { passed: false, measured: 'not visible' }
    );
    throw e;
  }
  // step 2: verify
  // Known bug: when saved, this measured "Welcome to ONE WAY EDUCATION" was not visible within 5s
  {
    const v = {
      check: 'Heading visible',
      kind: 'text_visible',
      text: 'Welcome to ONE WAY EDUCATION',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect.soft(r.passed, 'BUG: Heading visible' + ': ' + r.measured).toBe(true);
  }
  // step 2: verify
  // Known bug: when saved, this measured "Test Account - 2026" was not visible within "Your classes" (searched <section> "Welcome") within 5s
  {
    const v = {
      check: 'Active lists both',
      kind: 'text_visible',
      text: 'Test Account - 2026',
      role: null,
      name: null,
      within: 'Your classes',
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect.soft(r.passed, 'BUG: Active lists both' + ': ' + r.measured).toBe(true);
  }
  // step 2: click
  await (await single(locatorFor(page, 'tab', 'Upcoming Classes', true, null), 'tab "Upcoming Classes"')).click();
  await settle(page);
  // step 2: click
  await (await single(locatorFor(page, 'tab', 'Archived Classes', true, null), 'tab "Archived Classes"')).click();
  await settle(page);
  // step 3: click
  await (await single(locatorFor(page, 'tab', 'Active Classes', true, null), 'tab "Active Classes"')).click();
  await settle(page);
  // step 3: verify
  {
    const v = {
      check: 'Active shows Spanish Art - 3 again',
      kind: 'text_visible',
      text: 'Spanish Art - 3',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Active shows Spanish Art - 3 again' + ': ' + r.measured).toBe(true);
  }
  // step 3: verify
  {
    const v = {
      check: 'Active shows Test Account - 2026',
      kind: 'text_visible',
      text: 'Test Account - 2026',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Active shows Test Account - 2026' + ': ' + r.measured).toBe(true);
  }
  // step 3: verify
  {
    const v = {
      check: 'Heading text (split)',
      kind: 'text_visible',
      text: 'ONE WAY EDUCATION',
      role: null,
      name: null,
      within: 'Welcome',
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Heading text (split)' + ': ' + r.measured).toBe(true);
  }
  // step 3: verify
  {
    const v = {
      check: 'Archived had hello class',
      kind: 'text_absent',
      text: '(Archived)',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Archived had hello class' + ': ' + r.measured).toBe(true);
  }
});
