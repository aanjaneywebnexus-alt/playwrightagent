import { expect, type Locator, type Page, test as baseTest } from '@playwright/test';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { api, apiLogin, apiLoginRaw, credsFor, type ApiSession, nosotrosTest, settle } from './helpers.js';

const BASE = 'https://dev.nosotrosonline.com';
const CLASS_NAME = 'Spanish Art - 3';
const BOOK_ID = 31;
const STAMP = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const API_TIMEOUT_MS = 20_000;

// Each workflow targets a distinct capability rather than a value-only variant.
const CONTENT_VARIANT = 'Describe tu día favorito.';
const ASSIGNMENT_PROMPT = '¿Qué aprendiste hoy?';
const ACCOUNT_CASES = [
  { label: 'student', account: 'student' as const },
  { label: 'secondary teacher', account: 'teacher2' as const }
] as const;

const { test: uiTest } = nosotrosTest('superadmin', 'mixed-workflows');
uiTest.describe.configure({ mode: 'default', timeout: 90_000, retries: 0 });

let admin: ApiSession;
let teacher: ApiSession;
let teacher2: ApiSession;
let student: ApiSession;
let classId = '';

const workflowApi = (method: string, path: string, auth: ApiSession, body?: unknown) =>
  api(method, path, auth, body, { timeoutMs: API_TIMEOUT_MS });

function uniqueFile(fixture: string) {
  const ext = path.extname(fixture);
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'qa-')), `qa-auto-${STAMP}${ext}`);
  copyFileSync(path.join('tests', 'nosotros', 'fixtures', fixture), file);
  return file;
}

function removeUniqueFile(file: string) {
  rmSync(path.dirname(file), { recursive: true, force: true });
}

baseTest.beforeAll(async () => {
  [admin, teacher, teacher2, student] = await Promise.all([
    apiLogin('superadmin'),
    apiLogin('teacher'),
    apiLogin('teacher2'),
    apiLogin('student')
  ]);
  const response = await workflowApi('GET', `/users/${teacher.userId}/classes?view=list`, teacher);
  expect(response.status, 'teacher class list is available').toBe(200);
  const raw = (response.body.data ?? response.body) as unknown;
  const classes = Array.isArray(raw)
    ? (raw as Record<string, unknown>[])
    : (((raw as Record<string, unknown>).classes ?? (raw as Record<string, unknown>).items ?? []) as Record<
        string,
        unknown
      >[]);
  const cls = classes.find(c =>
    new RegExp(CLASS_NAME).test(String(c.displayName ?? c.name ?? c.className ?? c.title ?? ''))
  );
  classId = String(cls?.id ?? cls?.classId ?? cls?.class_id ?? '');
  expect(classId, `teacher has the expected class "${CLASS_NAME}"`).not.toBe('');
});

function itemWith(page: Page, text: string, action: RegExp): Locator {
  return page
    .locator('tr, li, article, div')
    .filter({ hasText: text })
    .filter({ has: page.getByRole('button', { name: action }) })
    .last();
}

async function search(page: Page, text: string) {
  const box = page.getByPlaceholder(/^Search/).first();
  if (await box.count()) {
    await box.fill(text);
    await settle(page, 500);
  }
}

async function confirmDeleteIfAsked(page: Page) {
  const dialog = page.getByRole('dialog').last();
  const confirm = dialog.getByRole('button', { name: /^(delete|yes|confirm|ok|remove)/i }).last();
  if (
    await confirm.waitFor({ timeout: 2_000 }).then(
      () => true,
      () => false
    )
  )
    await confirm.click();
}

async function deleteQuote(page: Page, author: string) {
  await search(page, author);
  const row = page.getByRole('row').filter({ hasText: author });
  if (!(await row.count())) return;
  await row.first().getByRole('button', { name: 'delete quote' }).click();
  await confirmDeleteIfAsked(page);
  await expect(page.getByRole('row').filter({ hasText: author })).toHaveCount(0, { timeout: 15_000 });
}

async function deletePage(page: Page, title: string) {
  await search(page, title);
  const row = page.getByRole('row').filter({ hasText: title });
  if (!(await row.count())) return;
  await row
    .first()
    .getByRole('button', { name: /^Actions for/ })
    .click();
  await page.getByRole('menuitem', { name: /delete/i }).click();
  await confirmDeleteIfAsked(page);
  await expect(page.getByRole('row').filter({ hasText: title })).toHaveCount(0, { timeout: 15_000 });
}

