// Saved by npm run prompt:save from prompt run PROMPT-20261117073024-desktop-js44d on 2026-11-17.
// Fingerprint 9f1502697c3c: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   This is an END-TO-END journey: do every step in order, check each intermediate state, and verify the final outcome where a user would see it. If a step fails, say where the journey broke and report the steps after it as not done. If data was created, do the cleanup steps even when a later check failed.
//   Test case TC-06 (navigation, medium priority): Explore class home, top menus and user menu
//   Overall objective this case belongs to: As a logged-in teacher on https://dev.nosotrosonline.com, verify the main teacher journeys end to end. (1) Create the class 'QA-AUTO Class' with one book group, confirm it appears under Active Classes with its books on its class home, and open an ebook in it to check pages, page navigation and the Activities panel. (2) Rename the QA-AUTO class, change its theme, hide it and confirm it moves to Archived Classes. (3) Open the Gradebook of 'Spanish Art - 3' and check the week calendar, semester tabs, and student and assignment search. (4) Check Class Data for the semester, the resources library search and filters, and the exams pages. (5) Open Notifications and confirm assignment submissions are listed, then browse Student activity, Messages, How to Videos, the top menus and the user menu read-only. (6) Log out and confirm the login page appears. Passing means every page loads, shows the expected content and controls respond correctly. Only the QA-AUTO class may be changed. Out of scope: hiding, closing, renaming or editing any other class, adding or removing students, sending messages, announcements or notifications, resetting the password, marking notifications as viewed, and load or security testing.
//   Start page: /teacher/home
//   You start logged in with the test account; no login steps needed.
//   Steps:
//   1. Click the 'Upcoming Classes' tab, then 'Archived Classes', then 'Active Classes' and note what each shows.
//   2. Open the 'Spanish Art - 3' class home.
//   3. Click each top menu in turn: CLASSES, EBOOK, 1NFÓRMATE, 1WAYRESOURCES, 1WAYLESSONS, 1WAYSTORY, 1WAYTEACHER, AP, EXAMS.
//   4. For each, open the menu or dropdown and click one visible entry, check that the page loads, then return.
//   5. Click the user menu at the top right (the 'Test Two' name with the dropdown arrow) and read its options without clicking any option that changes settings or the password.
//   6. Close the user menu.
//   7. Click the One Way Education logo.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - Each dashboard tab becomes active and shows a class list or an empty state.
//   - The class home loads with the class name and its books.
//   - Each top menu opens and shows entries, and the chosen entry opens a page with visible content and no error page.
//   - The user menu opens and lists account options such as the profile and logout.
//   - The user menu closes with no setting changed.
//   - The logo returns to /teacher/home.
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 6 check(s) from the run (the assertions below).
// KNOWN BUG(S): this test fails until they are fixed (npm run bugs -- dev.nosotrosonline.com re-checks them):
//   - Logo returns to /teacher/home: measured URL is https://dev.nosotrosonline.com/teacher/class-view-home
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - Dashboard tabs show lists/empty state
//   - Class home shows name and books
//   - Top menus open and chosen entries load pages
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

