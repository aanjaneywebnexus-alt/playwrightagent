import { expect, type Page } from '@playwright/test';
import { BASE, closeQuietly, loginAs, nosotrosTest, settle } from './helpers.js';

// End-to-end cross-role class flow:
// Teacher creates and renames a QA class -> SuperAdmin sees both updates -> Teacher archives it.
// The class is the only site data changed and is left archived. No password or existing user data
// is touched.

const { test } = nosotrosTest('teacher', 'cross-role-class-flow');
test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.use({ trace: 'off', video: 'off' });

const DISTRICT = process.env.NOSOTROS_TEST_DISTRICT || 'ABC';
const TEACHER_NAME = process.env.NOSOTROS_TEST_TEACHER || 'Test Two';
const CLASS_NAME = `QA-AUTO E2E Class ${Date.now()}`;
const RENAMED_CLASS = `${CLASS_NAME} renamed`;

async function teacherHome(page: Page) {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
    timeout: 30_000
  });
  await settle(page);
}

async function findAdminClass(page: Page, name: string) {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({
    timeout: 30_000
  });

  const district = page.getByRole('combobox', { name: 'Select district' });
  await expect(async () => {
    if ((await district.inputValue()) === DISTRICT) return;
    await district.click();
    await district.fill(DISTRICT);
    await page.getByRole('option', { name: DISTRICT, exact: true }).first().click({ timeout: 5_000 });
    await expect(district).toHaveValue(DISTRICT, { timeout: 5_000 });
  }).toPass({ timeout: 45_000 });

  await page.getByRole('tab', { name: 'Classes', exact: true }).click();
  await page.getByRole('tab', { name: /^All Classes \(\d+\)$/ }).click();
  const search = page.getByRole('textbox', { name: 'Search class by name, school, code, or teacher...' });
  await search.fill(name);
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row, `SuperAdmin can find class "${name}"`).toHaveCount(1, { timeout: 30_000 });
  return row.first();
}

async function archiveIfActive(page: Page, name: string) {
  await teacherHome(page);
  const card = page.getByRole('region', { name: 'Your classes' }).getByRole('article').filter({ hasText: name });
  if (!(await card.count())) return;
  const hide = card.getByRole('button', { name: 'Hide', exact: true });
  if (!(await hide.count())) return;
  await hide.click();
  const confirm = page.getByRole('dialog').filter({ hasText: 'Hide Class' });
  await expect(confirm).toContainText(name);
  await confirm.getByRole('button', { name: 'Hide Class' }).click();
  await expect(confirm).toBeHidden({ timeout: 20_000 });
  await expect(card).toBeHidden();
  await settle(page);
}

test('Teacher-created class is visible and updated in SuperAdmin, then archived by the teacher', async ({
  page,
  browser
}) => {
  const admin = await loginAs(browser, 'superadmin');
  expect(admin.result.ok, `SuperAdmin login: ${admin.result.message}`).toBe(true);

  let created = false;
  let classCode = '';
  try {
    await test.step('Teacher creates a uniquely named class with one book group', async () => {
      await teacherHome(page);
      await page.getByRole('button', { name: 'Create classes' }).click();
      await expect(page.getByRole('heading', { name: 'Create a Class', level: 1 })).toBeVisible();
      await page.getByRole('textbox', { name: 'Class Name *' }).fill(CLASS_NAME);

      const codeField = page.getByRole('textbox', { name: 'Class Code *' });
      classCode = await codeField.inputValue();
      expect(classCode.trim(), 'the new class has a code').not.toBe('');

      const group = page.getByRole('button', { name: /^Select / }).first();
      const groupName = ((await group.getAttribute('aria-label')) ?? '').replace(/^Select /, '');
      expect(groupName, 'a book group is available').not.toBe('');
      await group.click();
      await expect(page.getByRole('button', { name: `Unselect ${groupName}` })).toBeVisible();

      await page.getByRole('button', { name: 'Create Class', exact: true }).click();
      await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
      created = true;
      await expect(page.getByText(`${CLASS_NAME} (${classCode})`)).toBeVisible();
      await expect(page.getByRole('heading', { name: groupName, level: 3 })).toBeVisible();
      created = true;
    });

    await test.step('SuperAdmin Data Browser shows the teacher, school, class name, and generated code', async () => {
      const row = await findAdminClass(admin.page, CLASS_NAME);
      await expect(row).toContainText(TEACHER_NAME);
      await expect(row).toContainText(CLASS_NAME);
      await expect(row).toContainText(classCode);
    });

    await test.step('Teacher renames the class and the SuperAdmin view reflects the new value', async () => {
      await teacherHome(page);
      const card = page
        .getByRole('region', { name: 'Your classes' })
        .getByRole('article')
        .filter({ hasText: CLASS_NAME });
      await expect(card).toBeVisible();
      await card.getByRole('button', { name: 'Edit class title' }).click();
      const title = page.getByRole('textbox', { name: 'Edit class title' });
      await expect(title).toHaveValue(CLASS_NAME);
      await title.fill(RENAMED_CLASS);
      await title.press('Enter');
      await expect(
        page.getByRole('region', { name: 'Your classes' }).getByRole('article').filter({ hasText: RENAMED_CLASS })
      ).toBeVisible();

      const row = await findAdminClass(admin.page, RENAMED_CLASS);
      await expect(row).toContainText(TEACHER_NAME);
      await expect(page.getByRole('row').filter({ hasText: CLASS_NAME })).toHaveCount(0);
    });

    await test.step('Teacher archives the class and sees it in Archived Classes', async () => {
      await archiveIfActive(page, RENAMED_CLASS);
      await teacherHome(page);
      const archivedTab = page.getByRole('tab', { name: 'Archived Classes' });
      await archivedTab.click();
      await expect(archivedTab).toHaveAttribute('aria-selected', 'true');
      await settle(page);
      const archived = page
        .getByRole('region', { name: 'Your classes' })
        .getByRole('article')
        .filter({ hasText: RENAMED_CLASS });
      await expect(archived).toBeVisible();
      await expect(archived).toContainText('(Archived)');
      await expect(archived.getByRole('button', { name: 'Show', exact: true })).toBeVisible();
    });
  } finally {
    if (created) await archiveIfActive(page, RENAMED_CLASS).catch(() => archiveIfActive(page, CLASS_NAME));
    await closeQuietly(admin.context);
  }
});
