// Saved by npm run prompt:save from prompt run PROMPT-20261117072819-desktop-bzatp on 2026-11-17.
// Fingerprint eeff8f77f9de: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   This is an END-TO-END journey: do every step in order, check each intermediate state, and verify the final outcome where a user would see it. If a step fails, say where the journey broke and report the steps after it as not done. If data was created, do the cleanup steps even when a later check failed.
//   Test case TC-05 (content, high priority): Notifications list assignment submissions, plus Student activity, Messages and How to Videos (read-only)
//   Overall objective this case belongs to: As a logged-in teacher on https://dev.nosotrosonline.com, verify the main teacher journeys end to end. (1) Create the class 'QA-AUTO Class' with one book group, confirm it appears under Active Classes with its books on its class home, and open an ebook in it to check pages, page navigation and the Activities panel. (2) Rename the QA-AUTO class, change its theme, hide it and confirm it moves to Archived Classes. (3) Open the Gradebook of 'Spanish Art - 3' and check the week calendar, semester tabs, and student and assignment search. (4) Check Class Data for the semester, the resources library search and filters, and the exams pages. (5) Open Notifications and confirm assignment submissions are listed, then browse Student activity, Messages, How to Videos, the top menus and the user menu read-only. (6) Log out and confirm the login page appears. Passing means every page loads, shows the expected content and controls respond correctly. Only the QA-AUTO class may be changed. Out of scope: hiding, closing, renaming or editing any other class, adding or removing students, sending messages, announcements or notifications, resetting the password, marking notifications as viewed, and load or security testing.
//   Start page: /teacher/home
//   You start logged in with the test account; no login steps needed.
//   Steps:
//   1. Click the notifications (bell) icon in the header, or open 'Notifications' from the menu.
//   2. Scan the list for entries about assignment submissions and note their student, assignment and date.
//   3. Scroll the list and use any filter or tab without clicking 'mark as viewed' or 'mark all as read'.
//   4. Open the 'Student activity' page from the menu.
//   5. Check that its list or table loads and use any search or date filter it offers.
//   6. Open 'Messages' and check that the inbox or conversation list loads.
//   7. Open an existing conversation to read it, but do not type or send anything.
//   8. Open 'How to Videos' and click the first video's thumbnail or title to check it opens or plays.
//   9. Return to the teacher home page.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - The Notifications page or panel opens with entries listed.
//   - At least one entry describes an assignment submission with a student and assignment name, if any exist; otherwise a clear empty state shows.
//   - No notification status changed to viewed or read.
//   - Student activity loads rows or a clear empty state, and any filter updates the list.
//   - Messages loads the conversation list and the opened conversation displays its messages.
//   - No message was sent.
//   - How to Videos shows a list of videos and the selected video opens or plays.
//   - Navigation returns to /teacher/home without error.
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 5 check(s) from the run, plus the page it ended on (the assertions below).
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - No notification marked viewed
//   - No message sent
//   - Student activity filter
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

test('notifications-list-assignment-submissions-plus-student-activity-messages [desktop]', async ({
  page
}, testInfo) => {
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
  // step 3: navigate
  await page.goto(new URL('/teacher/notifications', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 5: click
  await (
    await single(
      locatorFor(page, 'button', 'Home', true, 'Spanish Art - 3 (5wzctvctyq)'),
      'button "Home" within "Spanish Art - 3 (5wzctvctyq)"',
      'Spanish Art - 3 (5wzctvctyq)'
    )
  ).click();
  await settle(page);
  // step 7: click
  await (
    await single(locatorFor(page, 'button', 'Notifications', false, null), 'button "Notifications"', null)
  ).click();
  await settle(page);
  // step 8: verify
  {
    const v = {
      check: 'Notifications dialog lists assignment submissions',
      kind: 'text_visible',
      text: 'Submit this Assignment',
      role: null,
      name: null,
      within: 'Notifications',
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Notifications dialog lists assignment submissions' + ': ' + r.measured).toBe(true);
  }
  // step 8: click
  await (
    await single(locatorFor(page, 'button', 'Close notifications', true, null), 'button "Close notifications"', null)
  ).click();
  await settle(page);
  // step 8: click
  await (
    await single(locatorFor(page, 'button', 'Student activity', true, null), 'button "Student activity"', null)
  ).click();
  await settle(page);
  // step 10: verify
  {
    const v = {
      check: 'Student activity shows rows',
      kind: 'text_visible',
      text: 'Student, 123',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null,
      pattern: 'Student, \\d[\\d,]*'
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(
      r.passed,
      'Student activity shows rows (replayed with any number in place of the live-data number)' + ': ' + r.measured
    ).toBe(true);
  }
  // step 10: press_key
  await page.keyboard.press('Escape');
  await settle(page);
  // step 10: click
  await (await single(locatorFor(page, 'button', 'Messages', true, null), 'button "Messages"', null)).click();
  await settle(page);
  // step 11: click
  await (await single(locatorFor(page, 'button', '123 Student', false, null), 'button "123 Student"', null)).click();
  await settle(page);
  // step 12: click
  await (
    await single(locatorFor(page, 'button', 'cpradip xStudent 1', false, null), 'button "cpradip xStudent 1"', null)
  ).click();
  await settle(page);
  // step 13: verify
  {
    const v = {
      check: 'Opened conversation displays message "hy"',
      kind: 'text_visible',
      text: 'hy',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Opened conversation displays message "hy"' + ': ' + r.measured).toBe(true);
  }
  // step 14: click
  await (await single(locatorFor(page, 'button', 'CLASSES', true, null), 'button "CLASSES"', null)).click();
  await settle(page);
  // step 15: click
  await (
    await single(
      locatorFor(page, 'button', 'Home', true, 'Spanish Art - 3 (5wzctvctyq)'),
      'button "Home" within "Spanish Art - 3 (5wzctvctyq)"',
      'Spanish Art - 3 (5wzctvctyq)'
    )
  ).click();
  await settle(page);
  // step 15: click
  await (
    await single(locatorFor(page, 'button', "How to Videos & PD's", true, null), 'button "How to Videos & PD\'s"', null)
  ).click();
  await settle(page);
  // step 17: click
  await (
    await single(locatorFor(page, 'button', 'Un Día en la Escuela', false, null), 'button "Un Día en la Escuela"', null)
  ).click();
  await settle(page);
  // step 18: verify
  {
    const v = {
      check: 'Video player dialog opens',
      kind: 'text_visible',
      text: 'Un Día en la Escuela',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Video player dialog opens' + ': ' + r.measured).toBe(true);
  }
  // step 18: press_key
  await page.keyboard.press('Escape');
  await settle(page);
  // step 18: navigate
  await page.goto(new URL('/teacher/home', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 18: verify
  {
    const v = {
      check: 'Returned to teacher home',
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
    expect(r.passed, 'Returned to teacher home' + ': ' + r.measured).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/teacher/home');
});
