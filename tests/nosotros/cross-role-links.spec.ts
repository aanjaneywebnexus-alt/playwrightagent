import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import {
  api,
  apiLogin,
  BASE,
  STAMP,
  closeQuietly,
  credsFor,
  logBug,
  loginAs,
  nosotrosTest,
  setEnvValue,
  settle
} from './helpers.js';

// Tests that connect the three Nosotros roles (npm run test:crossrole, or :headed to watch):
//   SuperAdmin (OWEADMIN) - Data Browser, district "ABC"
//   Teacher "Test Two" (tests2) - teaches Spanish Art - 3, the student's class
//   Teacher2 "Clark Amelia" (clarkamelia) - a spare teacher, safe to disable
//   Student "123 Student" (seme2as) - in Spanish Art - 3
// Changes data: disables and re-enables the student and Clark Amelia, creates, assigns and
// deletes a "QA-AUTO Cross-role <time>" activity, and changes the student's password and back.
// Whatever fails, accounts are re-enabled at the end; if the password stays changed, .env has it.

const { test, shots } = nosotrosTest('superadmin', 'cross-role');
// No trace/video: recording the ebook page made closing a window take minutes (and clashed with
// the next test). Every step saves its own screenshots instead (artifacts/nosotros/<date>/cross-role).
test.use({ trace: 'off', video: 'off' });
const DISTRICT = 'ABC';
const CLASS = 'Spanish Art - 3';
const TEACHER_NAME = 'Test Two';
const STUDENT_NAME = '123 Student';
const BOOK = 'Anécdotas Inicial';
const ACTIVITY = `QA-AUTO Cross-role ${STAMP}`;
const DEACTIVATED = 'Your account is deactivated. Please coordinate with your organization.';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Screenshot of another role's window, saved with the others and attached to the report. */
async function snap(page: Page, name: string) {
  const file = `${shots}/${name}.png`;
  await page.screenshot({ path: file }).catch(() => {});
  await test
    .info()
    .attach(name, { path: file, contentType: 'image/png' })
    .catch(() => {});
}

// ---- SuperAdmin: Data Browser ---------------------------------------------------------------------

type Kind = 'Students' | 'Teachers';
const SEARCH: Record<Kind, string> = {
  Students: 'Search student by name or username...',
  Teachers: 'Search teacher by name...'
};

/** The user's row in Data Browser > district ABC > Students/Teachers > All, found by username. */
async function findUser(page: Page, kind: Kind, username: string) {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  const box = page.getByRole('combobox', { name: 'Select district' });
  // The district list can be slow to open right after the page loads: retype until "ABC" is offered.
  await expect(async () => {
    if ((await box.inputValue()) === DISTRICT) return;
    await box.click();
    await box.fill('');
    await box.fill(DISTRICT);
    await page.getByRole('option', { name: DISTRICT, exact: true }).first().click({ timeout: 5_000 });
    await expect(box).toHaveValue(DISTRICT, { timeout: 3_000 });
  }, `district ${DISTRICT} picked`).toPass({ timeout: 45_000 });
  await page.getByRole('tab', { name: kind, exact: true }).click();
  await page.getByRole('tab', { name: new RegExp(`^All ${kind} \\(\\d+\\)$`) }).click();
  await page.getByPlaceholder(SEARCH[kind]).fill(username);
  // One user left: its row is the only one with an Enabled/Disabled status button.
  const rows = page.getByRole('row').filter({ has: page.getByRole('button', { name: /^(Enabled|Disabled)$/ }) });
  await expect(rows, `${kind}: exactly one row for "${username}"`).toHaveCount(1, { timeout: 20_000 });
  return rows.first();
}

