import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import {
  BASE,
  STAMP,
  api,
  apiLogin,
  apiLoginRaw,
  apiUnwrap,
  closeQuietly,
  credsFor,
  daContext,
  loginAs,
  nosotrosTest,
  setEnvValue,
  settle,
  type Account
} from './helpers.js';

// District Admin cross-role flows (Phase 3). The DA (abcAdmin, which manages "ABC SCHOOL wsd fdcv ed"
// since 2026-11-24) acts in its Data Browser; results are checked from the teacher (Clark Amelia /
// Test Two), student (123 Student) and SuperAdmin sessions. Every change is reverted in `finally`;
// password changes go to .env at once and are set back. An afterAll re-enables every account.
// npm run test:da:cross   (headed: npm run test:da:cross:headed)
const { test, shots } = nosotrosTest('districtadmin', 'da-cross-role');
test.use({ trace: 'off', video: 'off' });
test.describe.configure({ mode: 'default', retries: 1 });

const AMELIA = 'clarkamelia';
const TESTTWO = 'tests2';
const STUDENT = 'seme2as';
const CLASS = 'Spanish Art - 3';
const DEACTIVATED = /inactive|deactivat/i;
type Kind = 'Teachers' | 'Students';
const SEARCH: Record<Kind, string> = { Teachers: 'Search teacher by name...', Students: 'Search student by name or username...' };
const ACTIONS: Record<Kind, string> = { Teachers: 'Teacher actions', Students: 'Student actions' };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function snap(page: Page, name: string) {
  const file = `${shots}/${name}.png`;
  await page.screenshot({ path: file }).catch(() => {});
  await test.info().attach(name, { path: file, contentType: 'image/png' }).catch(() => {});
}

// ---- Data Browser rows (DA: district is locked; SuperAdmin: pick district ABC first) -----------

async function openRow(page: Page, kind: Kind, query: string, asSuperAdmin = false): Promise<Locator> {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  if (asSuperAdmin) {
    const box = page.getByRole('combobox', { name: 'Select district' });
    await expect(async () => {
      if ((await box.inputValue()) === 'ABC') return;
      await box.click();
      await box.fill('');
      await box.fill('ABC');
      await page.getByRole('option', { name: 'ABC', exact: true }).first().click({ timeout: 5_000 });
      await expect(box).toHaveValue('ABC', { timeout: 3_000 });
    }).toPass({ timeout: 45_000 });
  }
  await page.getByRole('tab', { name: kind, exact: true }).click();
  await page.getByRole('tab', { name: new RegExp(`^All ${kind} \\(\\d+\\)$`) }).click();
  await page.getByPlaceholder(SEARCH[kind]).fill(query);
  const rows = page.getByRole('row').filter({ has: page.getByRole('button', { name: /^(Enabled|Disabled)$/ }) });
  await expect(rows, `${kind}: one row for "${query}"`).toHaveCount(1, { timeout: 20_000 });
  return rows.first();
}

const statusOf = (row: Locator) => row.getByRole('button', { name: /^(Enabled|Disabled)$/ });

async function setStatus(page: Page, kind: Kind, query: string, want: 'Enabled' | 'Disabled', asSuperAdmin = false) {
  const row = await openRow(page, kind, query, asSuperAdmin);
  if ((await statusOf(row).innerText()).trim() === want) return;
  await statusOf(row).click();
  const action = want === 'Disabled' ? 'Disable account' : 'Enable account';
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: action }) });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: action, exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  await expect(statusOf(row)).toHaveText(want, { timeout: 15_000 });
}

async function rowAction(page: Page, kind: Kind, query: string, item: string | RegExp, asSuperAdmin = false) {
  const row = await openRow(page, kind, query, asSuperAdmin);
  await row.getByRole('button', { name: ACTIONS[kind] }).click();
  await page.getByRole('menuitem', { name: item }).first().click();
  return row;
}

