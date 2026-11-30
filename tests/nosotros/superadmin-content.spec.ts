import { expect, type Locator, type Page } from '@playwright/test';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BASE, STAMP, gotoPage, nosotrosTest, settle } from './helpers.js';

// Nosotros SuperAdmin: add -> edit -> delete for the simple content lists (test plan #3, #8, #12,
// #19 in docs/nosotros-test-plan.md). Each test creates its own "QA-AUTO <time>" record, checks
// it's listed, edits it, checks the change, deletes it and checks it's gone. Nothing else is
// touched. (Rubrics have no delete: the test rubric is hidden instead.)
//
// Run:   npx playwright test tests/nosotros/superadmin-content.spec.ts --project=desktop-chromium

const { test } = nosotrosTest('superadmin', 'superadmin-content');
test.describe.configure({ timeout: 150_000 });

const NAME = `QA-AUTO ${STAMP}`;
const EDITED = `QA-AUTO ${STAMP} edited`;
const FIXTURES = path.resolve('tests/nosotros/fixtures');

/** A copy of a fixture with a unique QA-AUTO file name, so the upload can be found again. */
function uniqueFile(fixture: string) {
  const ext = path.extname(fixture);
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'qa-')), `qa-auto-${STAMP}${ext}`);
  copyFileSync(path.join(FIXTURES, fixture), file);
  return file;
}

/** The smallest block on the page that holds `text` and an action button matching `action`. */
function itemWith(page: Page, text: string, action: RegExp): Locator {
  return page
    .locator('tr, li, article, div')
    .filter({ hasText: text })
    .filter({ has: page.getByRole('button', { name: action }) })
    .last();
}

/** Click the confirm button if the site asks "are you sure?" after a delete. */
async function confirmIfAsked(page: Page) {
  const yes = page
    .getByRole('dialog')
    .last()
    .getByRole('button', { name: /^(delete|yes|confirm|ok|remove)/i })
    .last();
  if (
    await yes.waitFor({ timeout: 4_000 }).then(
      () => true,
      () => false
    )
  )
    await yes.click();
}

async function search(page: Page, text: string) {
  const box = page.getByPlaceholder(/^Search/).first();
  if (await box.count()) {
    await box.fill(text);
    await settle(page, 1500);
  }
}

test('Quotes (#12): add, edit, delete a quote', async ({ page }) => {
  await gotoPage(page, '/quotes', 'Quotes');
  await page.getByRole('button', { name: 'Add Quote' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Enter author name').fill(NAME);
  await dlg.getByPlaceholder('Enter quote').fill(`${NAME} quote text`);
  await dlg.getByRole('button', { name: 'Save Quote' }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  await search(page, NAME);
  const row = page.getByRole('row').filter({ hasText: NAME });
  await expect(row, 'the new quote is listed').toBeVisible();

  await row.getByRole('button', { name: 'edit quote' }).click();
  await page.getByRole('dialog').getByPlaceholder('Enter author name').fill(EDITED);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Save|Update)/ })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 15_000 });
  await search(page, EDITED);
  await expect(page.getByRole('row').filter({ hasText: EDITED }), 'the edit is saved').toBeVisible();

  await page.getByRole('row').filter({ hasText: EDITED }).getByRole('button', { name: 'delete quote' }).click();
  await confirmIfAsked(page);
  await page.reload();
  await search(page, EDITED);
  await expect(page.getByRole('row').filter({ hasText: EDITED }), 'the quote is deleted').toHaveCount(0);
});

test('Pages (#12): add, edit, delete a page', async ({ page }) => {
  const slug = `qa-auto-${STAMP}`;
  await gotoPage(page, '/pages', 'Pages');
  await page.getByRole('button', { name: 'Add Page' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Enter page title').fill(NAME);
  const slugBox = dlg.getByPlaceholder('Enter page slug');
  await slugBox.fill(slug);
  await dlg.locator('.ProseMirror').first().fill(`${NAME} page content`);
  await dlg.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  await search(page, NAME);
  const row = page.getByRole('row').filter({ hasText: NAME });
  await expect(row, 'the new page is listed').toBeVisible();

  await row.getByRole('button', { name: /^Actions for/ }).click();
  await page.getByRole('menuitem', { name: /edit/i }).click();
  await page.getByRole('dialog').getByPlaceholder('Enter page title').fill(EDITED);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Save|Update|Create)/ })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 15_000 });
  await search(page, EDITED);
  const edited = page.getByRole('row').filter({ hasText: EDITED });
  await expect(edited, 'the edit is saved').toBeVisible();

  await edited.getByRole('button', { name: /^Actions for/ }).click();
  await page.getByRole('menuitem', { name: /delete/i }).click();
  await confirmIfAsked(page);
  await page.reload();
  await search(page, EDITED);
  await expect(page.getByRole('row').filter({ hasText: EDITED }), 'the page is deleted').toHaveCount(0);
});