/** Turn the account on or off with its status button ("Enabled"/"Disabled") and the confirm dialog. */
async function setStatus(page: Page, kind: Kind, username: string, want: 'Enabled' | 'Disabled') {
  const row = await findUser(page, kind, username);
  const status = row.getByRole('button', { name: /^(Enabled|Disabled)$/ });
  if ((await status.innerText()).trim() === want) return;
  await status.click();
  const action = want === 'Disabled' ? 'Disable account' : 'Enable account';
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: action }) });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole('textbox').nth(1), 'the dialog names the right user').toHaveValue(username);
  await dlg.getByRole('button', { name: action, exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  await expect(status).toHaveText(want, { timeout: 15_000 });
  // The All tab with the search on: the user is counted under Active or Inactive.
  const [on, off] = want === 'Disabled' ? ['Inactive', 'Active'] : ['Active', 'Inactive'];
  await expect(page.getByRole('tab', { name: `${on} (1)` })).toBeVisible();
  await expect(page.getByRole('tab', { name: `${off} (0)` })).toBeVisible();
}

/** Logging in is refused with the "deactivated" message. */
async function expectLoginRefused(browser: Browser, account: 'student' | 'teacher2') {
  const { page, context, result } = await loginAs(browser, account);
  try {
    await snap(page, `${account}-login-while-disabled`);
    expect(result.ok, `${account} should not get in while disabled (${result.message})`).toBe(false);
    await expect(page.getByText(DEACTIVATED)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await closeQuietly(context);
  }
}

/** Logging in works and lands on the role's home. */
async function expectLoginWorks(browser: Browser, account: 'student' | 'teacher2', password?: string) {
  const { page, context, result } = await loginAs(browser, account, password);
  try {
    await snap(page, `${account}-login-${password ? 'new-password' : 'enabled'}`);
    expect(result.ok, `${account} logs in (${result.message})`).toBe(true);
    await expect(page).toHaveURL(account === 'student' ? /\/student\/home/ : /\/teacher\/home/, { timeout: 30_000 });
  } finally {
    await closeQuietly(context);
  }
}

// ---- Teacher: ebook activities ------------------------------------------------------------------

/** Dismiss the "Website tour" whenever it pops up. */
async function skipTours(page: Page) {
  await page.addLocatorHandler(page.getByRole('button', { name: 'Skip now', exact: true }), b => b.click());
}

/** Teacher home > the class's Home > open the book; waits for the Activity panel to load. */
async function openClassBook(page: Page) {
  await skipTours(page);
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await page
    .locator('article')
    .filter({ hasText: CLASS })
    .first()
    .getByRole('button', { name: 'Home', exact: true })
    .click();
  await expect(page).toHaveURL(/class-view-home/, { timeout: 30_000 });
  await page
    .getByRole('button', { name: `Open ${BOOK}`, exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/teacher\/ebook/, { timeout: 30_000 });
  await expect(page.getByRole('tab', { name: /^Activity \(([1-9]\d*)\)$/ })).toBeVisible({ timeout: 60_000 });
}

/** An activity's card in the panel (its name says e.g. "<name> Status: Unassigned Assign ..."). */
const activityCard = (page: Page, name: string | RegExp): Locator =>
  page
    .getByRole('button', { name: new RegExp(`${typeof name === 'string' ? esc(name) : name.source}.*Status:`) })
    .first();

/** Delete every activity whose name matches, confirming the site's dialog. */
async function deleteActivities(page: Page, name: RegExp) {
  for (let i = 0; i < 20; i++) {
    const del = page.getByRole('button', { name: new RegExp(`^Delete ${name.source}`) }).first();
    if (!(await del.count())) return;
    const label = (await del.getAttribute('aria-label')) || '';
    await del.scrollIntoViewIfNeeded();
    await del.click();
    // An assigned activity's trash opens a menu (Remove assignment / Delete activity) first.
    const dlg = page.getByRole('dialog').last();
    const fromMenu = page
      .getByRole('menuitem', { name: 'Delete activity' })
      .or(page.getByText('Delete activity', { exact: true }));
    await expect(dlg.or(fromMenu).first()).toBeVisible();
    if (await fromMenu.first().isVisible()) await fromMenu.first().click();
    await expect(dlg).toBeVisible();
    await test.info().attach('delete dialog', { body: await dlg.ariaSnapshot(), contentType: 'text/plain' });
    await dlg
      .getByRole('button', { name: /^(Delete|Yes|Confirm)/ })
      .last()
      .click();
    await expect(dlg).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0, { timeout: 15_000 });
    await settle(page, 800);
  }
}

// ---- Student --------------------------------------------------------------------------------------

/** The student's home shows their name and class. */
async function expectStudentHome(page: Page) {
  await expect(page).toHaveURL(/\/student\/home/, { timeout: 30_000 });
  await expect(page.getByText(STUDENT_NAME).first()).toBeVisible({ timeout: 30_000 });
  // The class shows as text: "Spanish Art - 3 (5wzctvctyq)".
  await expect(page.getByText(new RegExp(`^${esc(CLASS)} \\(\\w+\\)$`)).first()).toBeVisible({ timeout: 20_000 });
  // On narrower windows the My Assignments panel starts collapsed: open it.
  const show = page.getByRole('button', { name: 'Show assignments panel' });
  const open = page.getByRole('button', { name: 'Collapse assignments' });
  await expect(show.or(open).first()).toBeVisible({ timeout: 20_000 });
  if (await show.isVisible()) await show.click();
  await expect(open).toBeVisible();
}

// ---- Shared flows for the longer tests ------------------------------------------------------------

/** Teacher: create a one-question (Written Response) activity in the book; it starts Unassigned. */
async function createActivity(t: Page, name: string) {
  await t.getByRole('button', { name: 'Assignment', exact: true }).click();
  const dlg = t.getByRole('dialog').filter({ hasText: 'Create Activity' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('textbox', { name: 'Display Name *' }).fill(name);
  const editors = dlg.locator('.ProseMirror[contenteditable="true"]:visible');
  await expect(editors).toHaveCount(2);
  await editors.nth(0).fill('Lee la pregunta y responde.');
  await editors.nth(1).fill('¿Cuál es tu comida favorita y por qué?');
  await dlg.getByRole('button', { name: 'Save activity', exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 30_000 });
  await expect(activityCard(t, name)).toContainText('Unassigned', { timeout: 30_000 });
}

/** Teacher: the Assign dialog for an activity (Assign on a new one, Editar fechas on an assigned one). */
async function assignDialog(t: Page, name: string, button: 'Assign' | 'Editar fechas') {
  await activityCard(t, name).getByRole('button', { name: button, exact: true }).click();
  const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name: 'Assign Activity' }) });
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Type a date into one of the Assign dialog's date fields (Month / Day / Year spinbuttons). */
async function setDate(group: Locator, d: Date) {
  for (const [part, value] of [
    ['Month', d.getMonth() + 1],
    ['Day', d.getDate()],
    ['Year', d.getFullYear()]
  ] as const) {
    const box = group.getByRole('spinbutton', { name: part, exact: true });
    const text = String(value).padStart(part === 'Year' ? 4 : 2, '0');
    await box.click();
    await box.pressSequentially(text);
    await expect(box, `${part} is ${text}`).toHaveText(text);
  }
}

/** Every Start/Due date field in the dialog (general settings and the class's own), set to `d`. */
async function setAllDates(dlg: Locator, start: Date, due: Date) {
  // The dialog loads the page's other assignments after it opens, and the dates reset when it
  // finishes: wait for that first.
  await expect(dlg.getByText(/^Loading/)).toHaveCount(0, { timeout: 30_000 });
  await settle(dlg.page(), 1000);
  const groups = dlg.getByRole('group').filter({ has: dlg.getByRole('spinbutton', { name: 'Day' }) });
  const n = await groups.count();
  // The fields come in pairs: Start Date, Due Date (general settings, then the class).
  for (let i = 0; i < n; i++) await setDate(groups.nth(i), i % 2 === 0 ? start : due);
}

/** Teacher: assign with the defaults (current class, starts now, due tonight). */
async function assign(t: Page, name: string) {
  const dlg = await assignDialog(t, name, 'Assign');
  await expect(dlg.getByRole('heading', { name: new RegExp(`^${esc(CLASS)} \\(`) })).toBeVisible();
  await dlg.getByRole('button', { name: 'Assign Activity', exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 30_000 });
  await expect(activityCard(t, name)).not.toContainText('Unassigned', { timeout: 30_000 });
}

/** Student: open the My Assignments panel and return the row for an activity's button (e.g. Take Now). */
async function myAssignments(s: Page) {
  await expectStudentHome(s);
  await settle(s, 1500);
}
const studentButton = (s: Page, verb: 'Take Now' | 'Resume' | 'Retake', name: string) =>
  s.getByRole('button', { name: `${verb} ${name}`, exact: true });

/** Student: the Notifications panel, open. */
async function studentNotifications(s: Page) {
  await s.getByRole('button', { name: 'Notifications' }).first().click();
  const dlg = s.getByRole('dialog', { name: 'Notifications' });
  await expect(dlg).toBeVisible();
  return dlg;
}

/** One notification about an activity, e.g. "Your teacher Assigned this Activity". */
const notification = (panel: Locator, name: string, text: string | RegExp) =>
  panel.getByRole('button', { name: new RegExp(`^${esc(name)}`) }).filter({ hasText: text });

/** Close the "Instruction" (audio) box the student ebook may open first. */
async function closeInstruction(s: Page) {
  const instruction = s.getByRole('dialog').filter({ hasText: 'Instruction' });
  if (
    await instruction.waitFor({ timeout: 8_000 }).then(
      () => true,
      () => false
    )
  )
    await instruction.getByRole('button', { name: 'Close' }).first().click();
}

/** Student: open the activity from My Assignments, answer the question and submit. */
async function studentSubmits(s: Page, name: string, answer: string) {
  await myAssignments(s);
  const start = studentButton(s, 'Take Now', name).or(studentButton(s, 'Resume', name));
  await expect(start).toBeVisible({ timeout: 30_000 });
  await start.click();
  await expect(s).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
  // An "Instruction" (audio) box may open first.
  const instruction = s.getByRole('dialog').filter({ hasText: 'Instruction' });
  if (
    await instruction.waitFor({ timeout: 8_000 }).then(
      () => true,
      () => false
    )
  )
    await instruction.getByRole('button', { name: 'Close' }).first().click();
  await expect(s.getByRole('heading', { name, level: 2 })).toBeVisible({ timeout: 30_000 });
  const editor = s.locator('.ProseMirror[contenteditable="true"]:visible').last();
  await editor.click();
  await editor.pressSequentially(answer, { delay: 15 });
  const submit = s.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeEnabled();
  await submit.click();
  const confirm = s.getByRole('dialog').filter({ has: s.getByRole('button', { name: /^(Submit|Yes|Confirm)/ }) });
  if (
    await confirm.waitFor({ timeout: 4_000 }).then(
      () => true,
      () => false
    )
  )
    await confirm
      .getByRole('button', { name: /^(Submit|Yes|Confirm)/ })
      .last()
      .click();
  await expect(s.getByRole('button', { name: 'Submit', exact: true })).toBeHidden({ timeout: 30_000 });
}

/** Teacher: the "Ver entregas" (submissions) window of an activity, with the student's line. */
async function submissions(t: Page, name: string) {
  await activityCard(t, name).getByRole('button', { name: 'Ver entregas' }).click();
  const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name, level: 1 }) });
  await expect(dlg).toBeVisible({ timeout: 30_000 });
  const student = dlg.getByRole('button', { name: new RegExp(`${esc(STUDENT_NAME)} ${esc(CLASS)}`) });
  await expect(student).toBeVisible({ timeout: 30_000 });
  return { dlg, student };
}