async function changePassword(page: Page, kind: Kind, query: string, to: string, envKey: string) {
  await rowAction(page, kind, query, 'Change Password');
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Change Password' }) });
  await expect(dlg).toBeVisible();
  const boxes = dlg.getByRole('textbox');
  await boxes.nth(0).fill(to);
  await boxes.nth(1).fill(to);
  await dlg.getByRole('button', { name: 'Change Password', exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  setEnvValue(envKey, to);
}

/** Login check from a fresh window: true when it reaches the role's home. */
async function canLogIn(browser: Browser, account: Account, password?: string) {
  const s = await loginAs(browser, account, password);
  try {
    return s.result.ok;
  } finally {
    await closeQuietly(s.context);
  }
}

async function refusedAsDeactivated(account: Account) {
  const c = credsFor(account)!;
  const r = await apiLoginRaw(c.username, c.password);
  return r.status >= 400 && DEACTIVATED.test(`${String(r.body.code ?? '')} ${String(r.body.message ?? '')}`);
}

// ---- Block Access (Vocabulary + Cognates) --------------------------------------------------------

const TOOLS = ['Vocabulary', 'Cognates'] as const;
const NOTICE = { Vocabulary: /Adding vocabulary has been disabled/i, Cognates: /Cognates have been disabled/i };

async function setBlock(page: Page, query: string, on: boolean, asSuperAdmin = false) {
  await rowAction(page, 'Students', query, 'Block Access', asSuperAdmin);
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Access/ }) });
  await expect(dlg).toBeVisible();
  await settle(page, 3000); // the dialog loads the saved settings after opening
  for (const t of TOOLS) {
    const box = dlg.getByRole('checkbox', { name: t, exact: true });
    await expect(async () => {
      if ((await box.isChecked()) !== on) await box.click({ force: true });
      await expect(box).toBeChecked({ checked: on, timeout: 1_500 });
    }).toPass({ timeout: 15_000 });
  }
  await dlg.getByRole('button').filter({ hasNotText: /^(Cancel|Close)?$/ }).last().click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
}

async function blockTicks(page: Page, query: string, asSuperAdmin = false) {
  await rowAction(page, 'Students', query, 'Block Access', asSuperAdmin);
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Access/ }) });
  await settle(page, 3000);
  const ticks = await Promise.all(TOOLS.map(t => dlg.getByRole('checkbox', { name: t, exact: true }).isChecked()));
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  return ticks;
}

async function studentToolsBlocked(browser: Browser): Promise<Record<string, boolean>> {
  const s = await loginAs(browser, 'student');
  try {
    expect(s.result.ok, s.result.message).toBe(true);
    await s.page.getByRole('button', { name: 'EBOOK', exact: true }).click();
    await s.page.getByRole('menuitem', { name: 'Anécdotas Inicial', exact: true }).first().click();
    await expect(s.page).toHaveURL(/\/student\/ebook/, { timeout: 30_000 });
    const ins = s.page.getByRole('dialog').filter({ hasText: 'Instruction' });
    if (await ins.waitFor({ timeout: 8_000 }).then(() => true, () => false))
      await ins.getByRole('button', { name: 'Close' }).first().click();
    await settle(s.page, 3000);
    const out: Record<string, boolean> = {};
    for (const t of TOOLS) {
      await s.page.getByRole('button', { name: t, exact: true }).click();
      const panel = s.page.getByRole('dialog').last();
      await expect(panel).toBeVisible();
      await settle(s.page, 1500);
      out[t] = (await panel.getByText(NOTICE[t]).count()) > 0;
      await s.page.keyboard.press('Escape');
      await settle(s.page, 800);
    }
    return out;
  } finally {
    await closeQuietly(s.context);
  }
}

// ---- Safety net: whatever happens, every account ends up enabled -------------------------------

let ids: Record<string, string> = {};
test.beforeAll(async () => {
  const c = await daContext();
  ids = { teacher: c.teacher.userId, teacher2: c.teacher2.userId, student: c.student.userId, da: c.da.userId, oos: c.ids.oosTeacherId };
});
test.afterAll(async () => {
  const admin = await apiLogin('superadmin');
  for (const id of [ids.teacher, ids.teacher2, ids.student, ids.da]) if (id) await api('PUT', `/users/${id}`, admin, { active: true });
});

// =================================================================================================
// A. District Admin -> teacher
// =================================================================================================