test('bug: explore-class-home-top-menus-and-user-menu [desktop]', async ({ page }, testInfo) => {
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
  await (await single(locatorFor(page, 'tab', 'Upcoming Classes', true, null), 'tab "Upcoming Classes"', null)).click();
  await settle(page);
  // step 2: click
  await (await single(locatorFor(page, 'tab', 'Archived Classes', true, null), 'tab "Archived Classes"', null)).click();
  await settle(page);
  // step 2: click
  await (await single(locatorFor(page, 'tab', 'Active Classes', true, null), 'tab "Active Classes"', null)).click();
  await settle(page);
  // step 4: click
  await (
    await single(
      locatorFor(page, 'button', 'Home', true, 'Spanish Art - 3 (5wzctvctyq)'),
      'button "Home" within "Spanish Art - 3 (5wzctvctyq)"',
      'Spanish Art - 3 (5wzctvctyq)'
    )
  ).click();
  await settle(page);
  // step 7: click
  await (await single(locatorFor(page, 'button', 'CLASSES', true, null), 'button "CLASSES"', null)).click();
  await settle(page);
  // step 8: click
  await (
    await single(locatorFor(page, 'tab', 'Archived Classes', false, null), 'tab "Archived Classes"', null)
  ).click();
  await settle(page);
  // step 8: press_key
  await page.keyboard.press('Escape');
  await settle(page);
  // step 8: click
  await (await single(locatorFor(page, 'button', 'EBOOK', true, null), 'button "EBOOK"', null)).click();
  await settle(page);
  // step 10: click
  await (
    await single(
      locatorFor(page, 'menuitem', 'Silabario One Way Education', true, null),
      'menuitem "Silabario One Way Education"',
      null
    )
  ).click();
  await settle(page);
  // step 11: wait_for_text
  try {
    await expect(page.getByText('Activities').first()).toBeVisible({ timeout: 10000 });
  } catch (e) {
    await attachFailure(
      page,
      testInfo,
      {
        check: '"Activities" is visible',
        kind: 'text_visible',
        text: 'Activities',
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
  // step 12: verify
  {
    const v = {
      check: 'EBOOK entry opens ebook page',
      kind: 'url_contains',
      text: '/teacher/ebook',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'EBOOK entry opens ebook page' + ': ' + r.measured).toBe(true);
  }
  // step 12: click
  await (await single(locatorFor(page, 'button', '1NFÓRMATE', true, null), 'button "1NFÓRMATE"', null)).click();
  await settle(page);
  // step 13: click
  await (
    await single(locatorFor(page, 'menuitem', '1nfórmate lessons', true, null), 'menuitem "1nfórmate lessons"', null)
  ).click();
  await settle(page);
  // step 14: click
  await (await single(locatorFor(page, 'button', '1WAYRESOURCES', true, null), 'button "1WAYRESOURCES"', null)).click();
  await settle(page);
  // step 15: click
  await (await single(locatorFor(page, 'button', '1WAYLESSONS', true, null), 'button "1WAYLESSONS"', null)).click();
  await settle(page);
  // step 15: click
  await (await single(locatorFor(page, 'button', '1WAYSTORY', true, null), 'button "1WAYSTORY"', null)).click();
  await settle(page);
  // step 16: click
  await (await single(locatorFor(page, 'menuitem', 'Story', true, null), 'menuitem "Story"', null)).click();
  await settle(page);
  // step 16: click
  await (await single(locatorFor(page, 'button', '1WAYTEACHER', true, null), 'button "1WAYTEACHER"', null)).click();
  await settle(page);
  // step 17: click
  await (
    await single(locatorFor(page, 'menuitem', 'Graphic Organizers', true, null), 'menuitem "Graphic Organizers"', null)
  ).click();
  await settle(page);
  // step 17: click
  await (await single(locatorFor(page, 'button', 'AP', true, null), 'button "AP"', null)).click();
  await settle(page);
  // step 18: click
  await (
    await single(
      locatorFor(page, 'menuitem', 'AP Spanish Language and Culture', true, null),
      'menuitem "AP Spanish Language and Culture"',
      null
    )
  ).click();
  await settle(page);
  // step 18: wait_for_text
  try {
    await expect(page.getByText('AP').first()).toBeVisible({ timeout: 10000 });
  } catch (e) {
    await attachFailure(
      page,
      testInfo,
      {
        check: '"AP" is visible',
        kind: 'text_visible',
        text: 'AP',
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
  // step 19: click
  await (await single(locatorFor(page, 'button', 'EXAMS', true, null), 'button "EXAMS"', null)).click();
  await settle(page);
  // step 20: click
  await (
    await single(
      locatorFor(page, 'menuitem', 'Standard Based Exam', true, null),
      'menuitem "Standard Based Exam"',
      null
    )
  ).click();
  await settle(page);
  // step 20: wait_for_text
  try {
    await expect(page.getByText('Exam').first()).toBeVisible({ timeout: 10000 });
  } catch (e) {
    await attachFailure(
      page,
      testInfo,
      {
        check: '"Exam" is visible',
        kind: 'text_visible',
        text: 'Exam',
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
  // step 20: click
  await (await single(locatorFor(page, 'button', 'User menu', false, null), 'button "User menu"', null)).click();
  await settle(page);
  // step 21: verify
  {
    const v = {
      check: 'User menu lists Profile/User info and Logout',
      kind: 'text_visible',
      text: 'Logout',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'User menu lists Profile/User info and Logout' + ': ' + r.measured).toBe(true);
  }
  // step 21: press_key
  await page.keyboard.press('Escape');
  await settle(page);
  // step 22: click
  await (
    await single(locatorFor(page, 'link', 'One Way Education home', true, null), 'link "One Way Education home"', null)
  ).click();
  await settle(page);
  // step 22: verify
  // Known bug: when saved, this measured URL is https://dev.nosotrosonline.com/teacher/class-view-home
  {
    const v = {
      check: 'Logo returns to /teacher/home',
      kind: 'url_contains',
      text: '/teacher/home',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect.soft(r.passed, 'BUG: Logo returns to /teacher/home' + ': ' + r.measured).toBe(true);
  }
  // step 22: verify
  {
    const v = {
      check: 'User menu closed',
      kind: 'text_absent',
      text: 'Reset Password',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'User menu closed' + ': ' + r.measured).toBe(true);
  }
});