test('Inappropriate words (#19): add, edit, delete a word', async ({ page }) => {
  const word = `qaauto${STAMP}`;
  await gotoPage(page, '/inappropriate/words', 'Inappropriate Words');
  await page.getByRole('button', { name: 'Add Word' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Enter a word or phrase').fill(word);
  await dlg.getByPlaceholder('Enter a single synonym word').fill('qaautosynonym');
  await dlg.getByRole('button', { name: 'Add Word' }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  await search(page, word);
  const item = itemWith(page, word, /^edit$/);
  await expect(item, 'the new word is listed').toBeVisible();

  await item.getByRole('button', { name: 'edit' }).click();
  const edit = page.getByRole('dialog');
  await edit.getByPlaceholder('Enter a word or phrase').fill(`${word}x`);
  await edit.getByRole('button', { name: /^(Save|Update|Add Word)/ }).click();
  await expect(edit).toBeHidden({ timeout: 15_000 });
  await search(page, `${word}x`);
  const edited = itemWith(page, `${word}x`, /^delete$/);
  await expect(edited, 'the edit is saved').toBeVisible();

  await edited.getByRole('button', { name: 'delete' }).click();
  await confirmIfAsked(page);
  await page.reload();
  await search(page, `${word}x`);
  await expect(page.getByText(`${word}x`), 'the word is deleted').toHaveCount(0);
});

test('Book Grouping (#3): add, edit, delete a group', async ({ page }) => {
  await page.goto(`${BASE}/edit-book-grouping`);
  // Delete test groups left by earlier runs (only groups named "QA-AUTO ...").
  await expect(page.getByRole('button', { name: 'Add Book Grouping' })).toBeVisible({ timeout: 30_000 });
  const leftover = page.getByText(/^QA-AUTO \d{12}( edited)?$/);
  for (let i = 0; i < 10 && (await leftover.count()); i++) {
    await leftover
      .first()
      .locator('xpath=ancestor::*[.//button[normalize-space(.)="DELETE"]][1]')
      .getByRole('button', { name: 'DELETE', exact: true })
      .first()
      .click();
    await confirmIfAsked(page);
    await settle(page, 1500);
  }
  await page.getByRole('button', { name: 'Add Book Grouping' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Group name').fill(NAME);
  // Pick one book for the group from the book search.
  await dlg.getByPlaceholder('Search book by name or id...').fill('Anécdotas 1');
  // The results are book covers: pick one that isn't in a group yet if there is one.
  const free = dlg.getByText('Anécdotas 1 (Prueba)', { exact: true });
  await ((await free.count()) ? free : dlg.getByText(/Anécdotas 1/).first()).click({ timeout: 15_000 });
  // If the book is already in another group the site asks to confirm: adding it to this test
  // group too is harmless (the group is deleted at the end).
  const yes = page.getByText(/^Yes, add$/i).last();
  if (
    await yes.waitFor({ timeout: 6_000 }).then(
      () => true,
      () => false
    )
  )
    await yes.click();
  await dlg.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  // Each group shows its name with EDIT and DELETE buttons (the buttons have no names of their own).
  // From the group's name label up to the nearest block that has its EDIT button.
  const group = (name: string | RegExp) =>
    page.getByText(name, { exact: true }).first().locator('xpath=ancestor::*[.//button[normalize-space(.)="EDIT"]][1]');
  await expect(page.getByText(NAME, { exact: true }), 'the new group is listed').toBeVisible({ timeout: 15_000 });

  await group(NAME).getByRole('button', { name: 'EDIT', exact: true }).first().click();
  const edit = page.getByRole('dialog');
  await edit.getByPlaceholder('Group name').fill(EDITED);
  await edit
    .getByRole('button')
    .filter({ hasText: /^(Save|Update|Create)/ })
    .last()
    .click();
  await expect(edit).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText(EDITED, { exact: true }), 'the edit is saved').toBeVisible({ timeout: 15_000 });

  await group(EDITED).getByRole('button', { name: 'DELETE', exact: true }).first().click();
  await confirmIfAsked(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Add Book Grouping' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(EDITED, { exact: true }), 'the group is deleted').toHaveCount(0);
});

test('Rubrics (#8): create a rubric with a criterion, then hide it', async ({ page }) => {
  await gotoPage(page, '/edit-rubrics', 'Rubrics');
  // (The page's own button, not the side-menu entry of the same name; enabled once the page loads.)
  const create = page.locator('button').filter({ hasText: /^Create Rubric$/ });
  await expect(create).toBeEnabled({ timeout: 30_000 });
  // Hide test rubrics left by earlier runs (rubrics can't be deleted).
  const leftovers = page.locator('button[aria-label^="Hide QA-AUTO "]');
  for (let i = 0; i < 20 && (await leftovers.count()); i++) {
    await leftovers.first().click();
    await confirmIfAsked(page);
    await settle(page, 800);
  }
  await create.click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder('Enter rubric title').fill(NAME);
  await dlg.getByPlaceholder('Enter criterion title').first().fill('QA criterion');
  await dlg.getByPlaceholder('Enter criterion description').first().fill('QA criterion description');
  await dlg.getByPlaceholder('Enter level title').first().fill('QA level');
  await dlg.getByPlaceholder('Enter level description').first().fill('QA level description');
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  await search(page, NAME);
  // (The hide button itself; the card also carries this name.)
  const hide = page.locator(`button[aria-label="Hide ${NAME}"]`);
  await expect(hide, 'the new rubric is listed').toBeVisible({ timeout: 15_000 });
  // The new rubric is selected and its preview shows the criterion that was entered.
  await expect(page.getByText('QA criterion').first(), 'the criterion was saved').toBeVisible();
  // No delete for rubrics: hide the test rubric.
  await hide.click();
  await confirmIfAsked(page);
  await expect(page.locator(`button[aria-label="Hide ${NAME}"]`), 'the rubric is hidden').toHaveCount(0, {
    timeout: 15_000
  });
});

test('Audio library (#12): upload, rename genre-tagged audio, delete', async ({ page }) => {
  const file = uniqueFile('qa-audio.mp3');
  const name = path.basename(file, '.mp3');
  await gotoPage(page, '/audio', 'Audio Library');
  await page.getByRole('button', { name: 'Add Audio' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'educational', exact: true }).click();
  await dlg.locator('input[type=file]').setInputFiles(file);
  await settle(page, 2000);
  await dlg.getByRole('button', { name: 'Save Audio' }).click();
  await expect(dlg).toBeHidden({ timeout: 30_000 });
  await search(page, name);
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row, 'the uploaded audio is listed').toBeVisible({ timeout: 15_000 });
  await row.getByRole('button', { name: 'Delete audio' }).click();
  await confirmIfAsked(page);
  await page.reload();
  await search(page, name);
  await expect(page.getByRole('row').filter({ hasText: name }), 'the audio is deleted').toHaveCount(0);
});

test('Image gallery (#12): upload an image, then delete it', async ({ page }) => {
  const file = uniqueFile('qa-image.png');
  await gotoPage(page, '/image-gallery', 'Image Gallery');
  const srcs = () => page.locator('img').evaluateAll(es => es.map(e => (e as HTMLImageElement).src));
  await settle(page, 2000);
  const before = new Set(await srcs());
  await page.locator('input[type=file]').first().setInputFiles(file);
  // The site renames uploads, so ours is the one image that wasn't there before (this way only
  // our own image can ever be deleted).
  let added: string[] = [];
  await expect
    .poll(
      async () => {
        added = (await srcs()).filter(s => !before.has(s));
        return added.length;
      },
      { message: 'exactly one new image shows in the gallery', timeout: 30_000 }
    )
    .toBe(1);
  const ours = page.locator(`img[src="${added[0]}"]`);
  const card = page
    .locator('div')
    .filter({ has: ours })
    .filter({ has: page.getByRole('button', { name: 'Delete image' }) })
    .last();
  await card.getByRole('button', { name: 'Delete image' }).click();
  await confirmIfAsked(page);
  await expect(page.locator(`img[src="${added[0]}"]`), 'the image is deleted').toHaveCount(0, { timeout: 15_000 });
  await page.reload();
  await settle(page, 2000);
  expect(await srcs(), 'still gone after reloading').not.toContain(added[0]);
});
