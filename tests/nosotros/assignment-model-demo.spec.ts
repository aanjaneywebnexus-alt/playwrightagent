import { expect, type Browser, type Page } from '@playwright/test';
import { siteLogin } from '../../src/site/login.js';
import { caption, makeShots, panel } from './demo-kit.js';
import {
  BASE,
  STAMP,
  api,
  apiArray,
  apiLogin,
  apiLoginRaw,
  apiUnwrap,
  closeQuietly,
  loginAs,
  logBug,
  nosotrosTest,
  settle,
  type ApiSession
} from './helpers.js';

// HEADED DEMO: how Nosotros links books, teachers, students and District Admins.
// Run so you can watch:  npm run test:assignment-model:nosotros:headed
// (headless:             npm run test:assignment-model:nosotros)
//
//   A. Books      District "Enable Group" -> Teacher "Book Groups" -> what the teacher's class shows
//   B. Students   Teacher creates a class + Add Student -> admin sees class/teacher; the link is locked
//   C. Admins     DA sub-roles: Regular (full), Coach (view-only), Placement exam admin (exams only)
//
// What it changes on the site (approved 2026-11-30):
//   - A3 un-ticks "test-s" for Clark Amelia and presses Save, but CANCELS the "Sync Book Group Changes"
//     warning (confirming would delete assignments district-wide), so nothing is saved.
//   - B1 creates "QA-AUTO Model Class <stamp>" for Test Two and one "qamodel<stamp>" student in it.
//     At the end the class is hidden and the student is deactivated (there is no delete).
//   Everything else only opens forms and leaves with Cancel / Back.
// Screenshots per step: artifacts/nosotros/demos/<name>/ and artifacts/nosotros/<name>-strip.png.

const { test } = nosotrosTest('superadmin', 'assignment-model');
test.describe.configure({ mode: 'default', timeout: 300_000 });
test.use({ trace: 'off', video: 'off', viewport: { width: 1500, height: 900 } });

const BEAT = 2000;
const GROUP = 'test-s'; // the group A3 removes from Clark Amelia and restores
const TEACHER2 = 'clarkamelia';
const TEACHER2_CLASS = 'New Class Google';
const DA_NAME = 'Ashish'; // abcAdmin's first name in the District Admins tab
const CLASS_NAME = `QA-AUTO Model Class ${STAMP}`;
const STUDENT = {
  username: `qamodel${STAMP}`,
  password: `QaModel!${STAMP.slice(-6)}`,
  first: 'QA',
  last: `Model ${STAMP.slice(-6)}`
};

// ---- shared helpers ---------------------------------------------------------------------------------

const pause = (page: Page, ms = BEAT) => page.waitForTimeout(ms);

/** A book group's toggle on the Edit Teacher page ("<name> book group. Selected. Press Enter…"). */
const groupToggle = (page: Page, name: string) => page.locator(`[aria-label^="${name} book group."]`);

/** Names of every book group offered by the Edit Teacher picker. */
async function pickerGroups(page: Page): Promise<string[]> {
  const labels = await page
    .locator('[aria-label$="Press Enter or Space to toggle."]')
    .evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? ''));
  return labels.map(l => l.replace(/ book group\..*$/, ''));
}

/** "19 of 19 selected" -> [19, 19] */
async function selectedCount(page: Page): Promise<[number, number]> {
  const t = await page.getByText(/^\d+ of \d+ selected$/).innerText();
  const [, a, b] = t.match(/(\d+) of (\d+)/)!;
  return [Number(a), Number(b)];
}

/** Data Browser with district ABC picked (SuperAdmin only; a DA's picker is locked to its district). */
async function dataBrowserABC(page: Page) {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  const box = page.getByRole('combobox', { name: 'Select district' });
  // The option is "ABC" or "ABC (Testing)"; type until it is offered, then pick it.
  await expect(async () => {
    await box.click();
    await box.fill('');
    await box.fill('ABC');
    await page
      .getByRole('option', { name: /^ABC( \(Testing\))?$/ })
      .first()
      .click({ timeout: 5_000 });
    await expect(box).toHaveValue(/^ABC( \(Testing\))?$/, { timeout: 3_000 });
  }, 'district ABC picked').toPass({ timeout: 45_000 });
  await settle(page, 1200);
}