async function deleteWord(page: Page, word: string) {
  await search(page, word);
  const item = itemWith(page, word, /^delete$/);
  if (!(await item.count())) return;
  await item.getByRole('button', { name: 'delete' }).click();
  await confirmDeleteIfAsked(page);
  await expect(page.getByText(word, { exact: true })).toHaveCount(0, { timeout: 15_000 });
}

const author = `QA-AUTO ${STAMP} quote`;
const editedAuthor = `${author} edited`;
const quote = `${author}: ${CONTENT_VARIANT}`;

uiTest('quote workflow: create, edit, verify, and delete', async ({ page }) => {
  let created = false;
  let currentAuthor = author;
  try {
    await page.goto(`${BASE}/quotes`);
    await expect(page.getByRole('heading', { name: 'Quotes' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Add Quote' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Enter author name').fill(author);
    await dialog.getByPlaceholder('Enter quote').fill(quote);
    created = true;
    await dialog.getByRole('button', { name: 'Save Quote' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await search(page, author);
    let row = page.getByRole('row').filter({ hasText: author });
    await expect(row, 'new quote appears in the list').toBeVisible();

    await row.getByRole('button', { name: 'edit quote' }).click();
    const edit = page.getByRole('dialog');
    await edit.getByPlaceholder('Enter author name').fill(editedAuthor);
    await edit.getByPlaceholder('Enter quote').fill(`${quote} edited`);
    await edit.getByRole('button', { name: /^(Save|Update)/ }).click();
    await expect(edit).toBeHidden({ timeout: 15_000 });
    currentAuthor = editedAuthor;
    await search(page, currentAuthor);
    row = page.getByRole('row').filter({ hasText: currentAuthor });
    await expect(row, 'edited quote persists').toBeVisible();
    await deleteQuote(page, currentAuthor);
    created = false;
  } finally {
    if (created) {
      await page.goto(`${BASE}/quotes`);
      await deleteQuote(page, currentAuthor);
      if (currentAuthor !== author) await deleteQuote(page, author);
    }
  }
});

const title = `QA-AUTO ${STAMP} page`;
const editedTitle = `${title} edited`;
const slug = `qa-auto-${STAMP}-page`;

uiTest('page workflow: create, edit content and title, verify, and delete', async ({ page }) => {
  let created = false;
  let currentTitle = title;
  try {
    await page.goto(`${BASE}/pages`);
    await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Add Page' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Enter page title').fill(title);
    await dialog.getByPlaceholder('Enter page slug').fill(slug);
    await dialog.locator('.ProseMirror').first().fill(`${title}: ${CONTENT_VARIANT}`);
    created = true;
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await search(page, title);
    let row = page.getByRole('row').filter({ hasText: title });
    await expect(row, 'new page appears in the list').toBeVisible();
    await row.getByRole('button', { name: /^Actions for/ }).click();
    await page.getByRole('menuitem', { name: /edit/i }).click();
    const edit = page.getByRole('dialog');
    await edit.getByPlaceholder('Enter page title').fill(editedTitle);
    await edit.locator('.ProseMirror').first().fill(`${editedTitle}: ${CONTENT_VARIANT}`);
    await edit.getByRole('button', { name: /^(Save|Update|Create)/ }).click();
    await expect(edit).toBeHidden({ timeout: 15_000 });
    currentTitle = editedTitle;
    await search(page, currentTitle);
    row = page.getByRole('row').filter({ hasText: currentTitle });
    await expect(row, 'edited page persists').toBeVisible();
    await deletePage(page, currentTitle);
    created = false;
  } finally {
    if (created) {
      await page.goto(`${BASE}/pages`);
      await deletePage(page, currentTitle);
      if (currentTitle !== title) await deletePage(page, title);
    }
  }
});

const word = `qaauto${STAMP}`;
const editedWord = `${word}x`;
uiTest('moderation workflow: add a blocked phrase, edit it, and remove it', async ({ page }) => {
  let created = false;
  let currentWord = word;
  try {
    await page.goto(`${BASE}/inappropriate/words`);
    await expect(page.getByRole('heading', { name: 'Inappropriate Words' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Add Word' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Enter a word or phrase').fill(word);
    await dialog.getByPlaceholder('Enter a single synonym word').fill('qaautosafe');
    created = true;
    await dialog.getByRole('button', { name: 'Add Word' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await search(page, word);
    let row = itemWith(page, word, /^edit$/);
    await expect(row, 'new moderation word appears').toBeVisible();
    await row.getByRole('button', { name: 'edit' }).click();
    const edit = page.getByRole('dialog');
    await edit.getByPlaceholder('Enter a word or phrase').fill(editedWord);
    await edit.getByRole('button', { name: /^(Save|Update|Add Word)/ }).click();
    await expect(edit).toBeHidden({ timeout: 15_000 });
    currentWord = editedWord;
    await search(page, currentWord);
    row = itemWith(page, currentWord, /^delete$/);
    await expect(row, 'edited moderation word persists').toBeVisible();
    await deleteWord(page, currentWord);
    created = false;
  } finally {
    if (created) {
      await page.goto(`${BASE}/inappropriate/words`);
      await deleteWord(page, currentWord);
      if (currentWord !== word) await deleteWord(page, word);
    }
  }
});

uiTest('book-group workflow: create a group, attach a book, rename it, and remove it', async ({ page }) => {
  const name = `QA-AUTO ${STAMP} book group`;
  const edited = `${name} edited`;
  let created = false;
  await page.goto(`${BASE}/edit-book-grouping`);
  try {
    await expect(page.getByRole('button', { name: 'Add Book Grouping' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Add Book Grouping' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Group name').fill(name);
    await dialog.getByPlaceholder('Search book by name or id...').fill('Anécdotas 1');
    await dialog.getByText('Anécdotas 1 (Prueba)', { exact: true }).click({ timeout: 15_000 });
    const addConfirmation = page.getByText(/^Yes, add$/i).last();
    if (
      await addConfirmation.waitFor({ timeout: 3_000 }).then(
        () => true,
        () => false
      )
    )
      await addConfirmation.click();
    created = true;
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    const group = (groupName: string) =>
      page
        .getByText(groupName, { exact: true })
        .first()
        .locator('xpath=ancestor::*[.//button[normalize-space(.)="EDIT"]][1]');
    await group(name).getByRole('button', { name: 'EDIT', exact: true }).click();
    const edit = page.getByRole('dialog');
    await edit.getByPlaceholder('Group name').fill(edited);
    await edit
      .getByRole('button')
      .filter({ hasText: /^(Save|Update|Create)/ })
      .last()
      .click();
    await expect(edit).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText(edited, { exact: true })).toBeVisible();

    await group(edited).getByRole('button', { name: 'DELETE', exact: true }).click();
    await confirmDeleteIfAsked(page);
    await page.reload();
    await expect(page.getByText(edited, { exact: true })).toHaveCount(0);
    created = false;
  } finally {
    if (created) {
      await page.reload();
      for (const candidate of [edited, name]) {
        const groupName = page.getByText(candidate, { exact: true }).first();
        if (await groupName.count()) {
          const group = groupName.locator('xpath=ancestor::*[.//button[normalize-space(.)="DELETE"]][1]');
          if (await group.count()) {
            await group.getByRole('button', { name: 'DELETE', exact: true }).click();
            await confirmDeleteIfAsked(page);
            break;
          }
        }
      }
    }
  }
});

uiTest('rubric workflow: add a criterion and level, then hide the non-deletable rubric', async ({ page }) => {
  const name = `QA-AUTO ${STAMP} rubric`;
  let saved = false;
  await page.goto(`${BASE}/edit-rubrics`);
  try {
    await expect(page.locator('button').filter({ hasText: /^Create Rubric$/ })).toBeEnabled({ timeout: 30_000 });
    await page
      .locator('button')
      .filter({ hasText: /^Create Rubric$/ })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Enter rubric title').fill(name);
    await dialog.getByPlaceholder('Enter criterion title').first().fill('QA criterion');
    await dialog.getByPlaceholder('Enter criterion description').first().fill('Criterion description');
    await dialog.getByPlaceholder('Enter level title').first().fill('QA level');
    await dialog.getByPlaceholder('Enter level description').first().fill('Level description');
    saved = true;
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await search(page, name);
    await expect(page.locator(`button[aria-label="Hide ${name}"]`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('QA criterion').first()).toBeVisible();
    await page.locator(`button[aria-label="Hide ${name}"]`).click();
    await confirmDeleteIfAsked(page);
    await expect(page.locator(`button[aria-label="Hide ${name}"]`)).toHaveCount(0, { timeout: 15_000 });
    saved = false;
  } finally {
    if (saved) {
      await page.reload();
      const hide = page.locator(`button[aria-label="Hide ${name}"]`);
      if (await hide.count()) {
        await hide.click();
        await confirmDeleteIfAsked(page);
      }
    }
  }
});

uiTest('audio workflow: upload a genre-tagged file and delete only that upload', async ({ page }) => {
  const file = uniqueFile('qa-audio.mp3');
  const name = path.basename(file, '.mp3');
  let uploaded = false;
  try {
    await page.goto(`${BASE}/audio`);
    await expect(page.getByRole('heading', { name: 'Audio Library' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Add Audio' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'educational', exact: true }).click();
    await dialog.locator('input[type=file]').setInputFiles(file);
    await settle(page, 1500);
    uploaded = true;
    await dialog.getByRole('button', { name: 'Save Audio' }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await search(page, name);
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.getByRole('button', { name: 'Delete audio' }).click();
    await confirmDeleteIfAsked(page);
    await page.reload();
    await search(page, name);
    await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
    uploaded = false;
  } finally {
    try {
      if (uploaded) {
        await page.goto(`${BASE}/audio`);
        await search(page, name);
        const row = page.getByRole('row').filter({ hasText: name });
        if (await row.count()) {
          await row.getByRole('button', { name: 'Delete audio' }).click();
          await confirmDeleteIfAsked(page);
        }
      }
    } finally {
      removeUniqueFile(file);
    }
  }
});

uiTest('image workflow: upload, identify by new URL, and remove only the uploaded image', async ({ page }) => {
  const file = uniqueFile('qa-image.png');
  let addedUrl = '';
  try {
    await page.goto(`${BASE}/image-gallery`);
    await expect(page.getByRole('heading', { name: 'Image Gallery' })).toBeVisible({ timeout: 30_000 });
    const imageUrls = () =>
      page.locator('img').evaluateAll(elements => elements.map(element => (element as HTMLImageElement).src));
    await settle(page, 2_500);
    const before = new Set(await imageUrls());
    await page.locator('input[type=file]').first().setInputFiles(file);
    await expect
      .poll(
        async () => {
          const newUrls = (await imageUrls()).filter(url => !before.has(url));
          addedUrl = newUrls.length === 1 ? newUrls[0] : '';
          return newUrls.length;
        },
        { message: 'exactly one new gallery image is present', timeout: 30_000 }
      )
      .toBe(1);
    const image = page.locator(`img[src="${addedUrl}"]`);
    const card = page
      .locator('div')
      .filter({ has: image })
      .filter({ has: page.getByRole('button', { name: 'Delete image' }) })
      .last();
    await card.getByRole('button', { name: 'Delete image' }).click();
    await confirmDeleteIfAsked(page);
    await expect(image).toHaveCount(0, { timeout: 15_000 });
    await page.reload();
    expect(await imageUrls()).not.toContain(addedUrl);
    addedUrl = '';
  } finally {
    try {
      if (addedUrl) {
        const image = page.locator(`img[src="${addedUrl}"]`);
        const card = page
          .locator('div')
          .filter({ has: image })
          .filter({ has: page.getByRole('button', { name: 'Delete image' }) })
          .last();
        if (await card.count()) {
          await card.getByRole('button', { name: 'Delete image' }).click();
          await confirmDeleteIfAsked(page);
        }
      }
    } finally {
      removeUniqueFile(file);
    }
  }
});

for (const item of ACCOUNT_CASES) {
  baseTest(`${item.label} lifecycle: disable blocks login and restore re-enables it`, async () => {
    const target = item.account === 'student' ? student : teacher2;
    const before = await workflowApi('GET', `/users/${target.userId}`, admin);
    expect(before.status).toBe(200);
    const record = (before.body.data ?? before.body.user ?? before.body) as Record<string, unknown>;
    const wasActive = record.active !== false;
    expect(wasActive, 'the test account starts enabled').toBe(true);
    const changedTo = !wasActive;
    try {
      const changed = await workflowApi('PUT', `/users/${target.userId}`, admin, { active: changedTo });
      expect([200, 204], `admin changed active status: ${changed.status}`).toContain(changed.status);
      const after = await workflowApi('GET', `/users/${target.userId}`, admin);
      const afterRecord = (after.body.data ?? after.body.user ?? after.body) as Record<string, unknown>;
      expect(afterRecord.active, 'admin read reflects the status change').toBe(changedTo);
      const credentials = credsFor(item.account);
      expect(credentials, 'account credentials are configured').toBeTruthy();
      const refused = await apiLoginRaw(credentials!.username, credentials!.password);
      expect(refused.status, 'disabled account cannot authenticate').toBeGreaterThanOrEqual(400);

      const unaffected = item.account === 'student' ? teacher : student;
      const unaffectedRecord = await workflowApi('GET', `/users/${unaffected.userId}`, admin);
      const unaffectedUser = (unaffectedRecord.body.data ??
        unaffectedRecord.body.user ??
        unaffectedRecord.body) as Record<string, unknown>;
      expect(unaffectedUser.active, 'other role remains active').not.toBe(false);
    } finally {
      const restored = await workflowApi('PUT', `/users/${target.userId}`, admin, { active: wasActive });
      expect([200, 204], `account status restored: ${restored.status}`).toContain(restored.status);
    }
    const check = await workflowApi('GET', `/users/${target.userId}`, admin);
    const restoredRecord = (check.body.data ?? check.body.user ?? check.body) as Record<string, unknown>;
    expect(restoredRecord.active !== false, 'account returns to its starting status').toBe(wasActive);
    const restoredLogin = await apiLogin(item.account);
    expect(restoredLogin.userId, 'restored account can authenticate').toBe(target.userId);
  });
}

const assignmentName = `QA-AUTO WF ${STAMP} assignment`;
baseTest('assignment draft workflow: create, save, authorize, and delete', async () => {
  let activityId = '';
  try {
    const created = await workflowApi('POST', '/activities/book-assignment', teacher, {
      bookId: BOOK_ID,
      pageId: 1,
      status: 'draft',
      isAi: false,
      is_ai: false,
      createdBy: teacher.userId,
      created_by: teacher.userId,
      configAssignment: {},
      activityDetails: { displayName: assignmentName, name: assignmentName, language: 'Spanish' },
      questions: [
        {
          type: 'Written Response',
          instruction: 'Lee y responde.',
          question: ASSIGNMENT_PROMPT,
          subQuestions: []
        }
      ]
    });
    expect([200, 201], `activity creation returned ${created.status}`).toContain(created.status);
    const record = (created.body.data ?? created.body) as Record<string, unknown>;
    activityId = String(record.id ?? record.activityId ?? record.activity_id ?? '');
    expect(activityId, 'activity id is available for cleanup').not.toBe('');

    const detail = await workflowApi('GET', `/activities/book-assignment/${activityId}`, teacher);
    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body)).toContain(ASSIGNMENT_PROMPT);

    const now = Date.now();
    const saved = await workflowApi('POST', `/activities/${activityId}/class-assignments`, teacher, {
      classId,
      activityId,
      displayName: assignmentName,
      classIds: [classId],
      scheduleAt: new Date(now - 60_000).toISOString(),
      dueDate: new Date(now + 3 * 86_400_000).toISOString()
    });
    expect([200, 201], `draft save returned ${saved.status}`).toContain(saved.status);
    const draft = (saved.body.data ?? saved.body) as Record<string, unknown>;
    expect(draft.mode).toBe('draft');
    const items = (draft.items ?? []) as Record<string, unknown>[];
    const draftItem = items.find(row => String(row.activityId ?? '') === activityId) ?? items[0];
    expect(draftItem?.displayName).toBe(assignmentName);
    expect(draftItem?.status).toBe('draft');
    expect(draftItem?.isActive).toBe(false);
    expect(draftItem?.isHidden).toBe(true);

    const [studentDelete, otherTeacherDelete] = await Promise.all([
      workflowApi('DELETE', `/activities/book-assignment/${activityId}`, student),
      workflowApi('DELETE', `/activities/book-assignment/${activityId}`, teacher2)
    ]);
    expect(studentDelete.status, 'student cannot delete teacher activity').toBe(403);
    expect(otherTeacherDelete.status, 'another teacher cannot delete owner activity').toBe(403);

    const [teacherList, studentList] = await Promise.all([
      workflowApi('GET', `/activities/assigned/teacher?classId=${classId}&timezone=UTC`, teacher),
      workflowApi('GET', `/activities/assigned/student?classId=${classId}`, student)
    ]);
    expect([teacherList.status, studentList.status]).toEqual([200, 200]);
    expect(JSON.stringify(teacherList.body)).not.toContain(assignmentName);
    expect(JSON.stringify(studentList.body)).not.toContain(assignmentName);

    const deleted = await workflowApi('DELETE', `/activities/book-assignment/${activityId}`, teacher);
    expect([200, 204], `owner delete returned ${deleted.status}`).toContain(deleted.status);
    activityId = '';
  } finally {
    if (activityId) {
      const cleanup = await workflowApi('DELETE', `/activities/book-assignment/${activityId}`, teacher);
      expect([200, 204, 404], `cleanup returned ${cleanup.status}`).toContain(cleanup.status);
    }
  }
});