/** The Change Password dialog for a Data Browser user; also updates .env (`envKey`) right away. */
async function changePassword(page: Page, kind: Kind, username: string, to: string, envKey: string) {
  const row = await findUser(page, kind, username);
  await row.getByRole('button', { name: kind === 'Students' ? 'Student actions' : 'Teacher actions' }).click();
  await page.getByRole('menuitem', { name: 'Change Password', exact: true }).click();
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Change Password' }) });
  await expect(dlg).toContainText(username);
  const boxes = dlg.getByRole('textbox');
  await boxes.nth(0).fill(to);
  await boxes.nth(1).fill(to);
  await dlg.getByRole('button', { name: 'Change Password', exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  setEnvValue(envKey, to);
}

/** Student: from their home, the header's Messages button (keeps the login, unlike a fresh page load). */
async function studentMessages(s: Page) {
  await expectStudentHome(s);
  await s.getByRole('button', { name: 'Messages' }).first().click();
  await expect(s).toHaveURL(/\/student\/messages/, { timeout: 30_000 });
}

/** Type into a chat box key by key (pasting the text in at once leaves Send disabled), then Send. */
async function sendMessage(page: Page, box: Locator, text: string) {
  await box.click();
  await box.pressSequentially(text, { delay: 20 });
  const send = page.getByRole('button', { name: 'Send message' });
  await expect(send).toBeEnabled();
  await send.click();
}

/** Student: the chat with their teacher in the Messages list (its name also carries the last message). */
const teacherChat = (s: Page) =>
  s.getByRole('main').getByRole('complementary').getByRole('button').filter({ hasText: TEACHER_NAME }).first();

/** Teacher: the Messages page with the class picked. */
async function teacherMessages(t: Page) {
  await t.goto(`${BASE}/teacher/messages`, { waitUntil: 'domcontentloaded' });
  await t.getByRole('button', { name: 'Switch class' }).click();
  await t
    .getByRole('option', { name: CLASS })
    .or(t.getByRole('menuitem', { name: CLASS }))
    .first()
    .click();
  await expect(t.getByRole('button', { name: 'Switch class' })).toContainText(CLASS);
}

// ===================================================================================================

test.describe('Cross-role: SuperAdmin, teacher and student', () => {
  // Not serial: each test sets up and cleans up its own data, so one failure must not skip the
  // rest. "default" still runs them one at a time (never two logins as the same account at once),
  // and one retry absorbs a flaky step.
  test.describe.configure({ mode: 'default', retries: 1 });
  test.beforeEach(() => {
    test.setTimeout(6 * 60_000);
  });

  test('SuperAdmin disables the student: the student cannot log in; enabling gives access back', async ({
    page,
    browser
  }) => {
    const student = credsFor('student')!.username;
    try {
      await test.step('Data Browser: the student is Enabled, in Spanish Art - 3', async () => {
        const row = await findUser(page, 'Students', student);
        await expect(row.getByRole('button', { name: 'Enabled', exact: true })).toBeVisible();
        await expect(row).toContainText(CLASS);
      });
      await test.step('the student can log in before', () => expectLoginWorks(browser, 'student'));
      await test.step('disable the account (Status: Enabled > Disable account); it moves to Inactive', () =>
        setStatus(page, 'Students', student, 'Disabled'));
      await test.step(`the student's login is refused: "${DEACTIVATED}"`, () => expectLoginRefused(browser, 'student'));
      await test.step('enable the account again; it moves back to Active', () =>
        setStatus(page, 'Students', student, 'Enabled'));
      await test.step('the student can log in again', () => expectLoginWorks(browser, 'student'));
    } finally {
      await setStatus(page, 'Students', student, 'Enabled');
    }
  });

  test('SuperAdmin disables teacher Clark Amelia: she cannot log in; enabling gives access back', async ({
    page,
    browser
  }) => {
    const teacher = credsFor('teacher2')!.username;
    try {
      await test.step('the teacher can log in before', () => expectLoginWorks(browser, 'teacher2'));
      await test.step('disable the account; it moves to Inactive', () =>
        setStatus(page, 'Teachers', teacher, 'Disabled'));
      await test.step("the teacher's login is refused", () => expectLoginRefused(browser, 'teacher2'));
      await test.step('enable the account again', () => setStatus(page, 'Teachers', teacher, 'Enabled'));
      await test.step('the teacher can log in again', () => expectLoginWorks(browser, 'teacher2'));
    } finally {
      await setStatus(page, 'Teachers', teacher, 'Enabled');
    }
  });

  test('Teacher assigns an activity to Spanish Art - 3: the student sees it; deleted, it goes away', async ({
    browser
  }) => {
    const teacher = await loginAs(browser, 'teacher');
    expect(teacher.result.ok, teacher.result.message).toBe(true);
    const t = teacher.page;
    try {
      await test.step(`open ${BOOK} in ${CLASS}; remove QA-AUTO Cross-role activities left by earlier runs`, async () => {
        await openClassBook(t);
        await deleteActivities(t, /QA-AUTO Cross-role/);
      });
      await test.step(`create "${ACTIVITY}" (one Written Response question)`, async () => {
        await t.getByRole('button', { name: 'Assignment', exact: true }).click();
        const dlg = t.getByRole('dialog').filter({ hasText: 'Create Activity' });
        await expect(dlg).toBeVisible();
        await dlg.getByRole('textbox', { name: 'Display Name *' }).fill(ACTIVITY);
        const editors = dlg.locator('.ProseMirror[contenteditable="true"]:visible');
        await expect(editors).toHaveCount(2); // instructions, question
        await editors.nth(0).fill('Lee la pregunta y responde.');
        await editors.nth(1).fill('¿Cuál es tu comida favorita y por qué?');
        await dlg.getByRole('button', { name: 'Save activity', exact: true }).click();
        await expect(dlg).toBeHidden({ timeout: 30_000 });
        await expect(activityCard(t, ACTIVITY)).toContainText('Unassigned', { timeout: 30_000 });
      });
      await test.step(`assign it to ${CLASS} (starts now, due today)`, async () => {
        await activityCard(t, ACTIVITY).getByRole('button', { name: 'Assign', exact: true }).click();
        const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name: 'Assign Activity' }) });
        await expect(dlg).toBeVisible();
        await expect(dlg.getByRole('heading', { name: new RegExp(`^${esc(CLASS)} \\(`) })).toBeVisible();
        await dlg.getByRole('button', { name: 'Assign Activity', exact: true }).click();
        await expect(dlg).toBeHidden({ timeout: 30_000 });
        await expect(activityCard(t, ACTIVITY)).not.toContainText('Unassigned', { timeout: 30_000 });
        await snap(t, 'teacher-activity-assigned');
      });
      await test.step('the student sees it under My Assignments', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await expectStudentHome(s.page);
          await expect(s.page.getByRole('button', { name: `Take Now ${ACTIVITY}` })).toBeVisible({ timeout: 30_000 });
          await snap(s.page, 'student-sees-assignment');
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step('the teacher deletes it; the student no longer sees it', async () => {
        await openClassBook(t);
        await deleteActivities(t, new RegExp(esc(ACTIVITY)));
        const s = await loginAs(browser, 'student');
        try {
          await expectStudentHome(s.page);
          await settle(s.page, 3000);
          await expect(s.page.getByText(ACTIVITY)).toHaveCount(0);
          await snap(s.page, 'student-after-delete');
        } finally {
          await closeQuietly(s.context);
        }
      });
    } finally {
      await snap(t, 'teacher-end');
      await closeQuietly(teacher.context);
    }
  });

  test("Data Browser, the teacher's Gradebook and the student's home agree on class and teacher", async ({
    page,
    browser
  }) => {
    await test.step(`Data Browser: ${STUDENT_NAME} is in ${CLASS}, primary teacher ${TEACHER_NAME}`, async () => {
      const row = await findUser(page, 'Students', credsFor('student')!.username);
      await expect(row.getByRole('button', { name: `View class ${CLASS}` })).toBeVisible();
      await expect(row.getByRole('button', { name: `View teacher ${TEACHER_NAME}` })).toBeVisible();
    });
    await test.step('the Time Spent Report names the same class and teacher', async () => {
      const row = await findUser(page, 'Students', credsFor('student')!.username);
      await row.getByRole('button', { name: 'Student actions' }).click();
      await page.getByRole('menuitem', { name: 'Time spent report', exact: true }).click();
      const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Time Spent Report' }) });
      await expect(dlg).toContainText(STUDENT_NAME);
      await expect(dlg).toContainText(CLASS);
      await expect(dlg).toContainText(TEACHER_NAME);
      // The metrics themselves aren't built yet (the dialog says so): note it, don't fail on it.
      const pending = dlg.getByText(/will appear here once the reporting API is connected/);
      if (await pending.isVisible())
        test.info().annotations.push({ type: 'note', description: 'Time Spent Report: metrics not available yet.' });
      await dlg.getByRole('button', { name: 'Close' }).last().click();
    });
    await test.step(`the student's home shows ${CLASS}`, async () => {
      const s = await loginAs(browser, 'student');
      try {
        await expectStudentHome(s.page);
      } finally {
        await closeQuietly(s.context);
      }
    });
    await test.step(`${TEACHER_NAME}'s Gradebook for ${CLASS} lists ${STUDENT_NAME}`, async () => {
      const t = await loginAs(browser, 'teacher');
      try {
        await skipTours(t.page);
        await expect(t.page.getByRole('button', { name: 'User menu' })).toContainText(TEACHER_NAME, {
          timeout: 30_000
        });
        const card = t.page.locator('article').filter({ hasText: CLASS }).first();
        await card.getByRole('button', { name: 'Gradebook', exact: true }).click();
        await expect(t.page.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible({ timeout: 30_000 });
        // Names are "Last, First": 123 Student -> "Student, 123".
        await expect(t.page.getByRole('button', { name: 'Actions for Student, 123', exact: true })).toBeVisible({
          timeout: 30_000
        });
        await snap(t.page, 'teacher-gradebook-lists-student');
      } finally {
        await closeQuietly(t.context);
      }
    });
  });

  test('SuperAdmin "Login as" the student opens the student\'s own home', async ({ page }) => {
    const row = await findUser(page, 'Students', credsFor('student')!.username);
    await row.getByRole('button', { name: 'Student actions' }).click();
    const popup = page.waitForEvent('popup');
    await page.getByRole('menuitem', { name: /^Login as/ }).click();
    const s = await popup;
    await expectStudentHome(s);
    await snap(s, 'login-as-student');
    await s.close();
  });

  test("SuperAdmin changes the student's password: the old one stops working, the new one works", async ({
    page,
    browser
  }) => {
    const { username, password: original } = credsFor('student')!;
    const temp = `Qa${STAMP.slice(-6)}#x`;
    const change = async (to: string) => {
      const row = await findUser(page, 'Students', username);
      await row.getByRole('button', { name: 'Student actions' }).click();
      await page.getByRole('menuitem', { name: 'Change Password', exact: true }).click();
      const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Change Password' }) });
      await expect(dlg).toContainText(username);
      const boxes = dlg.getByRole('textbox');
      await boxes.nth(0).fill(to);
      await boxes.nth(1).fill(to);
      await dlg.getByRole('button', { name: 'Change Password', exact: true }).click();
      await expect(dlg).toBeHidden({ timeout: 15_000 });
      // Keep .env in step with the site straight away, whatever happens next.
      setEnvValue('SITE_PASSWORD_STUDENT', to);
    };
    await test.step('change the password to a new one (.env updated)', () => change(temp));
    try {
      await test.step('the old password is refused', async () => {
        const s = await loginAs(browser, 'student', original);
        try {
          await snap(s.page, 'student-old-password');
          expect(s.result.ok, 'the old password should no longer work').toBe(false);
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step('the new password works', () => expectLoginWorks(browser, 'student', temp));
    } finally {
      await test.step('set the original password back (.env updated)', () => change(original));
    }
    await test.step('the original password works again', () => expectLoginWorks(browser, 'student'));
  });
});

// ===================================================================================================
// More links between the roles: npm run test:crossrole (all), or -g "<title words>" for one.

test.describe('Cross-role: more SuperAdmin, teacher and student links', () => {
  // See the note on the first group: independent tests, run one at a time, with one retry.
  test.describe.configure({ mode: 'default', retries: 1 });
  test.beforeEach(() => {
    test.setTimeout(10 * 60_000);
  });

  test('Student opens an assigned activity from its notification without submitting it', async ({ browser }) => {
    const name = `QA-AUTO Cross-role notification ${STAMP}`;
    const teacher = await loginAs(browser, 'teacher');
    expect(teacher.result.ok, `teacher login: ${teacher.result.message}`).toBe(true);
    const t = teacher.page;
    let student: Awaited<ReturnType<typeof loginAs>> | undefined;
    let activityId = '';
    try {
      await openClassBook(t);
      const createdResponse = t.waitForResponse(
        response =>
          response.request().method() === 'POST' && /\/api\/activities\/book-assignment(?:\?|$)/.test(response.url()),
        { timeout: 30_000 }
      );
      await createActivity(t, name);
      const response = await createdResponse;
      const payload = (await response.json()) as { data?: Record<string, unknown> } & Record<string, unknown>;
      const record = (payload.data ?? payload) as Record<string, unknown>;
      activityId = String(record.id ?? record.activityId ?? record.activity_id ?? '');
      expect(activityId, 'the created activity has an id for cleanup').not.toBe('');
      await assign(t, name);

      student = await loginAs(browser, 'student');
      expect(student.result.ok, `student login: ${student.result.message}`).toBe(true);
      await myAssignments(student.page);
      const panel = await studentNotifications(student.page);
      const assignedNotice = notification(panel, name, 'Your teacher Assigned this Activity');
      await expect(assignedNotice, 'the student receives the assignment notification').toBeVisible({
        timeout: 30_000
      });
      await assignedNotice.click();
      await expect(student.page).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
      await closeInstruction(student.page);
      await expect(student.page.getByRole('heading', { name, level: 2 })).toBeVisible({ timeout: 30_000 });
      await expect(student.page.getByRole('button', { name: 'Submit', exact: true })).toBeVisible();
    } finally {
      try {
        if (activityId) {
          const teacherApi = await apiLogin('teacher');
          const cleanup = await api('DELETE', `/activities/book-assignment/${activityId}`, teacherApi);
          expect([200, 204, 404], `activity cleanup returned ${cleanup.status}`).toContain(cleanup.status);
        }
      } finally {
        if (student) await closeQuietly(student.context);
        await closeQuietly(teacher.context);
      }
    }
  });

  test('Student response draft survives leaving the activity and resuming it', async ({ browser }) => {
    const name = `QA-AUTO Cross-role response draft ${STAMP}`;
    const answer = `QA-AUTO unsent response ${STAMP}`;
    const teacher = await loginAs(browser, 'teacher');
    expect(teacher.result.ok, `teacher login: ${teacher.result.message}`).toBe(true);
    const t = teacher.page;
    let student: Awaited<ReturnType<typeof loginAs>> | undefined;
    let activityId = '';
    try {
      await openClassBook(t);
      const createdResponse = t.waitForResponse(
        response =>
          response.request().method() === 'POST' && /\/api\/activities\/book-assignment(?:\?|$)/.test(response.url()),
        { timeout: 30_000 }
      );
      await createActivity(t, name);
      const response = await createdResponse;
      const payload = (await response.json()) as { data?: Record<string, unknown> } & Record<string, unknown>;
      const record = (payload.data ?? payload) as Record<string, unknown>;
      activityId = String(record.id ?? record.activityId ?? record.activity_id ?? '');
      expect(activityId, 'the created activity has an id for cleanup').not.toBe('');
      await assign(t, name);

      student = await loginAs(browser, 'student');
      expect(student.result.ok, `student login: ${student.result.message}`).toBe(true);
      const s = student.page;
      await myAssignments(s);
      const start = studentButton(s, 'Take Now', name).or(studentButton(s, 'Resume', name));
      await expect(start).toBeVisible({ timeout: 30_000 });
      await start.click();
      await expect(s).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
      await closeInstruction(s);
      await expect(s.getByRole('heading', { name, level: 2 })).toBeVisible({ timeout: 30_000 });

      const responseEditor = s.locator('.ProseMirror[contenteditable="true"]:visible').last();
      await responseEditor.fill(answer);
      await responseEditor.press('Tab');
      await settle(s, 2500);

      await s.goto(`${BASE}/student/home`, { waitUntil: 'domcontentloaded' });
      await myAssignments(s);
      const resume = studentButton(s, 'Resume', name);
      await expect(resume, 'an unfinished response is resumable').toBeVisible({ timeout: 30_000 });
      await resume.click();
      await expect(s).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
      await closeInstruction(s);
      await expect(s.getByRole('heading', { name, level: 2 })).toBeVisible({ timeout: 30_000 });
      await expect(
        s.locator('.ProseMirror[contenteditable="true"]:visible').last(),
        'the unsent response is restored'
      ).toContainText(answer, { timeout: 20_000 });
      await expect(s.getByRole('button', { name: 'Submit', exact: true })).toBeVisible();
    } finally {
      try {
        if (activityId) {
          const teacherApi = await apiLogin('teacher');
          const cleanup = await api('DELETE', `/activities/book-assignment/${activityId}`, teacherApi);
          expect([200, 204, 404], `activity cleanup returned ${cleanup.status}`).toContain(cleanup.status);
        }
      } finally {
        if (student) await closeQuietly(student.context);
        await closeQuietly(teacher.context);
      }
    }
  });

  test('Student reads the class book and returns to the first page without starting an assignment', async ({
    browser
  }) => {
    const student = await loginAs(browser, 'student');
    expect(student.result.ok, `student login: ${student.result.message}`).toBe(true);
    const page = student.page;
    try {
      await expectStudentHome(page);
      await page.getByRole('button', { name: 'EBOOK', exact: true }).click();
      await page.getByRole('menuitem', { name: BOOK, exact: true }).first().click();
      await expect(page).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
      await closeInstruction(page);

      const previous = page.getByRole('button', { name: 'Previous book page' });
      const next = page.getByRole('button', { name: 'Next book page' });
      await expect(next, 'the class book has a readable next page').toBeEnabled({ timeout: 30_000 });
      await expect(previous, 'the reader starts at the beginning').toBeDisabled();
      await next.click();
      await expect(previous, 'the previous page becomes available').toBeEnabled();
      await previous.click();
      await expect(previous, 'the reader returns to the first page').toBeDisabled();

      await page.goto(`${BASE}/student/home`, { waitUntil: 'domcontentloaded' });
      await expectStudentHome(page);
    } finally {
      await closeQuietly(student.context);
    }
  });

  test('SuperAdmin, teacher, and student confirm access to the shared class', async ({ browser, page }) => {
    const teacher = await loginAs(browser, 'teacher');
    const student = await loginAs(browser, 'student');
    expect(teacher.result.ok, `teacher login: ${teacher.result.message}`).toBe(true);
    expect(student.result.ok, `student login: ${student.result.message}`).toBe(true);
    const t = teacher.page;
    const s = student.page;

    try {
      await test.step('SuperAdmin confirms the teacher and student are active in the district', async () => {
        const teacherRow = await findUser(page, 'Teachers', credsFor('teacher')!.username);
        await expect(teacherRow).toContainText(new RegExp(TEACHER_NAME.split(/\s+/).map(esc).join('\\s*')));
        await expect(teacherRow.getByRole('button', { name: 'Enabled' })).toBeVisible();
        const studentRow = await findUser(page, 'Students', credsFor('student')!.username);
        await expect(studentRow).toContainText(new RegExp(STUDENT_NAME.split(/\s+/).map(esc).join('\\s*')));
        await expect(studentRow.getByRole('button', { name: 'Enabled' })).toBeVisible();
        await snap(page, 'three-role-admin-confirms-accounts');
      });

      await test.step('teacher opens the Spanish Art - 3 class book', async () => {
        await openClassBook(t);
        await expect(t.getByRole('tab', { name: /^Activity \(\d+\)$/ })).toBeVisible();
      });

      await test.step('student sees Spanish Art - 3 on their home page', async () => {
        await expectStudentHome(s);
      });
    } finally {
      await closeQuietly(student.context);
      await closeQuietly(teacher.context);
    }
  });

  test('SuperAdmin impersonates the primary teacher and student to cross-check their class', async ({ page }) => {
    let teacherPage: Page | undefined;
    let studentPage: Page | undefined;

    try {
      await test.step('SuperAdmin opens the primary teacher account', async () => {
        const row = await findUser(page, 'Teachers', credsFor('teacher')!.username);
        await row.getByRole('button', { name: 'Teacher actions' }).click();
        const popup = page.waitForEvent('popup');
        await page.getByRole('menuitem', { name: 'Login as Teacher', exact: true }).click();
        teacherPage = await popup;
        await skipTours(teacherPage);
        await expect(teacherPage).toHaveURL(/\/teacher\/home/, { timeout: 30_000 });
        await expect(teacherPage.getByRole('button', { name: 'User menu' })).toContainText(TEACHER_NAME, {
          timeout: 30_000
        });
      });

      await test.step('the teacher Gradebook lists the student in the shared class', async () => {
        const classCard = teacherPage!.locator('article').filter({ hasText: CLASS }).first();
        await expect(classCard).toBeVisible({ timeout: 30_000 });
        await classCard.getByRole('button', { name: 'Gradebook', exact: true }).click();
        await expect(teacherPage!.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible({
          timeout: 30_000
        });
        await expect(teacherPage!.getByRole('button', { name: 'Actions for Student, 123', exact: true })).toBeVisible({
          timeout: 30_000
        });
        await snap(teacherPage!, 'impersonated-primary-teacher-gradebook');
      });

      await test.step('SuperAdmin opens the student account and confirms the same class', async () => {
        await teacherPage!.close();
        const row = await findUser(page, 'Students', credsFor('student')!.username);
        await row.getByRole('button', { name: 'Student actions' }).click();
        const popup = page.waitForEvent('popup');
        await page.getByRole('menuitem', { name: /^Login as/ }).click();
        studentPage = await popup;
        await expectStudentHome(studentPage);
        await snap(studentPage, 'impersonated-student-shared-class');
      });
    } finally {
      await teacherPage?.close().catch(() => {});
      await studentPage?.close().catch(() => {});
    }
  });

  test('Full cross-role assignment, submission, grading, authorization, and cleanup journey', async ({ browser }) => {
    const name = `QA-AUTO Full journey ${STAMP}`;
    const feedback = `QA-AUTO feedback ${STAMP}`;
    const teacher = await loginAs(browser, 'teacher');
    const student = await loginAs(browser, 'student');
    expect(teacher.result.ok, `teacher login: ${teacher.result.message}`).toBe(true);
    expect(student.result.ok, `student login: ${student.result.message}`).toBe(true);
    const t = teacher.page;
    const s = student.page;
    let activityId = '';

    try {
      await test.step('teacher creates a disposable unassigned activity', async () => {
        await openClassBook(t);
        const createdResponse = t.waitForResponse(
          response =>
            response.request().method() === 'POST' && /\/api\/activities\/book-assignment(?:\?|$)/.test(response.url()),
          { timeout: 30_000 }
        );
        await createActivity(t, name);
        const response = await createdResponse;
        const payload = (await response.json()) as { data?: Record<string, unknown> } & Record<string, unknown>;
        const record = (payload.data ?? payload) as Record<string, unknown>;
        activityId = String(record.id ?? record.activityId ?? record.activity_id ?? '');
        expect(activityId, 'the created activity has an id for authorization checks').not.toBe('');
        await expect(activityCard(t, name)).toContainText('Unassigned');
      });

      await test.step('student home and class are correct; the unassigned activity is not available', async () => {
        await expectStudentHome(s);
        await myAssignments(s);
        await expect(studentButton(s, 'Take Now', name)).toHaveCount(0);
        await expect(studentButton(s, 'Resume', name)).toHaveCount(0);
      });

      await test.step('a different teacher cannot assign the activity into the owner class', async () => {
        const owner = await apiLogin('teacher');
        const otherTeacher = await apiLogin('teacher2');
        const classesResponse = await api('GET', `/users/${owner.userId}/classes?view=list`, owner);
        const payload = (classesResponse.body.data ?? classesResponse.body) as
          Record<string, unknown> | Record<string, unknown>[];
        const classes = Array.isArray(payload)
          ? payload
          : ((payload.classes ?? payload.items ?? []) as Record<string, unknown>[]);
        const ownerClass = classes.find(c =>
          new RegExp(esc(CLASS)).test(String(c.displayName ?? c.name ?? c.className ?? ''))
        );
        expect(ownerClass, `owner account has class "${CLASS}"`).toBeTruthy();
        const classId = String(ownerClass!.id ?? ownerClass!.classId ?? ownerClass!.class_id ?? '');
        expect(classId, 'the owner class has an id').not.toBe('');

        const attempt = await api('POST', `/activities/${activityId}/class-assignments`, otherTeacher, {
          classId,
          activityId,
          displayName: name,
          classIds: [classId],
          scheduleAt: new Date().toISOString(),
          dueDate: new Date(Date.now() + 86_400_000).toISOString()
        });

        const actualActivity = await api('GET', `/activities/assigned/teacher?classId=${classId}&timezone=UTC`, owner);
        expect(
          JSON.stringify(actualActivity.body),
          'a different teacher cannot add the activity to the owner class'
        ).not.toContain(name);
        await expect(activityCard(t, name)).toContainText('Unassigned');

        if (attempt.status >= 200 && attempt.status < 300) {
          logBug(
            'API: a non-owner teacher receives success when assigning another teacher’s activity',
            `Cross-role UI journey: POST /api/activities/{id}/class-assignments as teacher2 returned ` +
              `${attempt.status}; the activity remained unassigned and was not visible in the owner class list.`
          );
        } else {
          expect(attempt.status, 'non-owner assignment is forbidden').toBe(403);
        }
      });

      await test.step('the owner assigns the activity and the student can see the new work', async () => {
        await assign(t, name);
        await myAssignments(s);
        await expect(studentButton(s, 'Take Now', name).or(studentButton(s, 'Resume', name))).toBeVisible({
          timeout: 30_000
        });
      });

      await test.step('the student receives the assignment notification', async () => {
        const panel = await studentNotifications(s);
        await expect(notification(panel, name, 'Your teacher Assigned this Activity')).toBeVisible({
          timeout: 30_000
        });
        await s.getByRole('button', { name: 'Close notifications' }).click();
      });

      await test.step('teacher sees the student has not started yet', async () => {
        await openClassBook(t);
        const { dlg, student: row } = await submissions(t, name);
        await expect(row).toContainText('Not started');
        await dlg.getByRole('button', { name: 'Back' }).first().click();
      });

      await test.step('student submits a response and pending actions disappear', async () => {
        await s.goto(`${BASE}/student/home`, { waitUntil: 'domcontentloaded' });
        await expectStudentHome(s);
        await studentSubmits(s, name, 'Mi comida favorita es la paella porque la cocina mi abuela.');
        await s.goto(`${BASE}/student/home`, { waitUntil: 'domcontentloaded' });
        await myAssignments(s);
        await expect(studentButton(s, 'Take Now', name)).toHaveCount(0, { timeout: 30_000 });
        await expect(studentButton(s, 'Resume', name)).toHaveCount(0);
      });

      await test.step('teacher receives the submission notification and sees a submitted timestamp', async () => {
        await openClassBook(t);
        await t.getByRole('button', { name: 'Notifications' }).first().click();
        const panel = t.getByRole('dialog', { name: 'Notifications' });
        await expect(notification(panel, name, `${STUDENT_NAME} Submit this Assignment`)).toBeVisible({
          timeout: 30_000
        });
        await t.getByRole('button', { name: 'Close notifications' }).click();

        const { dlg, student: row } = await submissions(t, name);
        await expect(row).not.toContainText('Not started');
        await row.click();
        await expect(dlg.getByRole('main')).toContainText(`${STUDENT_NAME} (${CLASS})`);
        await expect(dlg.getByRole('main')).not.toContainText(/Submitted on:\s*—/);
      });

      await test.step('teacher grades the response and returns the grade with feedback', async () => {
        const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name, level: 1 }) });
        await dlg.getByRole('textbox', { name: 'Write feedback for the student…' }).fill(feedback);
        const grade = dlg.getByRole('textbox', { name: 'Final Grade (out of 4)' });
        await expect(grade, 'the submission detail exposes its grade field').toBeVisible({ timeout: 30_000 });
        await grade.fill('3');
        await dlg.getByRole('button', { name: 'Update Grade' }).click();
        await settle(t, 2500);
        const returnGrade = dlg.getByRole('button', { name: 'Return grade' });
        if (await returnGrade.isEnabled().catch(() => false)) await returnGrade.click();
        await settle(t, 2500);
        await expect(grade).toHaveValue('3');
        await dlg.getByRole('button', { name: 'Back' }).first().click();
      });

      await test.step('student can open the returned work and see the 3/4 grade', async () => {
        await myAssignments(s);
        await s
          .getByRole('button', { name: `Open book page and activities for ${name}` })
          .first()
          .click();
        await expect(s).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
        await closeInstruction(s);
        await expect(s.getByText(/75\s*%|3\s*\/\s*4/).first()).toBeVisible({ timeout: 30_000 });
      });

      await test.step('the owner removes the assignment and it disappears for the student', async () => {
        await openClassBook(t);
        await activityCard(t, name)
          .getByRole('button', { name: `Delete ${name}` })
          .click();
        const removeAssignment = t
          .getByRole('menuitem', { name: 'Remove assignment' })
          .or(t.getByText('Remove assignment', { exact: true }))
          .first();
        await expect(removeAssignment).toBeVisible({ timeout: 30_000 });
        await removeAssignment.click();
        const dialog = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name: 'Remove Assignment' }) });
        await expect(dialog).toContainText('Students will no longer see this activity.');
        await dialog.getByRole('button', { name: 'Remove Assignment', exact: true }).click();
        await expect(dialog).toBeHidden({ timeout: 20_000 });
        await expect(activityCard(t, name)).toContainText('Unassigned', { timeout: 30_000 });

        await s.goto(`${BASE}/student/home`, { waitUntil: 'domcontentloaded' });
        await myAssignments(s);
        await expect(studentButton(s, 'Take Now', name)).toHaveCount(0, { timeout: 20_000 });
        await expect(studentButton(s, 'Resume', name)).toHaveCount(0);
      });

      await test.step('teacher home and student home remain usable after the workflow', async () => {
        await t.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
        await expect(t.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
          timeout: 30_000
        });
        await s.goto(`${BASE}/student/home`, { waitUntil: 'domcontentloaded' });
        await expectStudentHome(s);
      });

      await test.step('delete the disposable activity and verify its book entry is gone', async () => {
        await openClassBook(t);
        await deleteActivities(t, new RegExp(esc(name)));
        await expect(activityCard(t, name)).toHaveCount(0);
      });
    } finally {
      await openClassBook(t).catch(() => {});
      await deleteActivities(t, new RegExp(esc(name))).catch(() => {});
      await closeQuietly(student.context);
      await closeQuietly(teacher.context);
    }
  });

  test('Student submits work: the teacher is notified, sees it, grades it; the student sees the grade', async ({
    browser
  }) => {
    const name = `QA-AUTO Cross-role grade ${STAMP}`;
    const teacher = await loginAs(browser, 'teacher');
    expect(teacher.result.ok, teacher.result.message).toBe(true);
    const t = teacher.page;
    try {
      await test.step(`teacher creates and assigns "${name}"`, async () => {
        await openClassBook(t);
        await deleteActivities(t, /QA-AUTO Cross-role/);
        await createActivity(t, name);
        await assign(t, name);
      });
      await test.step('the student is notified: "Your teacher Assigned this Activity"', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await expectStudentHome(s.page);
          const panel = await studentNotifications(s.page);
          await expect(notification(panel, name, 'Your teacher Assigned this Activity')).toBeVisible({
            timeout: 30_000
          });
          await snap(s.page, 'grade-student-notified');
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step('the teacher sees "Not started" for the student', async () => {
        await openClassBook(t);
        const { dlg, student } = await submissions(t, name);
        await expect(student).toContainText('Not started');
        await dlg.getByRole('button', { name: 'Back' }).first().click();
      });
      await test.step('the student answers and submits; it is no longer to do (Take Now / Resume gone)', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await studentSubmits(s.page, name, 'Mi comida favorita es la paella porque la cocina mi abuela.');
          await s.page.goto(`${BASE}/student/home`);
          await myAssignments(s.page);
          // Right after submitting it shows "Retake"; once the AI has graded it, it can leave the
          // list altogether. Either way it must no longer offer Take Now or Resume.
          await expect(studentButton(s.page, 'Take Now', name)).toHaveCount(0, { timeout: 30_000 });
          await expect(studentButton(s.page, 'Resume', name)).toHaveCount(0);
          await snap(s.page, 'grade-student-submitted');
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step(`the teacher is notified: "${STUDENT_NAME} Submit this Assignment"`, async () => {
        await openClassBook(t);
        await t.getByRole('button', { name: 'Notifications' }).first().click();
        const panel = t.getByRole('dialog', { name: 'Notifications' });
        await expect(notification(panel, name, `${STUDENT_NAME} Submit this Assignment`)).toBeVisible({
          timeout: 30_000
        });
        await snap(t, 'grade-teacher-notified');
        await t.keyboard.press('Escape');
      });
      await test.step('Ver entregas: the submission is there with a submit time', async () => {
        const { dlg, student } = await submissions(t, name);
        await expect(student).not.toContainText('Not started');
        await student.click();
        await expect(dlg.getByRole('main')).toContainText(`${STUDENT_NAME} (${CLASS})`);
        await expect(dlg.getByRole('main')).not.toContainText(/Submitted on:\s*—/);
        await snap(t, 'grade-teacher-sees-submission');
      });
      await test.step('the teacher sets the grade to 3/4 with feedback and returns it', async () => {
        const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name, level: 1 }) });
        await dlg.getByRole('textbox', { name: 'Write feedback for the student…' }).fill(`QA-AUTO feedback ${STAMP}`);
        const grade = dlg.getByRole('textbox', { name: 'Final Grade (out of 4)' });
        await expect(grade).toBeVisible({ timeout: 30_000 });
        await grade.fill('3');
        await dlg.getByRole('button', { name: 'Update Grade' }).click();
        await settle(t, 2500);
        const ret = dlg.getByRole('button', { name: 'Return grade' });
        if (await ret.isEnabled().catch(() => false)) await ret.click();
        await settle(t, 2500);
        await expect(grade).toHaveValue('3');
        await snap(t, 'grade-teacher-graded');
        await dlg.getByRole('button', { name: 'Back' }).first().click();
      });
      await test.step('the student sees the 3/4 grade on the activity', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await myAssignments(s.page);
          await s.page
            .getByRole('button', { name: `Open book page and activities for ${name}` })
            .first()
            .click();
          await expect(s.page).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
          await closeInstruction(s.page);
          await expect(s.page.getByText(/75\s*%|3\s*\/\s*4/).first()).toBeVisible({ timeout: 30_000 });
          await snap(s.page, 'grade-student-sees-grade');
        } finally {
          await closeQuietly(s.context);
        }
      });
    } finally {
      await openClassBook(t).catch(() => {});
      await deleteActivities(t, new RegExp(esc(name))).catch(() => {});
      await closeQuietly(teacher.context);
    }
  });

  test('Teacher sends a reminder, then removes the assignment: the student gets the reminder, then loses it', async ({
    browser
  }) => {
    const name = `QA-AUTO Cross-role remove ${STAMP}`;
    const teacher = await loginAs(browser, 'teacher');
    expect(teacher.result.ok, teacher.result.message).toBe(true);
    const t = teacher.page;
    let before = 0;
    try {
      await test.step(`teacher creates and assigns "${name}"`, async () => {
        await openClassBook(t);
        await createActivity(t, name);
        await assign(t, name);
      });
      await test.step("count the student's notifications about it", async () => {
        const s = await loginAs(browser, 'student');
        try {
          await expectStudentHome(s.page);
          const panel = await studentNotifications(s.page);
          await expect(notification(panel, name, 'Assigned')).toBeVisible({ timeout: 30_000 });
          before = await notification(panel, name, /./).count();
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step('Send notification (incomplete students only) > Yes', async () => {
        await openClassBook(t);
        await activityCard(t, name)
          .getByRole('button', { name: `Send notification for ${name}` })
          .click();
        const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name: 'Send notification' }) });
        await expect(dlg).toContainText('Incomplete students only');
        await dlg.getByRole('button', { name: 'Yes', exact: true }).click();
        await expect(dlg).toBeHidden({ timeout: 15_000 });
      });
      await test.step('the student (not done yet) gets one more notification about it', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await expectStudentHome(s.page);
          const panel = await studentNotifications(s.page);
          await expect(notification(panel, name, /./)).toHaveCount(before + 1, { timeout: 30_000 });
          await snap(s.page, 'remove-student-reminded');
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step('Remove assignment: the activity stays in the book, Unassigned', async () => {
        await openClassBook(t);
        await activityCard(t, name)
          .getByRole('button', { name: `Delete ${name}` })
          .click();
        const removeAssignment = t
          .getByRole('menuitem', { name: 'Remove assignment' })
          .or(t.getByText('Remove assignment', { exact: true }))
          .first();
        await expect(removeAssignment).toBeVisible({ timeout: 30_000 });
        await removeAssignment.click();
        const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name: 'Remove Assignment' }) });
        await expect(dlg).toContainText('Students will no longer see this activity.');
        await dlg.getByRole('button', { name: 'Remove Assignment', exact: true }).click();
        await expect(dlg).toBeHidden({ timeout: 15_000 });
        await expect(activityCard(t, name)).toContainText('Unassigned', { timeout: 30_000 });
      });
      await test.step('the student no longer has it in My Assignments', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await myAssignments(s.page);
          await expect(
            s.page.getByRole('button', { name: new RegExp(`^(Take Now|Resume|Retake) ${esc(name)}$`) })
          ).toHaveCount(0);
          await snap(s.page, 'remove-student-no-longer-sees');
        } finally {
          await closeQuietly(s.context);
        }
      });
    } finally {
      await openClassBook(t).catch(() => {});
      await deleteActivities(t, new RegExp(esc(name))).catch(() => {});
      await closeQuietly(teacher.context);
    }
  });

  test('Assigned to start tomorrow: the student cannot start it; moved to today, the student can', async ({
    browser
  }) => {
    const name = `QA-AUTO Cross-role dates ${STAMP}`;
    const teacher = await loginAs(browser, 'teacher');
    expect(teacher.result.ok, teacher.result.message).toBe(true);
    const t = teacher.page;
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 3600_000);
    const inTwoDays = new Date(now.getTime() + 2 * 24 * 3600_000);
    try {
      await test.step(`teacher assigns "${name}" starting tomorrow`, async () => {
        await openClassBook(t);
        await createActivity(t, name);
        const dlg = await assignDialog(t, name, 'Assign');
        await setAllDates(dlg, tomorrow, inTwoDays);
        await snap(t, 'dates-assign-tomorrow');
        await dlg.getByRole('button', { name: 'Assign Activity', exact: true }).click();
        await expect(dlg).toBeHidden({ timeout: 30_000 });
        await expect(activityCard(t, name)).not.toContainText('Unassigned', { timeout: 30_000 });
      });
      await test.step('the student cannot start it yet', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await myAssignments(s.page);
          await expect(studentButton(s.page, 'Take Now', name)).toHaveCount(0);
          await snap(s.page, 'dates-student-not-yet');
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step('Editar fechas: start today, due in two days', async () => {
        await openClassBook(t);
        const dlg = await assignDialog(t, name, 'Editar fechas');
        await setAllDates(dlg, now, inTwoDays);
        await snap(t, 'dates-edit-to-today');
        await dlg
          .getByRole('button', { name: /^(Assign Activity|Update|Save)/ })
          .last()
          .click();
        await expect(dlg).toBeHidden({ timeout: 30_000 });
      });
      await test.step('the student can now start it', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await myAssignments(s.page);
          // Due in two days: may be listed under Pending, which shows only the first few ("View all").
          const take = studentButton(s.page, 'Take Now', name);
          const all = s.page.getByRole('button', { name: /^View all Pending assignment assignments/ });
          if (!(await take.isVisible()) && (await all.isVisible())) await all.click();
          await expect(take.first()).toBeVisible({ timeout: 30_000 });
          await snap(s.page, 'dates-student-can-start');
        } finally {
          await closeQuietly(s.context);
        }
      });
    } finally {
      await openClassBook(t).catch(() => {});
      await deleteActivities(t, new RegExp(esc(name))).catch(() => {});
      await closeQuietly(teacher.context);
    }
  });

  test('Messages: the student writes to the teacher, the teacher reads it and replies, the student reads the reply', async ({
    browser
  }) => {
    const ask = `QA-AUTO question ${STAMP}`;
    const reply = `QA-AUTO reply ${STAMP}`;
    const s = await loginAs(browser, 'student');
    const t = await loginAs(browser, 'teacher');
    try {
      expect(s.result.ok, `student login: ${s.result.message}`).toBe(true);
      expect(t.result.ok, `teacher login: ${t.result.message}`).toBe(true);
      await test.step(`the student sends a message to ${TEACHER_NAME}`, async () => {
        await studentMessages(s.page);
        await teacherChat(s.page).click();
        await sendMessage(s.page, s.page.getByRole('textbox', { name: 'Message...' }), ask);
        await expect(s.page.getByText(ask).first()).toBeVisible({ timeout: 15_000 });
      });
      await test.step(`the teacher sees it in the chat with ${STUDENT_NAME} and replies`, async () => {
        await teacherMessages(t.page);
        // The chat list item (its name may start with an unread badge) previews the new message.
        const chat = t.page.getByRole('complementary').getByRole('button').filter({ hasText: STUDENT_NAME }).first();
        await expect(chat).toContainText(ask, { timeout: 30_000 });
        await chat.click();
        await expect(t.page.getByText(ask).first()).toBeVisible({ timeout: 30_000 });
        await sendMessage(t.page, t.page.getByRole('textbox', { name: /^Message/ }), reply);
        await expect(t.page.getByText(reply).first()).toBeVisible({ timeout: 15_000 });
        await snap(t.page, 'messages-teacher');
      });
      await test.step('the student sees the reply', async () => {
        await s.page.goto(`${BASE}/student/home`);
        await studentMessages(s.page);
        await teacherChat(s.page).click();
        await expect(s.page.getByText(reply).first()).toBeVisible({ timeout: 30_000 });
        await snap(s.page, 'messages-student');
      });
    } finally {
      await closeQuietly(s.context);
      await closeQuietly(t.context);
    }
  });

  test('Class announcement from the teacher reaches the student', async ({ browser }) => {
    const text = `QA-AUTO announcement ${STAMP}`;
    const t = await loginAs(browser, 'teacher');
    const s = await loginAs(browser, 'student');
    try {
      expect(s.result.ok, `student login: ${s.result.message}`).toBe(true);
      expect(t.result.ok, `teacher login: ${t.result.message}`).toBe(true);
      await test.step(`the teacher posts "${text}" to ${CLASS}`, async () => {
        await teacherMessages(t.page);
        await t.page.getByRole('button', { name: 'Class Announcement' }).click();
        await sendMessage(t.page, t.page.getByRole('textbox', { name: /^Message/ }), text);
        await expect(t.page.getByText(text).first()).toBeVisible({ timeout: 15_000 });
      });
      await test.step('the student reads it in the class announcements', async () => {
        await studentMessages(s.page);
        await s.page
          .getByRole('button', { name: new RegExp(`${esc(CLASS)} \\(Announcement\\)`) })
          .first()
          .click();
        await expect(s.page.getByText(text).first()).toBeVisible({ timeout: 30_000 });
        await snap(s.page, 'announcement-student');
      });
    } finally {
      await closeQuietly(s.context);
      await closeQuietly(t.context);
    }
  });

  test('Block Access: blocking Vocabulary and Cognates stops the student adding them; unblocking allows it again', async ({
    page,
    browser
  }) => {
    const student = credsFor('student')!.username;
    const tools = ['Vocabulary', 'Cognates'] as const;
    const BLOCKED_NOTICE = {
      Vocabulary: /Adding vocabulary has been disabled for your account/,
      Cognates: /Cognates have been disabled for your account/
    };
    const blockDialog = async () => {
      const row = await findUser(page, 'Students', student);
      await row.getByRole('button', { name: 'Student actions' }).click();
      await page.getByRole('menuitem', { name: /Access/ }).click();
      const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Access/ }) });
      await expect(dlg).toContainText(STUDENT_NAME);
      // The dialog fills in the student's saved settings a moment after opening, replacing any
      // ticks made before that: let it load first.
      await settle(page, 3000);
      return dlg;
    };
    const setTools = async (on: boolean) => {
      const dlg = await blockDialog();
      // A click while the dialog is still opening can be lost: click until the box really changed.
      for (const tool of tools) {
        const box = dlg.getByRole('checkbox', { name: tool, exact: true });
        await expect(
          async () => {
            if ((await box.isChecked()) !== on) await box.click({ force: true });
            await expect(box).toBeChecked({ checked: on, timeout: 1_500 });
          },
          `${tool} ${on ? 'ticked' : 'unticked'}`
        ).toPass({ timeout: 15_000 });
      }
      for (const tool of tools)
        await expect(dlg.getByRole('checkbox', { name: tool, exact: true }), `${tool} still set`).toBeChecked({
          checked: on
        });
      await snap(page, `block-dialog-${on ? 'block' : 'unblock'}`);
      // The dialog's main button (its label may change once something is blocked).
      await dlg
        .getByRole('button')
        .filter({ hasNotText: /^(Cancel|Close)?$/ })
        .last()
        .click();
      await expect(dlg).toBeHidden({ timeout: 15_000 });
    };
    const studentTools = async (available: boolean, shot: string) => {
      const s = await loginAs(browser, 'student');
      try {
        await expectStudentHome(s.page);
        await s.page.getByRole('button', { name: 'EBOOK', exact: true }).click();
        await s.page.getByRole('menuitem', { name: BOOK, exact: true }).first().click();
        await expect(s.page).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
        await closeInstruction(s.page);
        await settle(s.page, 3000);
        // Blocked tools stay on screen, but their panel says adding is disabled (viewing still works).
        for (const tool of tools) {
          await s.page.getByRole('button', { name: tool, exact: true }).click();
          const panel = s.page.getByRole('dialog').last();
          await expect(panel).toBeVisible();
          await expect(panel, `${tool} panel opened`).toContainText(tool === 'Vocabulary' ? 'Vocabulary' : 'Cognates');
          await settle(s.page, 1500);
          const notice = panel.getByText(BLOCKED_NOTICE[tool]);
          if (available) await expect(notice, `${tool}: no "disabled" notice`).toHaveCount(0);
          else await expect(notice, `${tool}: "disabled" notice shown`).toBeVisible();
          await snap(s.page, `${shot}-${tool}`);
          await s.page.keyboard.press('Escape');
          await settle(s.page, 800);
        }
        await snap(s.page, shot);
      } finally {
        await closeQuietly(s.context);
      }
    };
    try {
      await test.step('before: the student has Vocabulary and Cognates in the ebook', () =>
        studentTools(true, 'block-student-before'));
      await test.step('SuperAdmin blocks Vocabulary and Cognates', () => setTools(true));
      await test.step('reopening the dialog shows both ticked', async () => {
        const dlg = await blockDialog();
        for (const tool of tools) await expect(dlg.getByRole('checkbox', { name: tool, exact: true })).toBeChecked();
        await dlg.getByRole('button', { name: 'Cancel' }).click();
      });
      await test.step('the student no longer has them', () => studentTools(false, 'block-student-blocked'));
      await test.step('SuperAdmin unblocks them', () => setTools(false));
      await test.step('the student has them again', () => studentTools(true, 'block-student-after'));
    } finally {
      await setTools(false).catch(() => {});
    }
  });

  test("Edit Profile: renaming the student shows the new name to the student and in the teacher's Gradebook", async ({
    page,
    browser
  }) => {
    const student = credsFor('student')!.username;
    const NEW = 'StudentQA';
    const rename = async (to: string) => {
      const row = await findUser(page, 'Students', student);
      await row.getByRole('button', { name: 'Student actions' }).click();
      await page.getByRole('menuitem', { name: 'Edit Profile', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Edit Student', level: 1 })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('User Name', { exact: true }).locator('xpath=following::input[1]')).toHaveValue(
        student
      );
      await page.getByText('Last Name*', { exact: true }).locator('xpath=following::input[1]').fill(to);
      // This student's record has Grade "B" and no Start Date, which the form refuses ("Grade must
      // be between 1 and 12", "Start date required"), so no edit can be saved as it is. Set a valid
      // grade and today's date (the old values can't be put back: the form rejects them).
      const grade = page.getByRole('combobox', { name: 'Search grades…' });
      if (!/^(?:[1-9]|1[0-2])$/.test(await grade.inputValue())) {
        await grade.click();
        const options = await page.getByRole('option').allTextContents();
        if (options.some(o => !/^(?:[1-9]|1[0-2])$/.test(o.trim())))
          logBug(
            'Edit Student: the Grade list offers a value the form rejects',
            `The Grade list offers ${JSON.stringify(options)}; picking "B" (this student's saved grade) ` +
              'fails with "Grade must be between 1 and 12", so the student cannot be saved until the grade is changed.'
          );
        // FAIL-ON-VULN (soft, so the rest of the flow still runs): the list must only offer valid grades.
        expect
          .soft(
            options.filter(o => !/^(?:[1-9]|1[0-2])$/.test(o.trim())),
            'the Grade list offers only 1-12'
          )
          .toEqual([]);
        await page.getByRole('option', { name: '9', exact: true }).click();
        test.info().annotations.push({ type: 'data change', description: 'Student grade set to 9 (was invalid).' });
      }
      const start = page.getByText('Start Date', { exact: false }).locator('xpath=following::*[@role="group"][1]');
      if ((await start.getByRole('spinbutton', { name: 'Year' }).innerText()).trim() === 'YYYY') {
        // Typing into this field doesn't take the month; pick today in its calendar (past days are off).
        await page
          .getByRole('button', { name: /^Choose date/ })
          .last()
          .click();
        const picker = page
          .getByRole('dialog')
          .filter({ has: page.getByRole('grid') })
          .last();
        await picker.getByRole('gridcell', { name: String(new Date().getDate()), exact: true }).click();
        await expect(start.getByRole('spinbutton', { name: 'Year', exact: true })).toHaveText(
          String(new Date().getFullYear())
        );
        test
          .info()
          .annotations.push({ type: 'data change', description: 'Student start date set to today (was empty).' });
      }
      await snap(page, `rename-form-${to}`);
      await page.getByRole('button', { name: 'Save Student' }).click();
      // Saved: the form closes. A validation message keeps it open.
      await expect(page.getByRole('heading', { name: 'Edit Student', level: 1 }), 'the profile saved').toBeHidden({
        timeout: 20_000
      });
    };
    try {
      await test.step(`rename the last name "Student" to "${NEW}"`, () => rename(NEW));
      await test.step('the Data Browser shows the new name', async () => {
        const row = await findUser(page, 'Students', student);
        await expect(row).toContainText(NEW);
      });
      await test.step('the student sees the new name', async () => {
        const s = await loginAs(browser, 'student');
        try {
          await expect(s.page.getByRole('button', { name: 'User menu' })).toContainText(`123 ${NEW}`, {
            timeout: 30_000
          });
          await snap(s.page, 'rename-student');
        } finally {
          await closeQuietly(s.context);
        }
      });
      await test.step("the teacher's Gradebook shows the new name", async () => {
        const t = await loginAs(browser, 'teacher');
        try {
          await skipTours(t.page);
          await t.page
            .locator('article')
            .filter({ hasText: CLASS })
            .first()
            .getByRole('button', { name: 'Gradebook', exact: true })
            .click();
          await expect(t.page.getByRole('button', { name: `Actions for ${NEW}, 123`, exact: true })).toBeVisible({
            timeout: 30_000
          });
          await snap(t.page, 'rename-teacher-gradebook');
        } finally {
          await closeQuietly(t.context);
        }
      });
    } finally {
      await rename('Student');
    }
  });

  test('SuperAdmin "Login as Teacher" opens Clark Amelia\'s classes, as many as the Data Browser counts', async ({
    page
  }) => {
    const row = await findUser(page, 'Teachers', credsFor('teacher2')!.username);
    // The Classes column is a button with the count.
    const count = Number((await row.getByRole('button').first().innerText()).trim());
    expect(count, 'the Data Browser shows a class count').toBeGreaterThan(0);
    await row.getByRole('button', { name: 'Teacher actions' }).click();
    const popup = page.waitForEvent('popup');
    await page.getByRole('menuitem', { name: 'Login as Teacher', exact: true }).click();
    const t = await popup;
    await skipTours(t);
    await expect(t).toHaveURL(/\/teacher\/home/, { timeout: 30_000 });
    await expect(t.getByRole('button', { name: 'User menu' })).toContainText('Clark Amelia', { timeout: 30_000 });
    let cards = 0;
    for (const tab of ['Active Classes', 'Upcoming Classes', 'Archived Classes']) {
      await t.getByRole('tab', { name: tab }).click();
      await settle(t, 2000);
      cards += await t.getByRole('button', { name: 'Edit class title' }).count();
    }
    expect(cards, `the teacher sees ${count} classes, as the Data Browser says`).toBe(count);
    await snap(t, 'login-as-teacher');
    await t.close();
  });

  test("SuperAdmin changes Clark Amelia's password: the old one stops working, the new one works", async ({
    page,
    browser
  }) => {
    const { username, password: original } = credsFor('teacher2')!;
    const temp = `Qa${STAMP.slice(-6)}#t`;
    await test.step('change the password (.env updated)', () =>
      changePassword(page, 'Teachers', username, temp, 'SITE_PASSWORD_TEACHER2'));
    try {
      await test.step('the old password is refused', async () => {
        const t = await loginAs(browser, 'teacher2', original);
        try {
          expect(t.result.ok, 'the old password should no longer work').toBe(false);
        } finally {
          await closeQuietly(t.context);
        }
      });
      await test.step('the new password works', () => expectLoginWorks(browser, 'teacher2', temp));
    } finally {
      await test.step('set the original password back (.env updated)', () =>
        changePassword(page, 'Teachers', username, original, 'SITE_PASSWORD_TEACHER2'));
    }
    await test.step('the original password works again', () => expectLoginWorks(browser, 'teacher2'));
  });
});