/** Open a Data Browser tab and search it (works for SuperAdmin after dataBrowserABC, and for a DA). */
async function searchTab(page: Page, tab: string, placeholder: RegExp, term: string) {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await settle(page, 1200);
  await page.getByPlaceholder(placeholder).fill(term);
  await settle(page, 2500);
}

async function teacherHome(page: Page) {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
    timeout: 30_000
  });
  await settle(page, 1200);
}

const classCard = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Your classes' }).getByRole('article').filter({ hasText: name });

/** Open a class's workspace from the teacher home (its book groups are the level-3 headings). */
async function openClass(page: Page, name: string) {
  await teacherHome(page);
  await classCard(page, name).getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page, 1500);
}

/** The ids/titles the A tests compare the UI against (straight from the API). */
async function bookModel(admin: ApiSession) {
  const t2 = await apiLogin('teacher2');
  const teacher = apiUnwrap((await api('GET', `/users/${t2.userId}`, admin)).body);
  const orgId = String(teacher.org_id);
  const district = apiUnwrap((await api('GET', `/organizations/districts/${orgId}?source=2`, admin)).body);
  const perms = (district.permissions ?? {}) as Record<string, unknown>;
  const groups = apiArray((await api('POST', '/book-groups/list', admin, { includeCovers: 0 })).body).map(g => ({
    id: String(g.group_id),
    title: String(g.title)
  }));
  const title = (id: string) => groups.find(g => g.id === id)?.title ?? id;
  const enabled = ((perms.books_group_permission ?? []) as string[]).map(title);
  const paid = ((perms.licenses_count ?? []) as string[]).map(title);
  return { orgId, teacherId: t2.userId, teacher, groups, enabled, paid, title };
}

/** Clark Amelia's current book-group ids (from the API). */
async function teacherGroups(admin: ApiSession, teacherId: string): Promise<string[]> {
  const u = apiUnwrap((await api('GET', `/users/${teacherId}`, admin)).body);
  return (u.books_group ?? []) as string[];
}

