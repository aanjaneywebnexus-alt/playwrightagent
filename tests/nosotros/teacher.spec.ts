import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { resolveCredentials, siteLogin } from '../../src/site/login.js';

// Nosotros teacher workflow, logged in as the default site account in .env (SITE_USERNAME, the
// teacher "Test Two" at ABC SCHOOL wsd fdcv ed).
//
// What it changes on the site (approved): each run creates ONE class named
// "QA-AUTO Class <date-time>" in the teacher account, renames it, and hides it (moves it to
// Archived; the site has no delete). Any "QA-AUTO Class" still active at the end is hidden too.
// Other classes are only opened and read. It sends no messages, announcements or notifications,
// and doesn't open User info (it shows the password) or Reset Password.
//
// Run:   npm run test:teacher            (headless)
//        npm run test:teacher:headed     (watch it: a maximised window the page fits, at human pace)
// A screenshot of every test is saved to artifacts/nosotros/<date>/teacher/ and shown in the report.

const BASE = 'https://dev.nosotrosonline.com';
const TEACHER = process.env.NOSOTROS_TEST_TEACHER || 'Test Two';
const SCHOOL = process.env.NOSOTROS_TEST_SCHOOL || 'ABC SCHOOL wsd fdcv ed';
const CLASS = process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3';

const account = resolveCredentials(BASE, {});
const SHOTS = path.resolve('artifacts/nosotros', new Date().toISOString().slice(0, 10), 'teacher');
const STAMP = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const QA_CLASS = `QA-AUTO Class ${STAMP}`;
const QA_CLASS_RENAMED = `${QA_CLASS} renamed`;

// The site keeps its login in the tab's sessionStorage, so: log in once, then copy that tab's
// sessionStorage into each test's page before the site's scripts run.
let session: Record<string, string> = {};
async function withSession(page: Page) {
  await page.addInitScript(
    ([origin, saved]) => {
      if (location.origin === origin && !sessionStorage.getItem('OweAuth.accessToken'))
        for (const [k, v] of Object.entries(saved)) sessionStorage.setItem(k, v);
    },
    [BASE, session] as const
  );
}
const test = base.extend({
  page: async ({ page }, use) => {
    await withSession(page);
    await use(page);
  }
});

test.use({ screenshot: 'on' });
test.describe.configure({ timeout: 120_000 });

test.beforeAll(async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once, in desktop-chromium.');
  test.skip(!account, 'Needs the teacher account in .env (SITE_URL, SITE_USERNAME, SITE_PASSWORD).');
  const context = await browser.newContext();
  const page = await context.newPage();
  const r = await siteLogin(page, BASE, account!);
  if (!r.ok) throw new Error(`Teacher login failed: ${r.message}`);
  session = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
  if (!session['OweAuth.accessToken']) throw new Error('Logged in, but the site stored no OweAuth.accessToken.');
  await context.close();
});

test.afterEach(async ({ page }, testInfo) => {
  mkdirSync(SHOTS, { recursive: true });
  const failed = testInfo.status !== testInfo.expectedStatus;
  const name = testInfo.title
    .replace(/[^\w-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  await page.screenshot({ path: path.join(SHOTS, `${failed ? 'FAILED-' : ''}${name}.png`) }).catch(() => {});
});

// ---- Helpers -------------------------------------------------------------------------------------

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
}

async function home(page: Page) {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
    timeout: 20_000
  });
  await settle(page);
}

/** A class card on the teacher home page (on the tab currently shown). */
const card = (page: Page, name: string): Locator =>
  page.getByRole('region', { name: 'Your classes' }).getByRole('article').filter({ hasText: name });

async function showTab(page: Page, tab: 'Active Classes' | 'Upcoming Classes' | 'Archived Classes') {
  await page.getByRole('tab', { name: tab }).click();
  await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
  await settle(page);
}