test('DA disables a teacher: login refused, counts move to Inactive, re-enable restores login', async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  try {
    expect(await canLogIn(browser, 'teacher2'), 'Clark Amelia can log in before').toBe(true);
    await setStatus(page, 'Teachers', AMELIA, 'Disabled');
    await expect(page.getByRole('tab', { name: 'Inactive (1)' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Active (0)' })).toBeVisible();
    expect(await refusedAsDeactivated('teacher2'), 'login refused as deactivated').toBe(true);
    await snap(page, 'da-teacher-disabled');
    await setStatus(page, 'Teachers', AMELIA, 'Enabled');
    await expect(page.getByRole('tab', { name: 'Active (1)' })).toBeVisible();
    expect(await canLogIn(browser, 'teacher2'), 'Clark Amelia logs in again').toBe(true);
  } finally {
    await setStatus(page, 'Teachers', AMELIA, 'Enabled').catch(() => {});
  }
});

test("DA changes a teacher's password: old refused, new works, then set back", async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  const original = credsFor('teacher2')!.password;
  const temp = `QaDa${STAMP.slice(-6)}#t`;
  try {
    await changePassword(page, 'Teachers', AMELIA, temp, 'SITE_PASSWORD_TEACHER2');
    expect(await canLogIn(browser, 'teacher2', original), 'old password refused').toBe(false);
    expect(await canLogIn(browser, 'teacher2', temp), 'new password works').toBe(true);
  } finally {
    await changePassword(page, 'Teachers', AMELIA, original, 'SITE_PASSWORD_TEACHER2');
  }
  expect(await canLogIn(browser, 'teacher2'), 'original password works again').toBe(true);
});

test("DA 'Login as Teacher' opens that teacher's own home", async ({ page }) => {
  const row = await openRow(page, 'Teachers', AMELIA);
  await row.getByRole('button', { name: ACTIONS.Teachers }).click();
  const popup = page.waitForEvent('popup', { timeout: 20_000 });
  await page.getByRole('menuitem', { name: /Login as Teacher/ }).click();
  const t = await popup;
  await expect(t).toHaveURL(/\/teacher\/home/, { timeout: 30_000 });
  await expect(t.getByRole('button', { name: 'User menu' })).toContainText('Clark Amelia', { timeout: 30_000 });
  await snap(t!, 'da-login-as-teacher');
  await t.close();
});

test("DA renames a teacher: the teacher's header and the SuperAdmin see it, then it's reverted", async ({ page, browser }) => {
  test.setTimeout(8 * 60_000);
  const NEW = 'AmeliaDA';
  const rename = async (to: string) => {
    await rowAction(page, 'Teachers', AMELIA, 'Edit Profile');
    await expect(page.getByRole('heading', { name: 'Edit Teacher', level: 1 })).toBeVisible({ timeout: 30_000 });
    await page.getByText('Last Name*', { exact: true }).locator('xpath=following::input[1]').fill(to);
    // Start Date is required and may be empty: pick today from the calendar (past days are off).
    const year = page.getByText('Start Date', { exact: false }).locator('xpath=following::*[@role="group"][1]').getByRole('spinbutton', { name: 'Year' });
    if ((await year.innerText()).trim() === 'YYYY') {
      await page.getByRole('button', { name: /^Choose date/ }).last().click();
      await page.getByRole('dialog').filter({ has: page.getByRole('grid') }).last()
        .getByRole('gridcell', { name: String(new Date().getDate()), exact: true }).click();
      test.info().annotations.push({ type: 'data change', description: 'Clark Amelia start date set to today (was empty).' });
    }
    await page.getByRole('button', { name: 'Save Teacher' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Teacher', level: 1 }), 'the teacher saved').toBeHidden({ timeout: 20_000 });
  };
  try {
    await rename(NEW);
    const row = await openRow(page, 'Teachers', AMELIA);
    await expect(row).toContainText(NEW);
    const t = await loginAs(browser, 'teacher2');
    try {
      await expect(t.page.getByRole('button', { name: 'User menu' })).toContainText(NEW, { timeout: 30_000 });
    } finally {
      await closeQuietly(t.context);
    }
    const sa = await loginAs(browser, 'superadmin');
    try {
      await expect(await openRow(sa.page, 'Teachers', AMELIA, true)).toContainText(NEW);
    } finally {
      await closeQuietly(sa.context);
    }
  } finally {
    await rename('Amelia');
  }
});

test("DA 'View classes' for a teacher lists that teacher's class", async ({ page }) => {
  const row = await openRow(page, 'Teachers', TESTTWO);
  await row.getByRole('button', { name: /View classes for/ }).click();
  await expect(page).toHaveURL(/tab=see_classes/, { timeout: 20_000 });
  await expect(page.getByRole('row').filter({ hasText: CLASS }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('row').filter({ hasText: CLASS }).first()).toContainText('Test Two');
});

test('DA disables the class teacher: the student is unaffected, then the teacher is re-enabled', async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  try {
    await setStatus(page, 'Teachers', TESTTWO, 'Disabled');
    expect(await refusedAsDeactivated('teacher'), 'Test Two is refused').toBe(true);
    const s = await loginAs(browser, 'student');
    try {
      expect(s.result.ok, 'the student still logs in').toBe(true);
      await expect(s.page.getByText(new RegExp(`^${esc(CLASS)} \\(`)).first()).toBeVisible({ timeout: 30_000 });
    } finally {
      await closeQuietly(s.context);
    }
  } finally {
    await setStatus(page, 'Teachers', TESTTWO, 'Enabled');
  }
  expect(await canLogIn(browser, 'teacher'), 'Test Two logs in again').toBe(true);
});

// =================================================================================================
// B. District Admin -> student
// =================================================================================================

test('DA disables a student: login refused, re-enable restores login and class', async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  try {
    expect(await canLogIn(browser, 'student')).toBe(true);
    await setStatus(page, 'Students', STUDENT, 'Disabled');
    await expect(page.getByRole('tab', { name: 'Inactive (1)' })).toBeVisible();
    expect(await refusedAsDeactivated('student'), 'student refused as deactivated').toBe(true);
    await setStatus(page, 'Students', STUDENT, 'Enabled');
  } finally {
    await setStatus(page, 'Students', STUDENT, 'Enabled').catch(() => {});
  }
  const s = await loginAs(browser, 'student');
  try {
    expect(s.result.ok).toBe(true);
    await expect(s.page.getByText(new RegExp(`^${esc(CLASS)} \\(`)).first()).toBeVisible({ timeout: 30_000 });
  } finally {
    await closeQuietly(s.context);
  }
});

test("DA changes a student's password: old refused, new works, then set back", async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  const original = credsFor('student')!.password;
  const temp = `QaDa${STAMP.slice(-6)}#s`;
  try {
    await changePassword(page, 'Students', STUDENT, temp, 'SITE_PASSWORD_STUDENT');
    expect(await canLogIn(browser, 'student', original), 'old password refused').toBe(false);
    expect(await canLogIn(browser, 'student', temp), 'new password works').toBe(true);
  } finally {
    await changePassword(page, 'Students', STUDENT, original, 'SITE_PASSWORD_STUDENT');
  }
  expect(await canLogIn(browser, 'student'), 'original password works again').toBe(true);
});

test("DA 'Login as' a student opens the student's home with their class", async ({ page }) => {
  const row = await openRow(page, 'Students', STUDENT);
  await row.getByRole('button', { name: ACTIONS.Students }).click();
  const popup = page.waitForEvent('popup', { timeout: 20_000 });
  await page.getByRole('menuitem', { name: /^Login as/ }).click();
  const s = await popup;
  await expect(s).toHaveURL(/\/student\/home/, { timeout: 30_000 });
  await expect(s.getByText('123 Student').first()).toBeVisible({ timeout: 30_000 });
  await expect(s.getByText(new RegExp(`^${esc(CLASS)} \\(`)).first()).toBeVisible({ timeout: 30_000 });
  await snap(s!, 'da-login-as-student');
  await s.close();
});

test("DA blocks a student's Vocabulary and Cognates: the student sees them disabled, then unblocked", async ({ page, browser }) => {
  test.setTimeout(8 * 60_000);
  try {
    const before = await studentToolsBlocked(browser);
    expect(before.Vocabulary || before.Cognates, 'nothing blocked before').toBe(false);
    await setBlock(page, STUDENT, true);
    const during = await studentToolsBlocked(browser);
    expect(during.Vocabulary, 'Vocabulary disabled for the student').toBe(true);
    expect(during.Cognates, 'Cognates disabled for the student').toBe(true);
    await setBlock(page, STUDENT, false);
    const after = await studentToolsBlocked(browser);
    expect(after.Vocabulary || after.Cognates, 'both available again').toBe(false);
  } finally {
    await setBlock(page, STUDENT, false).catch(() => {});
  }
});

test("DA renames a student: student header, teacher gradebook and SuperAdmin all show it, then reverted", async ({ page, browser }) => {
  test.setTimeout(8 * 60_000);
  const NEW = 'StudentDA';
  const rename = async (to: string) => {
    await rowAction(page, 'Students', STUDENT, 'Edit Profile');
    await expect(page.getByRole('heading', { name: 'Edit Student', level: 1 })).toBeVisible({ timeout: 30_000 });
    await page.getByText('Last Name*', { exact: true }).locator('xpath=following::input[1]').fill(to);
    await page.getByRole('button', { name: 'Save Student' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Student', level: 1 }), 'the student saved').toBeHidden({ timeout: 20_000 });
  };
  try {
    await rename(NEW);
    const s = await loginAs(browser, 'student');
    try {
      await expect(s.page.getByRole('button', { name: 'User menu' })).toContainText(`123 ${NEW}`, { timeout: 30_000 });
    } finally {
      await closeQuietly(s.context);
    }
    const t = await loginAs(browser, 'teacher');
    try {
      await t.page.addLocatorHandler(t.page.getByRole('button', { name: 'Skip now', exact: true }), b => b.click());
      await t.page.locator('article').filter({ hasText: CLASS }).first().getByRole('button', { name: 'Gradebook', exact: true }).click();
      await expect(t.page.getByRole('button', { name: `Actions for ${NEW}, 123`, exact: true })).toBeVisible({ timeout: 30_000 });
    } finally {
      await closeQuietly(t.context);
    }
    const sa = await loginAs(browser, 'superadmin');
    try {
      await expect(await openRow(sa.page, 'Students', STUDENT, true)).toContainText(NEW);
    } finally {
      await closeQuietly(sa.context);
    }
  } finally {
    await rename('Student');
  }
});

test("DA's Time Spent Report names the student's class and teacher", async ({ page }) => {
  await rowAction(page, 'Students', STUDENT, 'Time spent report');
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Time Spent Report' }) });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('123 Student');
  await expect(dlg).toContainText(STUDENT);
  await expect(dlg).toContainText(CLASS);
  await expect(dlg).toContainText('Test Two');
  await dlg.getByRole('button', { name: 'Close' }).last().click();
});

test("DA 'View class' from a student opens the class with its teacher", async ({ page }) => {
  const row = await openRow(page, 'Students', STUDENT);
  await row.getByRole('button', { name: `View class ${CLASS}` }).click();
  await expect(page).toHaveURL(/tab=see_classes/, { timeout: 20_000 });
  const cls = page.getByRole('row').filter({ hasText: CLASS }).first();
  await expect(cls).toBeVisible({ timeout: 20_000 });
  await expect(cls).toContainText('Test Two');
  await expect(cls).toContainText('5wzctvctyq');
});

// =================================================================================================
// C. District Admin <-> SuperAdmin
// =================================================================================================

test('A DA disable is visible to the SuperAdmin, and the DA re-enable too', async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  const sa = await loginAs(browser, 'superadmin');
  try {
    await setStatus(page, 'Teachers', AMELIA, 'Disabled');
    await expect(statusOf(await openRow(sa.page, 'Teachers', AMELIA, true))).toHaveText('Disabled');
    await setStatus(page, 'Teachers', AMELIA, 'Enabled');
    await expect(statusOf(await openRow(sa.page, 'Teachers', AMELIA, true))).toHaveText('Enabled');
  } finally {
    await setStatus(page, 'Teachers', AMELIA, 'Enabled').catch(() => {});
    await closeQuietly(sa.context);
  }
});

test('A SuperAdmin disable is visible to the DA, then the SuperAdmin re-enables', async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  const sa = await loginAs(browser, 'superadmin');
  try {
    await setStatus(sa.page, 'Teachers', AMELIA, 'Disabled', true);
    await expect(statusOf(await openRow(page, 'Teachers', AMELIA))).toHaveText('Disabled');
    await setStatus(sa.page, 'Teachers', AMELIA, 'Enabled', true);
    await expect(statusOf(await openRow(page, 'Teachers', AMELIA))).toHaveText('Enabled');
  } finally {
    await setStatus(sa.page, 'Teachers', AMELIA, 'Enabled', true).catch(() => {});
    await closeQuietly(sa.context);
  }
});

test('A SuperAdmin block is seen by the DA (same ticks), then cleared', async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  const sa = await loginAs(browser, 'superadmin');
  try {
    await setBlock(sa.page, STUDENT, true, true);
    expect(await blockTicks(page, STUDENT), 'the DA sees Vocabulary and Cognates ticked').toEqual([true, true]);
    await setBlock(sa.page, STUDENT, false, true);
    expect(await blockTicks(page, STUDENT), 'the DA sees them cleared').toEqual([false, false]);
  } finally {
    await setBlock(sa.page, STUDENT, false, true).catch(() => {});
    await closeQuietly(sa.context);
  }
});