/** The SuperAdmin's Edit Teacher page for a user id. */
async function editTeacher(page: Page, id: string) {
  await page.goto(`${BASE}/data-browser/edit-user/${id}?tab=see_teachers`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Edit Teacher' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^\d+ of \d+ selected$/)).toBeVisible({ timeout: 30_000 });
  await settle(page, 1200);
}

/** Text of the locked (disabled) dropdowns on Edit Student: School, Teacher, Class. */
async function lockedFields(page: Page): Promise<string> {
  const shown = await page
    .locator('[aria-disabled="true"]')
    .evaluateAll(els => els.map(e => (e as HTMLElement).innerText.trim()));
  return shown.join(' | ');
}

/** A separate, logged-in window for another account (caller closes it). */
async function other(browser: Browser, account: Parameters<typeof loginAs>[1]) {
  const s = await loginAs(browser, account);
  expect(s.result.ok, `${account} login: ${s.result.message}`).toBe(true);
  return s;
}

// =====================================================================================================
// A. How books reach a teacher
// =====================================================================================================

test('A1 District: "Enable Group" decides which book groups the district can hand out', async ({ page }) => {
  const shots = makeShots('a1-district-book-groups');
  const admin = await apiLogin('superadmin');
  const m = await bookModel(admin);

  await page.goto(`${BASE}/data-browser/edit-district/${m.orgId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Edit District').first()).toBeVisible({ timeout: 30_000 });
  const counter = page.getByText(/^\d+ of \d+ enabled$/).last();
  await expect(page.getByText('Book Groups', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByText('Book Groups', { exact: true }).scrollIntoViewIfNeeded();
  await settle(page, 1500);

  await caption(page, 'A1', 'SuperAdmin › Edit District (ABC) › Book Groups: one switch per group.');
  await panel(
    page,
    `<b>District ABC</b><br>Book groups that exist: <b>${m.groups.length}</b><br>` +
      `"Enable Group" ON (teachers can be given it): <b>${m.enabled.length}</b><br>` +
      `"Activate paid licenses" ON (uses licenses): <b>${m.paid.length}</b><br>` +
      `<span style="color:#555">Enabled but not paid: ${m.enabled.filter(t => !m.paid.includes(t)).join(', ') || '—'}</span>`,
    '#0b3d91'
  );
  await pause(page, BEAT + 800);
  await shots.shot(page, 'district book groups');

  await expect(counter, 'the page counts the same enabled groups as the API').toHaveText(
    `${m.enabled.length} of ${m.groups.length} enabled`
  );
  // Leave without saving.
  await page.getByRole('button', { name: 'Cancel' }).last().click();
  await shots.strip(page);
});

test('A2 Teacher: the Book Groups picker offers only the groups the district enabled', async ({ page }) => {
  const shots = makeShots('a2-teacher-picker');
  const admin = await apiLogin('superadmin');
  const m = await bookModel(admin);

  await editTeacher(page, m.teacherId);
  const offered = await pickerGroups(page);
  const notEnabled = m.groups.map(g => g.title).filter(t => !m.enabled.includes(t));
  const leaked = offered.filter(t => notEnabled.includes(t));
  const [, total] = await selectedCount(page);

  await caption(page, 'A2', 'SuperAdmin › Edit Teacher (Clark Amelia) › Book Groups picker.');
  await panel(
    page,
    `Picker offers <b>${offered.length}</b> groups; the district enabled <b>${m.enabled.length}</b>.<br>` +
      `Groups the district switched OFF (${notEnabled.length}), e.g. <i>${notEnabled.slice(0, 3).join(', ')}</i>, ` +
      (leaked.length
        ? `<span style="color:#b00020;font-weight:700">are offered anyway: ${leaked.join(', ')} ❌</span>`
        : `<span style="color:#0a7d33;font-weight:700">are not offered ✅</span>`),
    leaked.length ? '#b00020' : '#0a7d33'
  );
  await pause(page, BEAT + 800);
  await shots.shot(page, 'teacher picker');

  expect(leaked, 'no district-disabled group is offered to the teacher').toEqual([]);
  expect([...offered].sort(), 'the picker offers exactly the district-enabled groups').toEqual([...m.enabled].sort());
  expect(total, '"x of N selected" counts the district-enabled groups').toBe(m.enabled.length);
  await page.getByRole('button', { name: 'Cancel' }).last().click();
  await shots.strip(page);
});

test(`A3 Removing "${GROUP}" from a teacher warns it will delete assignments district-wide (cancelled)`, async ({
  page,
  browser
}) => {
  // Saving a book-group REMOVAL opens "Sync Book Group Changes": it syncs the removal to every school and
  // teacher in the district and permanently deletes assignments linked to those books. So this test shows
  // the warning and presses Cancel; it never confirms. Nothing is saved.
  const shots = makeShots('a3-remove-book-group-warning');
  const admin = await apiLogin('superadmin');
  const m = await bookModel(admin);
  const groupId = m.groups.find(g => g.title === GROUP)?.id;
  expect(groupId, `the "${GROUP}" book group exists`).toBeTruthy();
  const original = await teacherGroups(admin, m.teacherId);
  expect(original, `Clark Amelia starts with "${GROUP}"`).toContain(groupId);

  const teacher = await other(browser, 'teacher2');
  const t = teacher.page;
  const groupHeading = () => t.getByRole('heading', { name: GROUP, level: 3, exact: true });
  try {
    // 1. The teacher's class shows the group's books (that's what the teacher's Book Groups give her).
    await openClass(t, TEACHER2_CLASS);
    await groupHeading().scrollIntoViewIfNeeded();
    await caption(t, 'A3 · 1', `Teacher view: "${TEACHER2_CLASS}" shows the "${GROUP}" books.`);
    await pause(t);
    await shots.shot(t, 'teacher sees group');
    await expect(groupHeading()).toBeVisible();

    // 2. SuperAdmin un-ticks the group and presses Save Teacher.
    await editTeacher(page, m.teacherId);
    const [before] = await selectedCount(page);
    const toggle = groupToggle(page, GROUP);
    await toggle.scrollIntoViewIfNeeded();
    await expect(toggle).toHaveAttribute('aria-label', /\. Selected\./);
    await caption(page, 'A3 · 2', `SuperAdmin un-ticks "${GROUP}" for Clark Amelia and presses Save Teacher…`);
    await toggle.click();
    await expect(page.getByText(`${before - 1} of`, { exact: false })).toBeVisible();
    await pause(page);
    await shots.shot(page, 'admin unticks group');
    await page.getByRole('button', { name: 'Save Teacher' }).click();

    // 3. The site warns that this deletes assignments across the district.
    const dlg = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('heading', { name: 'Sync Book Group Changes' }) });
    await expect(dlg).toBeVisible({ timeout: 20_000 });
    await caption(
      page,
      'A3 · 3',
      'Warning: removal syncs to ALL schools & teachers and DELETES linked assignments → Cancel',
      'bad'
    );
    await pause(page, BEAT + 1200);
    await shots.shot(page, 'sync warning');
    await expect(dlg).toContainText('This will remove access and delete related assignments.');
    await expect(dlg).toContainText(/permanently deleted/);
    await expect(dlg).toContainText(`Removed groups: ${GROUP}`);
    await expect(dlg.getByRole('button', { name: 'Update All Schools & Teachers' })).toBeVisible();
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toBeHidden();
    await page.getByRole('button', { name: 'Cancel' }).last().click(); // leave the form unsaved

    // 4. Nothing changed: her groups and her class are as before.
    expect([...(await teacherGroups(admin, m.teacherId))].sort(), 'Cancel saved nothing').toEqual([...original].sort());
    await openClass(t, TEACHER2_CLASS);
    await groupHeading().scrollIntoViewIfNeeded();
    await caption(t, 'A3 · 4', `Cancelled: "${GROUP}" is still in the teacher's class.`, 'good');
    await pause(t);
    await shots.shot(t, 'teacher still sees group');
    await expect(groupHeading()).toBeVisible();
  } finally {
    // Safety net: if anything did get saved, put back her original list (the call Save Teacher makes).
    const now = await teacherGroups(admin, m.teacherId).catch(() => original);
    if ([...now].sort().join() !== [...original].sort().join()) {
      const u = m.teacher;
      const r = await api('PUT', `/users/${m.teacherId}`, admin, {
        first_name: u.first_name,
        last_name: u.last_name,
        email: u.email,
        start_date: u.start_date,
        end_date: u.end_date ?? null,
        demo: u.demo ?? false,
        org_id: u.org_id,
        school_id: u.school_id,
        books_group: original
      });
      console.log(`A3 safety net restored Clark Amelia's book groups: HTTP ${r.status}`);
    }
    await shots.strip(t).catch(() => {});
    await closeQuietly(teacher.context);
  }
});

test('A4 A Regular District Admin gets the same Book Groups picker for its teachers', async ({ browser }) => {
  const shots = makeShots('a4-da-book-picker');
  const da = await other(browser, 'districtadmin');
  const p = da.page;
  try {
    await p.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
    await searchTab(p, 'Teachers', /Search teacher/i, TEACHER2);
    await p.getByRole('button', { name: 'Teacher actions' }).first().click();
    await p.getByRole('menuitem', { name: 'Edit Profile' }).click();
    await expect(p.getByRole('heading', { name: 'Edit Teacher' })).toBeVisible({ timeout: 30_000 });
    await expect(p.getByText(/^\d+ of \d+ selected$/)).toBeVisible({ timeout: 30_000 });
    await p.getByText('Book Groups', { exact: true }).scrollIntoViewIfNeeded();
    const offered = await pickerGroups(p);
    await caption(
      p,
      'A4',
      `District Admin (abcAdmin, Regular) › Edit Teacher: ${offered.length} book groups it can assign.`
    );
    await pause(p, BEAT + 500);
    await shots.shot(p, 'da book picker');
    expect(offered.length, 'the DA sees book groups to assign').toBeGreaterThan(0);
    await expect(p.getByRole('button', { name: 'Deselect All' }), 'the picker is editable').toBeEnabled();
    await expect(p.getByRole('button', { name: 'Save Teacher' })).toBeVisible();
    await p.getByRole('button', { name: 'Cancel' }).last().click(); // leave without saving
  } finally {
    await shots.strip(p).catch(() => {});
    await closeQuietly(da.context);
  }
});

// =====================================================================================================
// B. How a student is assigned to a teacher
// =====================================================================================================

test('B1 Teacher creates a class and adds a student; admin sees the class/teacher link; student logs in', async ({
  page,
  browser
}) => {
  const shots = makeShots('b1-student-to-teacher');
  const admin = await apiLogin('superadmin');
  const teacher = await other(browser, 'teacher');
  const t = teacher.page;
  let classCreated = false;
  let studentId = '';
  let code = '';
  try {
    // 1. Teacher creates a class with one book group.
    await teacherHome(t);
    await t.getByRole('button', { name: 'Create classes' }).click();
    await expect(t.getByRole('heading', { name: 'Create a Class', level: 1 })).toBeVisible({ timeout: 30_000 });
    await t.getByRole('textbox', { name: 'Class Name *' }).fill(CLASS_NAME);
    code = await t.getByRole('textbox', { name: 'Class Code *' }).inputValue();
    const group = t.getByRole('button', { name: /^Select / }).first();
    const groupName = ((await group.getAttribute('aria-label')) ?? '').replace(/^Select /, '');
    await group.click();
    await caption(t, 'B1 · 1', `Teacher (Test Two) creates "${CLASS_NAME}" with the "${groupName}" books.`);
    await pause(t);
    await shots.shot(t, 'teacher creates class');
    await t.getByRole('button', { name: 'Create Class', exact: true }).click();
    await expect(t).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
    classCreated = true;

    // 2. Teacher adds a student from the class Gradebook.
    await teacherHome(t);
    await classCard(t, CLASS_NAME).getByRole('button', { name: 'Gradebook', exact: true }).click();
    await expect(t.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible({ timeout: 30_000 });
    await settle(t, 1200);
    await t.getByRole('button', { name: 'Add Student' }).click();
    const dlg = t.getByRole('dialog').filter({ has: t.getByRole('heading', { name: 'Add Student' }) });
    await dlg.getByRole('textbox', { name: 'Enter unique username' }).fill(STUDENT.username);
    await dlg.getByRole('textbox', { name: 'Enter password' }).fill(STUDENT.password);
    await dlg.getByRole('textbox', { name: 'Enter first name' }).fill(STUDENT.first);
    await dlg.getByRole('textbox', { name: 'Enter last name' }).fill(STUDENT.last);
    await dlg.getByRole('combobox').click();
    await t
      .getByRole('option')
      .filter({ hasNotText: /choose/i })
      .first()
      .click();
    await caption(t, 'B1 · 2', 'Gradebook › Add Student: the teacher creates the student inside this class.');
    await pause(t);
    await shots.shot(t, 'teacher adds student');
    await dlg.getByRole('button', { name: 'Create Student' }).click();
    await expect(dlg).toBeHidden({ timeout: 20_000 });
    await expect(t.getByRole('row').filter({ hasText: STUDENT.last })).toBeVisible({ timeout: 20_000 });

    // 3. SuperAdmin Data Browser: the student's primary class and teacher.
    await dataBrowserABC(page);
    await searchTab(page, 'Students', /Search student/i, STUDENT.username);
    const row = page.getByRole('row').filter({ hasText: STUDENT.last });
    await expect(row).toHaveCount(1, { timeout: 30_000 });
    await caption(page, 'B1 · 3', 'SuperAdmin › Data Browser › Students: class and teacher come from the class.');
    await pause(page);
    await shots.shot(page, 'admin sees student row');
    await expect(row).toContainText(CLASS_NAME);
    await expect(row).toContainText('Test Two');

    // 4. Edit Student: the school/teacher/class are shown, and locked.
    await row.getByRole('button', { name: 'Student actions' }).click();
    await page.getByRole('menuitem', { name: 'Edit Profile' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Student' })).toBeVisible({ timeout: 30_000 });
    await settle(page, 2000);
    studentId = page.url().match(/edit-user\/([0-9a-f-]+)/)?.[1] ?? '';
    const locked = await lockedFields(page);
    await caption(page, 'B1 · 4', 'Edit Student: School / Teacher / Class are filled in but cannot be changed.');
    await pause(page);
    await shots.shot(page, 'edit student locked');
    expect(locked, 'the class field is locked').toContain(`${CLASS_NAME} (${code})`);
    expect(locked, 'the teacher field is locked').toContain('Two Test');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // 5. The student logs in, and the API lists the new class as theirs.
    const sCtx = await browser.newContext();
    const s = await sCtx.newPage();
    try {
      await s.goto(BASE, { waitUntil: 'domcontentloaded' });
      const r = await siteLogin(s, BASE, { username: STUDENT.username, password: STUDENT.password });
      expect(r.ok, `new student login: ${r.message}`).toBe(true);
      await settle(s, 3000);
      const login = await apiLoginRaw(STUDENT.username, STUDENT.password);
      const token = String(((login.body.data ?? {}) as Record<string, unknown>).idToken ?? '');
      const sub = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).sub;
      const classes = apiArray(apiUnwrap((await api('GET', `/users/${sub}/classes?view=list`, token)).body));
      const names = classes.map(c => String(c.displayName ?? c.display_name ?? c.name));
      await caption(s, 'B1 · 5', `The new student logs in. Their classes: ${names.join(', ')}`, 'good');
      await pause(s, BEAT + 500);
      await shots.shot(s, 'student logs in');
      expect(names, "the student's class list").toContain(CLASS_NAME);
    } finally {
      await shots.strip(s).catch(() => {});
      await closeQuietly(sCtx);
    }
  } finally {
    // Clean-up: hide the class; deactivate the throwaway student (there is no delete).
    if (classCreated) {
      await teacherHome(t).catch(() => {});
      const hide = classCard(t, CLASS_NAME).getByRole('button', { name: 'Hide', exact: true });
      if (await hide.count().catch(() => 0)) {
        await hide.click();
        const confirm = t.getByRole('dialog').filter({ hasText: 'Hide Class' });
        await confirm
          .getByRole('button', { name: 'Hide Class' })
          .click()
          .catch(() => {});
      }
    }
    if (!studentId) {
      // The test stopped before reaching Edit Student: find the student by username.
      const tUser = apiUnwrap((await api('GET', `/users/${(await apiLogin('teacher')).userId}`, admin)).body);
      const q = `/users?org_id=${tUser.org_id}&source=2&role=student&page=1&page_size=5&search=${STUDENT.username}`;
      const list = apiArray(apiUnwrap((await api('GET', q, admin)).body));
      studentId = String(list.find(u => u.username === STUDENT.username)?.id ?? '');
    }
    if (studentId) await api('PUT', `/users/${studentId}`, admin, { active: false });
    await closeQuietly(teacher.context);
  }
});

test('B2 Edit Student locks School / Teacher / Class for SuperAdmin and District Admin', async ({ page, browser }) => {
  const shots = makeShots('b2-edit-student-locked');
  const check = async (p: Page, who: string) => {
    await searchTab(p, 'Students', /Search student/i, 'seme2as');
    await p.getByRole('button', { name: 'Student actions' }).first().click();
    await p.getByRole('menuitem', { name: 'Edit Profile' }).click();
    await expect(p.getByRole('heading', { name: 'Edit Student' })).toBeVisible({ timeout: 30_000 });
    await settle(p, 2000);
    const locked = await lockedFields(p);
    await caption(p, 'B2', `${who} › Edit Student (123 Student): placement fields are locked.`);
    await pause(p);
    await shots.shot(p, `${who} edit student`);
    expect(locked, `${who}: school locked`).toContain('ABC SCHOOL wsd fdcv ed');
    expect(locked, `${who}: teacher locked`).toContain('Two Test');
    expect(locked, `${who}: class locked`).toContain('Spanish Art - 3 (5wzctvctyq)');
    await p.getByRole('button', { name: 'Cancel' }).click();
  };
  await dataBrowserABC(page);
  await check(page, 'SuperAdmin');
  const da = await other(browser, 'districtadmin');
  try {
    await da.page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
    await check(da.page, 'District Admin');
  } finally {
    await shots.strip(da.page).catch(() => {});
    await closeQuietly(da.context);
  }
});

// =====================================================================================================
// C. What a District Admin can do
// =====================================================================================================

test('C1 SuperAdmin: the three District Admin sub-roles and what each one allows', async ({ page }) => {
  const shots = makeShots('c1-da-sub-roles');
  const admin = await apiLogin('superadmin');
  const daUser = await apiLogin('districtadmin');
  const before = apiUnwrap((await api('GET', `/users/${daUser.userId}`, admin)).body).user_sub_roles;

  await dataBrowserABC(page);
  await page.getByRole('tab', { name: 'District Admins', exact: true }).click();
  await settle(page, 2000);
  await page
    .getByRole('row')
    .filter({ hasText: DA_NAME })
    .getByRole('button', { name: 'District admin actions' })
    .click();
  await page.getByRole('menuitem', { name: 'Select User Sub Role' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('User Sub Role');

  const expected: Record<string, RegExp[]> = {
    Regular: [/Full district admin/, /All district admin menu items/, /Full add, edit, and delete/],
    Coach: [/View-only district admin/, /Browse and view data only\. Cannot add, edit, or delete\./],
    'Placement exam admin': [/Placement exam specialist/, /Home and Placement Exams only/]
  };
  for (const role of ['Coach', 'Placement exam admin', 'Regular']) {
    await dlg.getByRole('combobox').last().click();
    await page.getByRole('option', { name: role, exact: true }).click();
    await caption(page, 'C1', `Sub-role "${role}" (shown only — Cancel at the end, nothing saved).`);
    await pause(page);
    await shots.shot(page, `sub role ${role}`);
    for (const re of expected[role]) await expect(dlg, `${role} description`).toContainText(re);
  }
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  const after = apiUnwrap((await api('GET', `/users/${daUser.userId}`, admin)).body).user_sub_roles;
  expect(after, 'Cancel saved nothing: the sub-role is unchanged').toEqual(before);
  await shots.strip(page);
});

test('C2 Regular District Admin: its menu, no district-level controls, limited to its schools', async ({
  page,
  browser
}) => {
  const shots = makeShots('c2-regular-da');
  // The SuperAdmin's view of abcAdmin's School Access.
  await dataBrowserABC(page);
  await page.getByRole('tab', { name: 'District Admins', exact: true }).click();
  await settle(page, 2000);
  const accessCell = (
    await page.getByRole('row').filter({ hasText: 'abcAdmin' }).filter({ hasText: DA_NAME }).innerText()
  )
    .split(/\t|\n/)
    .find(c => c.includes(','));
  const access = (accessCell ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  const da = await other(browser, 'districtadmin');
  const p = da.page;
  try {
    await p.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
    await expect(p.getByText('Data Browser').first()).toBeVisible({ timeout: 30_000 });
    await caption(p, 'C2 · 1', 'District Admin (Regular) home: dashboard for its district + DA menu.');
    await pause(p);
    await shots.shot(p, 'da home');

    await p.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
    await expect(p.getByRole('tab', { name: 'Schools', exact: true })).toBeVisible({ timeout: 30_000 });
    await settle(p, 2500);
    const tabs = await p.getByRole('tab').allInnerTexts();
    await caption(p, 'C2 · 2', 'Data Browser: no Districts tab, no Add District / Add School, district picker locked.');
    await pause(p);
    await shots.shot(p, 'da data browser');
    expect(tabs, 'no Districts tab').not.toContain('Districts');
    await expect(p.getByRole('button', { name: 'Add District' })).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Add School' })).toHaveCount(0);
    await expect(p.getByRole('combobox', { name: 'Select district' })).toBeDisabled();

    // Its Schools tab = the School Access the SuperAdmin gave it.
    const schools = (await p.getByRole('row').allInnerTexts()).slice(1).map(r => r.split(/\t|\n/)[0].trim());
    await caption(p, 'C2 · 3', `Schools it can see (${schools.length}) = its School Access (${access.length}).`);
    await pause(p);
    await shots.shot(p, 'da schools');
    expect(access.length, "abcAdmin's School Access list was read from the SuperAdmin view").toBeGreaterThan(0);
    expect([...schools].sort(), 'Schools tab matches School Access').toEqual([...access].sort());

    // Teacher / student actions it has.
    await searchTab(p, 'Teachers', /Search teacher/i, TEACHER2);
    await p.getByRole('button', { name: 'Teacher actions' }).first().click();
    const tMenu = await p.getByRole('menuitem').allInnerTexts();
    await caption(p, 'C2 · 4', `Teacher actions: ${tMenu.join(', ')}`);
    await pause(p);
    await shots.shot(p, 'da teacher menu');
    await p.keyboard.press('Escape');
    expect(tMenu).toEqual(
      expect.arrayContaining(['Edit Profile', 'Change Password', 'Login as Teacher', 'Block Access'])
    );

    await searchTab(p, 'Students', /Search student/i, 'seme2as');
    await p.getByRole('button', { name: 'Student actions' }).first().click();
    const sMenu = await p.getByRole('menuitem').allInnerTexts();
    await caption(p, 'C2 · 5', `Student actions: ${sMenu.join(', ')}`);
    await pause(p);
    await shots.shot(p, 'da student menu');
    await p.keyboard.press('Escape');
    expect(sMenu).toEqual(expect.arrayContaining(['Edit Profile', 'Change Password', 'Block Access']));
  } finally {
    await shots.strip(p).catch(() => {});
    await closeQuietly(da.context);
  }
});

test('C3 Coach District Admin is view-only in the UI: no actions, no status toggles', async ({ browser }) => {
  const shots = makeShots('c3-coach-view-only');
  const coach = await other(browser, 'districtadminall');
  const p = coach.page;
  try {
    await p.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
    for (const [tab, ph, term] of [
      ['Teachers', /Search teacher/i, TEACHER2],
      ['Students', /Search student/i, 'seme2as']
    ] as const) {
      await searchTab(p, tab, ph, term);
      const row = p.getByRole('row').nth(1);
      await expect(row).toBeVisible({ timeout: 30_000 });
      await caption(p, 'C3', `Coach › ${tab}: the row has no actions menu and no Enabled/Disabled toggle.`);
      await pause(p);
      await shots.shot(p, `coach ${tab}`);
      await expect(row.getByRole('button', { name: /actions$/ })).toHaveCount(0);
      await expect(row.getByRole('button', { name: /^(Enabled|Disabled)$/ })).toHaveCount(0);
    }
  } finally {
    await shots.strip(p).catch(() => {});
    await closeQuietly(coach.context);
  }
});

test('C4 Placement exam admin: only Home and the exam reports; Data Browser is closed to it', async ({ browser }) => {
  const shots = makeShots('c4-placement-admin');
  const pa = await other(browser, 'placementadmin');
  const p = pa.page;
  try {
    await p.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
    await expect(p.getByText('Placement Exams').first()).toBeVisible({ timeout: 30_000 });
    await settle(p, 2000);
    const menu = ['Data Browser', 'Book', 'Ebooks', 'Usage', 'Proficiency Exams', 'Progress Monitoring Exams'];
    const shown: string[] = [];
    for (const item of menu) if (await p.getByText(item, { exact: true }).count()) shown.push(item);
    // FAIL-ON-VULN: the sub-role dialog promises "Menu: Home and Placement Exams only", so ANY other
    // item is a bug. Evidence (red caption, screenshot, BUGS.md) is saved first; expect.soft lets the
    // Data Browser check below still run, and the test ends red.
    const extra = shown;
    await caption(
      p,
      'C4 · 1',
      extra.length
        ? `BUG: menu should be Home + Placement Exams only, but also shows: ${extra.join(', ')}`
        : 'Placement exam admin menu: Home + Placement Exams only, as its sub-role says.',
      extra.length ? 'bad' : 'good'
    );
    await pause(p, BEAT + 800);
    await shots.shot(p, extra.length ? 'placement admin menu BUG' : 'placement admin menu');
    if (extra.length)
      logBug(
        'Placement exam admin menu shows more than its sub-role description says',
        `The SuperAdmin sub-role dialog says "Menu: Home and Placement Exams only", but testadminnnn also sees: ${extra.join(', ')}.`
      );
    expect.soft(extra, 'Placement exam admin menu = Home + Placement Exams only (no other items)').toEqual([]);

    await p.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
    await settle(p, 4000);
    await caption(p, 'C4 · 2', `Opening /data-browser directly lands on: ${new URL(p.url()).pathname}`, 'good');
    await pause(p);
    await shots.shot(p, 'placement admin data browser blocked');
    expect(new URL(p.url()).pathname, 'the Data Browser is not available to it').not.toBe('/data-browser');
  } finally {
    await shots.strip(p).catch(() => {});
    await closeQuietly(pa.context);
  }
});