/** Opens the class workspace of `name` from the home page. */
async function openClass(page: Page, name: string) {
  await home(page);
  await card(page, name).getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/class-view-home/);
  await expect(page.getByText(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\w+\\)$`))).toBeVisible({
    timeout: 20_000
  });
  await settle(page);
}

// A book in the class ("Open Visit Tools" is a tools launcher, not a book).
const BOOK = /^Open (?!Visit Tools)/;

const topNav = (page: Page) => page.getByRole('navigation', { name: 'Teacher main navigation' });

/** Whether something (e.g. a confirmation dialog) shows up within a few seconds. */
const appears = (locator: Locator, timeout = 5_000) =>
  locator.waitFor({ state: 'visible', timeout }).then(
    () => true,
    () => false
  );

// ---- Home -----------------------------------------------------------------------------------------

test.describe('Teacher home', () => {
  test('Login lands on the teacher home with the teacher and school shown', async ({ page }) => {
    await home(page);
    await expect(page).toHaveURL(/\/teacher\/home$/);
    const user = page.getByRole('button', { name: 'User menu' });
    await expect(user).toContainText(TEACHER);
    await expect(user).toContainText(SCHOOL);
    await expect(page.getByRole('button', { name: 'Create classes' })).toBeVisible();
  });

  test(`Active Classes lists "${CLASS}" with its code and actions`, async ({ page }) => {
    await home(page);
    await expect(page.getByRole('tab', { name: 'Active Classes' })).toHaveAttribute('aria-selected', 'true');
    const c = card(page, CLASS);
    await expect(c).toBeVisible();
    await expect(c).toContainText(new RegExp(`${CLASS} \\(\\w+\\)`));
    for (const b of ['Home', 'Gradebook', 'Hide', 'Edit class title', 'Change avatar', 'Change theme'])
      await expect(c.getByRole('button', { name: b, exact: true })).toBeVisible();
  });

  test('Class tabs switch: Upcoming and Archived show their own lists', async ({ page }) => {
    await home(page);
    await showTab(page, 'Upcoming Classes');
    await expect(card(page, CLASS)).toBeHidden();
    await showTab(page, 'Archived Classes');
    await expect(card(page, CLASS)).toBeHidden();
    // Every archived card says so and offers Show instead of Hide.
    const archived = page.getByRole('region', { name: 'Your classes' }).getByRole('article');
    for (const a of await archived.all()) {
      await expect(a).toContainText('(Archived)');
      await expect(a.getByRole('button', { name: 'Show', exact: true })).toBeVisible();
    }
    await showTab(page, 'Active Classes');
    await expect(card(page, CLASS)).toBeVisible();
  });

  test('User menu lists the teacher tools', async ({ page }) => {
    await home(page);
    await page.getByRole('button', { name: 'User menu' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('heading', { name: TEACHER })).toBeVisible();
    for (const item of ['Change Avatar', 'Reset Password', 'User info', 'Manage classes', 'Report an issue', 'Logout'])
      await expect(menu.getByRole('menuitem', { name: item })).toBeVisible();
    await page.keyboard.press('Escape');
  });
});

// ---- Inside a class -------------------------------------------------------------------------------

test.describe(`Class "${CLASS}"`, () => {
  test('Class home shows the class, the top menu and its books', async ({ page }) => {
    await openClass(page, CLASS);
    for (const b of [
      'CLASSES',
      'EBOOK',
      '1NFÓRMATE',
      '1WAYRESOURCES',
      '1WAYLESSONS',
      '1WAYSTORY',
      '1WAYTEACHER',
      'AP',
      'EXAMS'
    ])
      await expect(topNav(page).getByRole('button', { name: b, exact: true })).toBeVisible();
    for (const b of ['Gradebook', 'Class Data', 'Edit class', 'Close class'])
      await expect(page.getByRole('button', { name: b, exact: true })).toBeVisible();
    // At least one book group with books to open.
    await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible();
    expect(await page.getByRole('button', { name: BOOK }).count(), 'books to open').toBeGreaterThan(0);
  });

  test('Top menus open with their items', async ({ page }) => {
    await openClass(page, CLASS);
    const menus: [string, string[]][] = [
      ['EBOOK', []],
      ['1NFÓRMATE', ['1nfórmate lessons', '1nfórmate blog']],
      ['1WAYSTORY', ['Story', 'Gradebook']],
      ['1WAYTEACHER', ['Graphic Organizers', '1WayTeacher']],
      [
        'EXAMS',
        [
          'Heritage Exams (Entry, Midterm, Final)',
          'Non-Heritage Exams (Entry, Midterm, Final)',
          'Standard Based Exam',
          'Unit Exam and Quizzes (book)'
        ]
      ]
    ];
    for (const [menu, items] of menus) {
      await topNav(page).getByRole('button', { name: menu, exact: true }).click();
      await expect(page.getByRole('menuitem').first(), `${menu} opens a menu`).toBeVisible();
      for (const item of items) await expect(page.getByRole('menuitem', { name: item, exact: true })).toBeVisible();
      if (menu === 'EBOOK') expect(await page.getByRole('menuitem').count(), 'EBOOK lists books').toBeGreaterThan(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menuitem').first()).toBeHidden();
    }
  });

  test('An ebook opens and pages forward and back', async ({ page }) => {
    await openClass(page, CLASS);
    await page.getByRole('button', { name: BOOK }).first().click();
    await expect(page).toHaveURL(/\/teacher\/ebook/, { timeout: 20_000 });
    const prev = page.getByRole('button', { name: 'Previous book page' });
    const next = page.getByRole('button', { name: 'Next book page' });
    await expect(next).toBeEnabled({ timeout: 20_000 });
    await expect(prev).toBeDisabled();
    await next.click();
    await expect(prev, 'after Next, Previous is possible').toBeEnabled();
    await prev.click();
    await expect(prev, 'back on the first page').toBeDisabled();
    await expect(page.getByRole('tab', { name: /^Activity/ })).toBeVisible();
  });

  test('Gradebook: week navigation moves a week and back', async ({ page }) => {
    await openClass(page, CLASS);
    await page.getByRole('button', { name: 'Gradebook', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible({ timeout: 20_000 });
    const week = page.getByText(/^Week \d+ \w+ - \d+ \w+$/);
    await expect(week).toBeVisible();
    const thisWeek = (await week.innerText()).trim();
    await page.getByRole('button', { name: 'Next calendar week' }).click();
    await expect(week).not.toHaveText(thisWeek);
    await page.getByRole('button', { name: 'Previous calendar week' }).click();
    await expect(week).toHaveText(thisWeek);
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Search students' })).toBeVisible();
  });

  test('Class Data opens for a semester', async ({ page }) => {
    await openClass(page, CLASS);
    await page.getByRole('button', { name: 'Class Data', exact: true }).click();
    await expect(page).toHaveURL(/\/teacher\/classdata/);
    // Class Data loads its analytics before the page shows; give it time.
    await expect(page.getByRole('heading', { name: 'Class Data', level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('combobox', { name: 'Select semester' })).toHaveText(/Semester \d/);
  });

  test('Notifications list student submissions', async ({ page }) => {
    await openClass(page, CLASS);
    await page.getByRole('button', { name: 'Notifications' }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Notifications', level: 2 })).toBeVisible();
    await expect(panel.getByText(/Submit this Assignment|No notifications/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Close notifications' }).click();
    await expect(panel).toBeHidden();
  });

  test('Messages opens the class conversations', async ({ page }) => {
    await openClass(page, CLASS);
    await page.getByRole('button', { name: 'Messages', exact: true }).click();
    await expect(page).toHaveURL(/\/teacher\/messages/);
    await expect(page.getByText('OneWayMessaging')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch class' })).toContainText(CLASS);
    await expect(page.getByRole('button', { name: 'Class Announcement' })).toBeVisible();
    await expect(page.getByText('Choose a conversation')).toBeVisible();
  });
});

// ---- A class with students (changes data) ------------------------------------------------------------
// Its own test class, a new student added by the test (and only that student is changed), then the
// class is hidden at the end.

test.describe.serial('Test class with students (QA-AUTO Class <date-time> students)', () => {
  const CLASS_NAME = `${QA_CLASS} students`;
  const STUDENT = {
    username: `qaauto${STAMP}`,
    password: `QaAuto!${STAMP.slice(-6)}`,
    first: 'QA',
    last: `Student ${STAMP.slice(-6)}`
  };
  let firstGroup = '';

  test('Create the class', async ({ page }) => {
    await home(page);
    await page.getByRole('button', { name: 'Create classes' }).click();
    await page.getByRole('textbox', { name: 'Class Name *' }).fill(CLASS_NAME);
    const group = page.getByRole('button', { name: /^Select / }).first();
    firstGroup = ((await group.getAttribute('aria-label')) ?? '').replace(/^Select /, '');
    await group.click();
    await page.getByRole('button', { name: 'Create Class', exact: true }).click();
    await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: firstGroup, level: 3 })).toBeVisible();
  });

  test('Edit class: add a second book group, and its books appear in the class', async ({ page }) => {
    await openClass(page, CLASS_NAME);
    await page.getByRole('button', { name: 'Edit class', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Edit Class', level: 1 })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Class Name *' })).toHaveValue(CLASS_NAME);
    await expect(page.getByRole('button', { name: `Unselect ${firstGroup}` })).toBeVisible();
    const second = page.getByRole('button', { name: /^Select / }).first();
    const secondGroup = ((await second.getAttribute('aria-label')) ?? '').replace(/^Select /, '');
    await second.click();
    await expect(page.getByRole('button', { name: `Unselect ${secondGroup}` })).toBeVisible();
    await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await openClass(page, CLASS_NAME);
    await expect(page.getByRole('heading', { name: firstGroup, level: 3 })).toBeVisible();
    await expect(page.getByRole('heading', { name: secondGroup, level: 3 }), 'the added book group').toBeVisible();
  });

  async function openGradebook(page: Page) {
    // From the class's own card. (Once, the Gradebook button inside a class opened another
    // class's gradebook, so the header is checked too.)
    await home(page);
    await card(page, CLASS_NAME).getByRole('button', { name: 'Gradebook', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText(new RegExp(`^${CLASS_NAME} \\(\\w+\\)$`)).first(),
      'the gradebook of this class'
    ).toBeVisible();
    await settle(page);
  }

  test('Add Student refuses an empty form', async ({ page }) => {
    await openGradebook(page);
    await expect(page.getByText('No. of students - 0')).toBeVisible();
    await page.getByRole('button', { name: 'Add Student' }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Add Student' }) });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Create Student' }).click();
    // Still open, with the class still empty: nothing was created.
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('No. of students - 0')).toBeVisible();
  });

  test('Add a student: they are listed in the gradebook', async ({ page }) => {
    await openGradebook(page);
    await page.getByRole('button', { name: 'Add Student' }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Add Student' }) });
    await dialog.getByRole('textbox', { name: 'Enter unique username' }).fill(STUDENT.username);
    await dialog.getByRole('textbox', { name: 'Enter password' }).fill(STUDENT.password);
    await dialog.getByRole('textbox', { name: 'Enter first name' }).fill(STUDENT.first);
    await dialog.getByRole('textbox', { name: 'Enter last name' }).fill(STUDENT.last);
    // Grade: a real grade, not the "Choose grade" placeholder that heads the list.
    const grade = dialog.getByRole('combobox');
    await grade.click();
    await page
      .getByRole('option')
      .filter({ hasNotText: /choose/i })
      .first()
      .click();
    await expect(grade).not.toHaveText(/Choose grade/);
    await dialog.getByRole('button', { name: 'Create Student' }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(page.getByText('No. of students - 1')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('row').filter({ hasText: STUDENT.last })).toBeVisible();
  });

  test('The new student can log in with the details the teacher set', async ({ browser }) => {
    // A separate browser, as the student would be.
    const context = await browser.newContext();
    const student = await context.newPage();
    try {
      const r = await siteLogin(student, BASE, {
        username: STUDENT.username,
        password: STUDENT.password,
        loginPath: '/login'
      });
      expect(r.ok, r.message).toBe(true);
      await expect(student).not.toHaveURL(/\/login/);
      await expect(
        student.getByText(CLASS_NAME, { exact: false }).first(),
        'the new student can access the class they were added to'
      ).toBeVisible({ timeout: 20_000 });
      await student.screenshot({ path: path.join(SHOTS, 'new-student-after-login.png') }).catch(() => {});
    } finally {
      await context.close();
    }
  });

  test('Student activity lists the new student', async ({ page }) => {
    await openClass(page, CLASS_NAME);
    await page.getByRole('button', { name: 'Student activity' }).click();
    const panel = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Student Activity' }) });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('row').filter({ hasText: STUDENT.last })).toBeVisible();
    await panel.getByRole('button', { name: 'Close' }).first().click();
  });

  test.afterAll(async ({ browser }) => {
    if (!account) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    await withSession(page);
    try {
      await home(page);
      if (await appears(card(page, CLASS_NAME), 3_000)) {
        await card(page, CLASS_NAME).getByRole('button', { name: 'Hide', exact: true }).click();
        const confirm = page.getByRole('dialog').filter({ hasText: 'Hide Class' });
        await expect(confirm).toContainText(CLASS_NAME);
        await confirm.getByRole('button', { name: 'Hide Class' }).click();
        await expect(confirm).toBeHidden();
      }
    } catch {
      // The other test class's clean-up also hides any QA-AUTO Class left active.
    } finally {
      await context.close();
    }
  });
});

// ---- Create, rename and hide a class (changes data) ------------------------------------------------

test.describe.serial('Test class (QA-AUTO Class <date-time>)', () => {
  let activeBefore = NaN;

  test('Create a class refuses an empty name', async ({ page }) => {
    await home(page);
    activeBefore = await page.getByRole('region', { name: 'Your classes' }).getByRole('article').count();
    await page.getByRole('button', { name: 'Create classes' }).click();
    await expect(page.getByRole('heading', { name: 'Create a Class', level: 1 })).toBeVisible();
    // The code is filled in for you.
    await expect(page.getByRole('textbox', { name: 'Class Code *' })).toHaveValue(/\w+/);
    await page.getByRole('button', { name: 'Create Class', exact: true }).click();
    await expect(page.getByText('Class name is required.')).toBeVisible();
    await expect(page).toHaveURL(/\/teacher\/create-class/);
  });

  test('Create a class with a book group: it opens and is listed under Active Classes', async ({ page }) => {
    await home(page);
    await page.getByRole('button', { name: 'Create classes' }).click();
    await expect(page.getByRole('heading', { name: 'Create a Class', level: 1 })).toBeVisible();
    await page.getByRole('textbox', { name: 'Class Name *' }).fill(QA_CLASS);
    const code = await page.getByRole('textbox', { name: 'Class Code *' }).inputValue();
    const group = page.getByRole('button', { name: /^Select / }).first();
    const groupName = ((await group.getAttribute('aria-label')) ?? '').replace(/^Select /, '');
    await group.click();
    await expect(page.getByRole('button', { name: `Unselect ${groupName}` })).toBeVisible();
    await page.getByRole('button', { name: 'Create Class', exact: true }).click();

    // Saving opens the new class, with its code and the chosen book group.
    await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 20_000 });
    await expect(page.getByText(`${QA_CLASS} (${code})`)).toBeVisible();
    await expect(page.getByRole('heading', { name: groupName, level: 3 })).toBeVisible();

    await home(page);
    await expect(card(page, QA_CLASS)).toBeVisible();
    await expect(card(page, QA_CLASS)).toContainText(code);
    expect(
      await page.getByRole('region', { name: 'Your classes' }).getByRole('article').count(),
      'one more active class'
    ).toBe(activeBefore + 1);
  });

  test('Rename the class: the new title is shown and kept after reloading', async ({ page }) => {
    await home(page);
    await card(page, QA_CLASS).getByRole('button', { name: 'Edit class title' }).click();
    const title = page.getByRole('textbox', { name: 'Edit class title' });
    await expect(title).toHaveValue(QA_CLASS);
    await title.fill(QA_CLASS_RENAMED);
    await title.press('Enter');
    await expect(card(page, QA_CLASS_RENAMED)).toBeVisible();
    await page.reload();
    await settle(page);
    await expect(card(page, QA_CLASS_RENAMED), 'the new title was saved').toBeVisible({ timeout: 20_000 });
  });

  test('Hide the class: it moves from Active to Archived', async ({ page }) => {
    await home(page);
    await card(page, QA_CLASS_RENAMED).getByRole('button', { name: 'Hide', exact: true }).click();
    const confirm = page.getByRole('dialog').filter({ hasText: 'Hide Class' });
    await expect(confirm).toContainText('Are you sure you want to hide this class?');
    await expect(confirm).toContainText(QA_CLASS_RENAMED);
    await confirm.getByRole('button', { name: 'Hide Class' }).click();
    await expect(confirm).toBeHidden();
    await expect(card(page, QA_CLASS_RENAMED)).toBeHidden();
    await showTab(page, 'Archived Classes');
    await expect(card(page, QA_CLASS_RENAMED)).toBeVisible();
    await expect(card(page, QA_CLASS_RENAMED)).toContainText('(Archived)');
  });

  // Leave no test class active: hide this run's class (and any QA-AUTO Class left by an earlier run).
  test.afterAll(async ({ browser }) => {
    if (!account) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    await withSession(page);
    try {
      await home(page);
      for (let i = 0; i < 10; i++) {
        const left = card(page, 'QA-AUTO Class').first();
        if (!(await appears(left, 3_000))) break;
        const name = (await left.innerText()).split('\n')[0];
        await left.getByRole('button', { name: 'Hide', exact: true }).click();
        const confirm = page.getByRole('dialog').filter({ hasText: 'Hide Class' });
        await expect(confirm).toContainText('QA-AUTO Class');
        await confirm.getByRole('button', { name: 'Hide Class' }).click();
        await expect(confirm).toBeHidden();
        await expect(card(page, name)).toBeHidden();
      }
    } catch {
      // The site is down or the page changed; the next run tries again.
    } finally {
      await context.close();
    }
  });
});

// ---- Last: logging out ends the session --------------------------------------------------------------

test('Logout returns to the login page', async ({ page }) => {
  await home(page);
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('menuitem', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
  await expect(page.locator('input[type=password]')).toBeVisible();
  // The teacher pages now need a login again.
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
});