// =================================================================================================
// D. Scope and data checks
// =================================================================================================

test("A teacher outside the DA's schools can't be found in its Data Browser", async ({ page }) => {
  const admin = await apiLogin('superadmin');
  const rec = apiUnwrap((await api('GET', `/users/${ids.oos}`, admin)).body);
  const username = String(rec.username ?? '');
  expect(username, 'the out-of-scope teacher has a username').toBeTruthy();
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Teachers', exact: true }).click();
  await page.getByRole('tab', { name: /^All Teachers \(\d+\)$/ }).click();
  await page.getByPlaceholder(SEARCH.Teachers).fill(username);
  await settle(page, 4000);
  await expect(page.getByText(/No teachers match/i).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('row').filter({ has: page.getByRole('button', { name: /^(Enabled|Disabled)$/ }) })).toHaveCount(0);
});

test("The password the DA reveals is the student's working password", async ({ page }) => {
  const row = await openRow(page, 'Students', STUDENT);
  await row.getByRole('button', { name: 'Show password' }).click();
  await settle(page, 1500);
  const cells = (await row.getByRole('cell').allInnerTexts()).map(c => c.trim());
  // Compare without printing the value.
  expect(cells.includes(credsFor('student')!.password), 'the revealed password matches the one that logs in').toBe(true);
});

// Last on purpose: disabling the DA account itself.
test('The SuperAdmin disables the DA: the DA is refused, then re-enabled', async ({ browser }) => {
  test.setTimeout(6 * 60_000);
  const admin = await apiLogin('superadmin');
  const sa = await loginAs(browser, 'superadmin');
  try {
    await sa.page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
    const box = sa.page.getByRole('combobox', { name: 'Select district' });
    await expect(async () => {
      if ((await box.inputValue()) === 'ABC') return;
      await box.click();
      await box.fill('ABC');
      await sa.page.getByRole('option', { name: 'ABC', exact: true }).first().click({ timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    await sa.page.getByRole('tab', { name: 'District Admins', exact: true }).click();
    // Match the Username cell exactly (row text joins cells without spaces, so a \b regex fails).
    const row = sa.page.getByRole('row').filter({ has: sa.page.getByRole('cell', { name: 'abcAdmin', exact: true }) }).first();
    // The District Admins list loads after the tab opens: wait for abcAdmin's row first.
    await expect(row, "abcAdmin's row is listed").toBeVisible({ timeout: 30_000 });
    await row.getByRole('button', { name: 'Enabled', exact: true }).click({ timeout: 20_000 });
    const dlg = sa.page.getByRole('dialog').filter({ has: sa.page.getByRole('heading', { name: 'Disable account' }) });
    await dlg.getByRole('button', { name: 'Disable account', exact: true }).click();
    await expect(dlg).toBeHidden({ timeout: 15_000 });
    expect(await refusedAsDeactivated('districtadmin'), 'the DA is refused as deactivated').toBe(true);
  } finally {
    await api('PUT', `/users/${ids.da}`, admin, { active: true });
    await closeQuietly(sa.context);
  }
  expect((await apiLogin('districtadmin')).token.length, 'the DA logs in again').toBeGreaterThan(0);
});
