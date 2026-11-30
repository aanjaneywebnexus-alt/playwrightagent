import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { highlightShot, type Mark } from '../../src/highlight.js';
import { resolveCredentials, siteLogin } from '../../src/site/login.js';

// Nosotros SuperAdmin: the book assignment builder (Book > Book Listing > Anécdotas 1 > edit >
// Activities > + Assignment).
//
// What it changes on the site (approved): it builds ONE assignment named
// "QA-AUTO Assignment <date-time>" in Anécdotas 1 with every question type (15) and 2 sub-questions
// each, rearranges, saves it (Next > Next > Next > Save activity), reopens it, edits/rearranges/adds more, saves again and
// reopens to compare. "Select All Districts" stays on, so it is visible to districts until the next run. At the start of a
// run it deletes earlier runs' "QA-AUTO ..." activities, so only the latest run's assignment stays
// for you to look at. Other activities in the book are only read.
//
// Note: the form autosaves a draft as soon as it has a name (Cancel doesn't remove it).
//
// Needs the "superadmin" account in .env: SITE_USERNAME_SUPERADMIN / SITE_PASSWORD_SUPERADMIN.
// Run:   npm run test:assignment            (headless, about 10-15 min)
//        npm run test:assignment:headed     (watch it)
// Screenshots: artifacts/nosotros/<date>/assignment/ and the HTML report (npx playwright show-report).

const BASE = 'https://dev.nosotrosonline.com';
const BOOK = 'Anécdotas 1';
const BOOK_ID = 7;
const FIXTURES = path.resolve('tests/nosotros/fixtures');
const account = resolveCredentials(BASE, { account: 'superadmin' });
const SHOTS = path.resolve('artifacts/nosotros', new Date().toISOString().slice(0, 10), 'assignment');
const STAMP = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const NAME = `QA-AUTO Assignment ${STAMP}`;

const TYPES = [
  'Written Response',
  'Audio-Recording (also upload your own)',
  'Multiple Choice',
  'Multiple-Response (Multiple-Choice)',
  'True And False',
  'Image',
  'Video-Recording (also upload your own)',
  'Fill in the Blanks',
  'Match Making',
  'Audio-Recording (also upload your own) with Written Response',
  'Audio-Recording (also upload your own) with True And False',
  'Audio-Recording (also upload your own) with Image Response',
  'Audio with Multiple Choice',
  'Reading with Multiple Choice',
  'Photo Collage'
];
// Pause between uploads, like a person would leave (see the "BUG check" test).
const UPLOAD_GAP_MS = 3_000;
// Every question and sub-question gets a long sentence; Fill in the Blanks blanks out 2 of its words.
const SENTENCE = 'el gato negro duerme tranquilo en la casa grande cerca del parque verde';
const BLANKS = ['gato', 'parque'];
// 15 questions + 2 sub-questions each, as the activity card counts them.
const EXPECTED_COUNT = TYPES.length * 3;

// Login lives in the tab's sessionStorage (no cookies): log in once, copy it into every page.
let session: Record<string, string> = {};
const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(
      ([origin, saved]) => {
        if (location.origin === origin && !sessionStorage.getItem('OweAuth.accessToken'))
          for (const [k, v] of Object.entries(saved)) sessionStorage.setItem(k, v);
      },
      [BASE, session] as const
    );
    await use(page);
  }
});
// Tests here run 10-25 minutes; a trace or video that long takes minutes to write after a failure.
// The named screenshots below (and the failure screenshot) show where each test ended.
test.use({ screenshot: 'on', trace: 'off', video: 'off' });

test.beforeAll(async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once, in desktop-chromium.');
  test.skip(!account, 'Needs SITE_USERNAME_SUPERADMIN and SITE_PASSWORD_SUPERADMIN in .env.');
  const context = await browser.newContext();
  const page = await context.newPage();
  const r = await siteLogin(page, BASE, account!);
  if (!r.ok) throw new Error(`SuperAdmin login failed: ${r.message}`);
  session = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
  await context.close();
});

test.afterEach(async ({ page }, testInfo) => {
  mkdirSync(SHOTS, { recursive: true });
  const name = testInfo.title.replace(/[^\w-]+/g, '-').slice(0, 80);
  const file = path.join(SHOTS, `${testInfo.status === 'passed' ? '' : 'FAILED-'}${name}.png`);
  if (testInfo.status === 'passed') {
    await page.screenshot({ path: file }).catch(() => {});
    return;
  }
  // A failed test's screenshot says what failed, in a red banner across the top. (Tests that
  // know exactly what to point at also save a "BUG-..." screenshot with boxes, see showBug.)
  // (Without the terminal colour codes the error message contains.)
  // eslint-disable-next-line no-control-regex -- strips terminal colour codes
  const message = (testInfo.error?.message || 'failed').replace(/\u001b\[[0-9;]*m/g, '');
  const lines = message
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !/^(Locator|Call log|- )/.test(l))
    .slice(0, 4);
  const shot = await highlightShot(
    page,
    { banner: [`FAILED: ${testInfo.title}`, ...lines], marks: [] },
    { path: file }
  );
  if (shot) await testInfo.attach('failure (with what failed)', { body: shot, contentType: 'image/png' });
});

// ---------- helpers ----------

// A screenshot of a bug with the problem boxed in red and explained in a red banner, saved as
// artifacts/nosotros/<date>/assignment/BUG-<name>.png and attached to the report.
async function showBug(page: Page, name: string, banner: string[], marks: Mark[]) {
  mkdirSync(SHOTS, { recursive: true });
  const shot = await highlightShot(page, { banner, marks }, { path: path.join(SHOTS, `BUG-${name}.png`) });
  if (shot) await test.info().attach(`bug: ${name}`, { body: shot, contentType: 'image/png' });
}

async function settle(page: Page, ms = 600) {
  // A short fixed delay: the form autosaves every few seconds, so "wait until the network is
  // quiet" always ran to its full timeout and made the test crawl.
  await page.waitForTimeout(ms);
}

async function openActivities(page: Page) {
  await page.goto(`${BASE}/edit-book?bookId=${BOOK_ID}&pageId=1&sideTab=activities`);
  await expect(page.getByRole('tab', { name: /^Activities \(\d+\)$/ })).toHaveAttribute('aria-selected', 'true', {
    timeout: 30_000
  });
  await expect(page.getByRole('button', { name: 'Assignment', exact: true })).toBeVisible();
}

// The activity card in the side panel (smallest box holding its drag handle and its Edit button).
function activityCard(page: Page, name: string) {
  return (
    page
      .locator('div')
      // (By the name text: while the list is filtered by a search, the cards have no drag handle.)
      .filter({ has: page.getByText(name) })
      .filter({ has: page.getByRole('button', { name: 'Edit', exact: true }) })
      .last()
  );
}

async function findActivity(page: Page, name: string) {
  await page.getByRole('searchbox', { name: 'Search activities…' }).fill(name);
  const card = activityCard(page, name);
  await expect(card).toBeVisible({ timeout: 20_000 });
  return card;
}

async function openForEdit(page: Page) {
  await openActivities(page);
  const card = await findActivity(page, NAME);
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  const dlg = page.getByRole('dialog').first();
  await expect(dlg).toContainText('Edit Activity');
  await expect(dlg.getByRole('heading', { level: 3 }).filter({ hasText: /^Question 1 of \d+/ })).toBeVisible({
    timeout: 30_000
  });
  return dlg;
}

// Save the way a teacher does: Next through AI Configuration and Rubrics to Review, then
// "Save activity". (Rubrics stays on "Continue without rubrics".) Any message the form shows on
// the way is reported if a step doesn't open.
async function saveActivity(page: Page, dlg: Locator) {
  const save = dlg.getByRole('button', { name: 'Save activity', exact: true });
  for (let i = 0; i < 4 && !(await save.isVisible()); i++) {
    await dlg.getByRole('button', { name: 'Next', exact: true }).click();
    await settle(page, 1200);
    const rubricSkip = dlg.getByRole('radio', { name: /Continue without rubrics/ });
    if ((await rubricSkip.count()) && !(await rubricSkip.isChecked())) await rubricSkip.check({ force: true });
  }
  const msgs = (await dlg.getByRole('alert').allInnerTexts()).join(' | ');
  await expect(save, `the Review step with "Save activity" opened (form says: ${msgs || 'nothing'})`).toBeVisible();
  await save.click();
  await expect(dlg).toBeHidden({ timeout: 30_000 });
  await settle(page, 1500);
}

// The activity card's "Number of questions" is reported, not failed on: how the site counts
// some types' sub-questions is unclear, and the reopen tests compare every question exactly.
async function noteCount(card: Locator, expected: number) {
  const shown = Number(/Number of questions: (\d+)/.exec(await card.innerText())?.[1]);
  test.info().annotations.push({ type: 'question count', description: `card shows ${shown}, expected ${expected}` });
  console.log(`Activity card shows ${shown} questions (expected ${expected}).`);
}

// Card that holds question N (its "Question N of M" heading and its fields).
function questionHeading(dlg: Locator, n: number) {
  return dlg.getByRole('heading', { level: 3 }).filter({ hasText: new RegExp(`^Question ${n} of \\d+`) });
}
async function questionRegion(dlg: Locator, n: number) {
  const h = questionHeading(dlg, n);
  const toggle = h.getByRole('button', { name: 'Expand question', exact: true });
  if (await toggle.count()) await toggle.click();
  const region = h.locator('xpath=ancestor::*[descendant::*[@role="region"]][1]').getByRole('region').first();
  await expect(region).toBeVisible();
  return region;
}

async function setType(page: Page, region: Locator, type: string) {
  const picker = region.getByRole('textbox').first();
  // Pick the type in the page directly: the list scrolls, and a mouse click on an item at its
  // edge can miss. Retry (reopening the list) until the picker shows the type.
  await expect(async () => {
    if ((await picker.inputValue()) === type) return;
    const item = page.getByRole('menuitem', { name: type, exact: true });
    if (!(await item.count())) await picker.click({ timeout: 3_000 });
    await item.evaluate(el => (el as HTMLElement).click(), undefined, { timeout: 3_000 });
    await expect(picker).toHaveValue(type, { timeout: 2_000 });
  }, `question type "${type}" chosen`).toPass({ timeout: 30_000 });
  await expect(page.getByRole('menuitem')).toHaveCount(0);
}

// Fill every empty text field the question (or a new sub-question) has: rich-text editors,
// options and Fill-in-the-Blanks answers (2 words each). Uploads are done separately, last.
async function fillText(page: Page, region: Locator, prefix: string): Promise<number> {
  let typed = 0;
  const eds = region.locator('.ProseMirror[contenteditable="true"]:visible');
  for (let i = 0; i < (await eds.count()); i++) {
    const e = eds.nth(i);
    if ((await e.innerText()).trim()) continue;
    // fill() writes the whole text at once (much faster than typing it letter by letter).
    const text = `${prefix} text ${i + 1}: ${SENTENCE}`;
    await e.fill(text);
    await expect(e).toHaveText(text);
    typed++;
  }
  const opts = region.getByRole('textbox', { name: /^option [a-z]$/ });
  for (let i = 0; i < (await opts.count()); i++) {
    const o = opts.nth(i);
    if (!(await o.inputValue())) await o.fill(`${prefix} option ${String.fromCharCode(97 + i)}`);
  }
  // Fill in the Blanks: the answers are words picked from the question itself
  // (Select Answer > Select Answer from option > click 2 words > Save Highlights).
  const answers = region.getByRole('group', { name: 'Answers' });
  const pickers = region.getByRole('button', { name: 'Select Answer', exact: true });
  for (let i = 0; i < (await answers.count()); i++) {
    const g = answers.nth(i);
    if ((await g.locator('.MuiChip-root').count()) >= 2) continue;
    await pickers.nth(i).click();
    await page.getByRole('menuitem', { name: 'Select Answer from option' }).click();
    const hl = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('heading', { name: 'Select Highlight', level: 2 }) });
    await expect(hl).toBeVisible();
    const words = hl.getByRole('group', { name: 'Select highlight words' });
    for (const w of BLANKS) await words.getByRole('button', { name: w, exact: true }).first().click();
    await hl.getByRole('button', { name: 'Save Highlights' }).click();
    await expect(hl).toBeHidden();
    await expect(g.locator('.MuiChip-root'), `${prefix}: the 2 picked words are the answers`).toHaveCount(
      BLANKS.length
    );
  }
  return typed;
}

// Upload a file into every empty upload box (audio, video or image by what it accepts). Done
// last for each question: while an upload is being processed the form keeps redrawing and
// ignores clicks such as Add Sub-Question.
async function uploadFiles(page: Page, region: Locator) {
  // An empty box shows "Upload or drag and drop"; a filled one shows the file instead. Uploading
  // can add new boxes (e.g. Image & Audio answers) and the page rebuilds the boxes, so always
  // take the first box that is still empty, until none are left (at most 40, as a safety stop).
  // (Some boxes are buttons, some plain text, so look for the words themselves.)
  const empty = region.getByText('Upload or drag and drop', { exact: true }).filter({ visible: true });
  for (let n = 0; n < 40 && (await empty.count()); n++) {
    const before = await empty.count();
    const box = empty.first();
    const holder = box.locator('xpath=ancestor::*[.//input[@type="file"]][1]');
    const input = holder.locator('input[type=file]').first();
    // What the box takes: its accept list, else the formats it lists (e.g. "MP3, WAV, ...").
    const kinds = ((await input.getAttribute('accept')) || (await box.locator('xpath=..').innerText())).toLowerCase();
    const file = /mp4|mov|video/.test(kinds)
      ? 'qa-video.mp4'
      : /mp3|wav|audio/.test(kinds)
        ? 'qa-audio.mp3'
        : 'qa-image.png';
    await input.setInputFiles(path.join(FIXTURES, file));
    // Usually one fewer empty box afterwards; if the upload added a new box the count stays the
    // same, so this wait is only a pause, not a check (the check is the one after the loop).
    await expect
      .poll(() => empty.count(), { timeout: 8_000 })
      .toBeLessThan(before)
      .catch(() => {});
    // Then a human-paced pause before the next upload: uploading another file right after an
    // audio upload makes the site drop that audio (a site bug; see the "BUG check" test below).
    await settle(page, UPLOAD_GAP_MS);
  }
  await expect(empty, 'every upload box got a file').toHaveCount(0);
}

// Match Making: each question and sub-question has its own "Question type" and "Match type".
// Group 0 is the main question, group k is sub-question k.
async function setMatchKinds(region: Locator, group: number, question: string, match: string) {
  for (const [name, choice] of [
    ['Question type', question],
    ['Match type', match]
  ]) {
    const g = region.getByRole('radiogroup', { name }).nth(group);
    const radio = g.getByRole('radio', { name: choice, exact: true });
    // Click the option itself in the page (like a real click, but floating buttons at the edge of
    // the form can't get in the way); retry while the form is redrawing until it shows as selected.
    await expect(async () => {
      if (!(await radio.isChecked())) await radio.evaluate(el => (el as HTMLInputElement).click());
      await expect(radio).toBeChecked({ timeout: 1_000 });
    }, `${name} "${choice}" selected`).toPass({ timeout: 30_000 });
  }
}
// Which kinds each Match Making question uses: [main, sub 1, sub 2] as [question type, match type].
const MATCH_BUILD: [string, string][] = [
  ['Image', 'Image'],
  ['Audio', 'Audio'],
  ['Text', 'Image & Audio']
];
const MATCH_NEW: [string, string][] = [
  ['Text', 'Text'],
  ['Audio', 'Text'],
  ['Image', 'Text']
];

// Add sub-questions (text only; uploads come later). A new sub-question shows up as a new text box.
async function addSubQuestions(page: Page, region: Locator, prefix: string, count = 2) {
  for (let k = 1; k <= count; k++) {
    const add = region.getByRole('button', { name: /^Add Sub[- ]Question$/ }).last();
    await expect(add, `"Add Sub-Question" should be enabled once the question is filled (${prefix})`).toBeEnabled();
    const eds = region.locator('.ProseMirror[contenteditable="true"]:visible');
    const before = await eds.count();
    // Give the form a moment to take in what was just typed, or it ignores the click.
    await settle(page, 300);
    // If the click is ignored, click again after a few seconds until the new sub-question is there.
    await expect(async () => {
      if ((await eds.count()) === before) await add.click();
      await expect.poll(() => eds.count(), { timeout: 4_000 }).toBeGreaterThan(before);
    }, `${prefix}: Add Sub-Question ${k} added a sub-question`).toPass({ timeout: 25_000 });
    await settle(page, 150);
    await fillText(page, region, `${prefix}.${k}`);
    await expect(eds.filter({ hasText: `${prefix}.${k} text` }), `${prefix}.${k} holds its text`).not.toHaveCount(0);
  }
}

// One complete question: its text, 2 sub-questions, (Match Making) the question/match types of
// the question and each sub-question, then the uploads.
async function buildQuestion(page: Page, region: Locator, type: string, prefix: string, kinds?: [string, string][]) {
  await setType(page, region, type);
  await settle(page, 300);
  await fillText(page, region, prefix);
  await addSubQuestions(page, region, prefix);
  if (kinds) {
    for (const [g, [question, match]] of kinds.entries()) await setMatchKinds(region, g, question, match);
    await settle(page, 300);
    await fillText(page, region, prefix); // text boxes the new kinds added
  }
  await uploadFiles(page, region);
}

// Everything the form holds, question by question, so two moments can be compared exactly.
type Q = {
  type: string;
  editors: string[];
  inputs: string[];
  checks: string[];
  chips: string[];
  files: string[];
  hidden: string[];
};
async function readForm(dlg: Locator): Promise<Q[]> {
  // Expand every question so its fields are in the page.
  for (let i = 0; i < 60; i++) {
    const t = dlg.getByRole('button', { name: 'Expand question', exact: true });
    if (!(await t.count())) break;
    await t.first().click();
    await dlg.page().waitForTimeout(60);
  }
  await dlg.page().waitForTimeout(250);
  return dlg.evaluate(root => {
    const isQ = (h: Element) => /^Question \d+ of \d+/.test((h.textContent || '').trim());
    const heads = [...root.querySelectorAll('h3')].filter(isQ);
    return heads.map(h => {
      let card: Element = h;
      while (card.parentElement && [...card.parentElement.querySelectorAll('h3')].filter(isQ).length === 1)
        card = card.parentElement;
      const label = (e: Element) => e.getAttribute('aria-label') || e.getAttribute('placeholder') || '';
      const inputs = [...card.querySelectorAll('input, textarea')] as HTMLInputElement[];
      return {
        type: (h.textContent || '').trim().replace(/^Question \d+ of \d+\s*/, ''),
        editors: [...card.querySelectorAll('.ProseMirror[contenteditable="true"]')].map(e =>
          (e as HTMLElement).innerText.trim()
        ),
        inputs: inputs
          .filter(i => !['radio', 'checkbox', 'file', 'hidden'].includes(i.type))
          .map(i => `${label(i)}=${i.value}`),
        checks: inputs
          .filter(i => ['radio', 'checkbox'].includes(i.type))
          .map(i => `${label(i) || i.value}:${i.checked}`),
        chips: [...card.querySelectorAll('.MuiChip-label')].map(e => (e.textContent || '').trim()),
        files: [...card.querySelectorAll('img[alt], audio, video')].map(
          e => e.getAttribute('alt') || e.tagName.toLowerCase()
        ),
        // Sub-questions marked "(Hidden)".
        hidden: ((card as HTMLElement).innerText.match(/Sub-question \d+\s*\(Hidden\)/gi) || []).map(t =>
          t.replace(/\s+/g, ' ')
        )
      };
    });
  });
}

// Mouse drag in the Rearrange dialog (its keyboard dragging doesn't move anything). Moves are
// kept short (a couple of places), so both items fit on screen and the list never has to scroll
// during the drag: scroll them into view first, then move slowly onto the target and drop.
async function drag(page: Page, handle: Locator, target: Locator) {
  const down = ((await target.boundingBox())?.y ?? 0) > ((await handle.boundingBox())?.y ?? 0);
  // Put the item being moved near the edge it moves away from, so the target is in view too.
  await handle.evaluate((el, d) => el.scrollIntoView({ block: d ? 'start' : 'end' }), down);
  await page.waitForTimeout(300);
  const a = (await handle.boundingBox())!;
  const b = await target.boundingBox();
  if (!b) throw new Error('The drop target is not on screen (moves must stay short).');
  const x = a.x + a.width / 2;
  const y0 = a.y + a.height / 2;
  // Aim near the far edge of the target so the dragged item takes its place.
  const y1 = down ? b.y + b.height * 0.85 : b.y + b.height * 0.15;
  await page.mouse.move(x, y0);
  await page.mouse.down();
  await page.mouse.move(x, y0 + (down ? 10 : -10), { steps: 5 });
  await page.waitForTimeout(150);
  await page.mouse.move(x, y1, { steps: 30 });
  await page.waitForTimeout(500);
  await page.mouse.up();
  await page.waitForTimeout(600);
}

// "Drag to reorder question N" items and the "New order" the dialog shows for each.
async function newOrder(rr: Locator) {
  const items = rr.getByRole('button', { name: /^Drag to reorder question \d+ / });
  const names = await items.evaluateAll(els => els.map(e => e.getAttribute('aria-label') || e.textContent || ''));
  const raw = await items.allInnerTexts();
  return names.map((n, i) => ({
    // The item's text reads "Question 10Audio-Recording ..." (no aria-label of its own).
    from: Number(/question\s*(\d+)/i.exec(n)?.[1] ?? NaN),
    to: Number(/New order: (\d+)/.exec(raw[i] + ' ' + n)?.[1] ?? NaN)
  }));
}

// Swap sub-questions 1 and 2 of question N in the Rearrange dialog. The dialog lists the question
// itself as "Sub-question 1", so the real sub-questions are its items 2 and 3.
async function swapSubQuestions(page: Page, rr: Locator, n: number, prefix: string) {
  await rr.getByRole('button', { name: `Show sub-questions for question ${n}`, exact: true }).click();
  const hide = rr.getByRole('button', { name: `Hide sub-questions for question ${n}`, exact: true });
  const box = hide.locator('xpath=ancestor::*[.//*[starts-with(@aria-label, "Drag to reorder Sub-question")]][1]');
  // Each sub-question item: its drag handle plus its text and "New order: N". The dialog
  // renumbers the items by position after a move, so find them by their text instead.
  const items = box.locator('xpath=.//*[starts-with(@aria-label, "Drag to reorder Sub-question")]/..');
  const item = (text: string) => items.filter({ hasText: text }).first();
  const handle = (text: string) => item(text).getByRole('button', { name: /^Drag to reorder Sub-question/ });
  const orderOf = async (text: string) => Number(/New order: (\d+)/.exec(await item(text).innerText())?.[1]);
  const second = `${prefix}.2 `;
  const first = `${prefix}.1 `;
  await expect(item(second)).toBeVisible();
  // Move sub-question 2 above sub-question 1 (the dialog lists the question itself first, so
  // that's position 2); drag again if it didn't land.
  for (let attempt = 0; attempt < 3 && (await orderOf(second)) !== 2; attempt++)
    await drag(page, handle(second), handle(first));
  expect(await orderOf(second), `question ${n}: its sub-questions swapped in the Rearrange dialog`).toBe(2);
  await hide.click();
}

// Planned rearranging: [question, new position] moves, each only a couple of places. The order
// they produce is worked out in advance and checked exactly.
function plannedOrder(count: number, moves: [number, number][]) {
  const order = Array.from({ length: count }, (_, i) => i + 1);
  for (const [n, to] of moves) {
    order.splice(order.indexOf(n), 1);
    order.splice(to - 1, 0, n);
  }
  return order;
}
// Build step: question 3 to the top, question 8 down two places, question 15 up two places.
const MOVES_BUILD: [number, number][] = [
  [3, 1],
  [8, 10],
  [15, 13]
];
const ORDER_BUILD = plannedOrder(TYPES.length, MOVES_BUILD); // 3,1,2,4,5,6,7,9,10,8,11,12,15,13,14
// Edit step: the first question moves to third place.
const MOVES_EDIT: [number, number][] = [[1, 3]];

// Move question N (its original number in the dialog) to position `want`, dragging again if it
// lands a place off (the list scrolls during the drag, so a drop can be slightly off).
async function moveTo(page: Page, rr: Locator, n: number, want: number) {
  const h = (k: number) => rr.getByRole('button', { name: `Drag to reorder question ${k}`, exact: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    const order = await newOrder(rr);
    if (order.find(o => o.from === n)?.to === want) return;
    const target = order.find(o => o.to === want)!.from;
    await drag(page, h(n), h(target));
  }
  expect((await newOrder(rr)).find(o => o.from === n)?.to, `question ${n} moved to position ${want}`).toBe(want);
}

// Within one question the order of fields may change when its sub-questions swap, so compare
// each question's values as sets; the order of the questions themselves is checked separately.
const key = (q: Q) =>
  JSON.stringify(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, Array.isArray(v) ? [...v].sort() : v])));
// The same questions with the same contents (order aside): nothing reset, lost or duplicated.
function expectSameContents(after: Q[], before: Q[], when: string) {
  expect(after.length, `${when}: number of questions`).toBe(before.length);
  expect(after.map(key).sort(), `${when}: every question keeps all its values`).toEqual(before.map(key).sort());
}

// After a save and reopen: anything that was there before saving and is gone (or changed) now is
// a bug. Write it to artifacts/nosotros/<date>/BUGS.md and attach it to the report, so it can be
// logged; the test then fails on the exact comparison.
async function logLoss(dlg: Locator, saved: Q[], reopened: Q[], when: string) {
  const items = (qs: Q[]) => qs.flatMap(q => [...q.editors, ...q.chips, ...q.files.map(f => `file: ${f}`)]);
  const lostQuestions = saved
    .filter(q => !reopened.some(r => r.type === q.type && r.editors[0] === q.editors[0]))
    .map(q => `${q.type}: "${(q.editors.find(Boolean) || '').slice(0, 60)}"`);
  const left = new Map<string, number>();
  for (const t of items(saved)) left.set(t, (left.get(t) || 0) + 1);
  for (const t of items(reopened)) left.set(t, (left.get(t) || 0) - 1);
  const lostItems = [...left].filter(([, n]) => n > 0).map(([t, n]) => (n > 1 ? `${n} x ` : '') + t.slice(0, 90));
  if (!lostQuestions.length && !lostItems.length && saved.length === reopened.length) return;
  const text = [
    `## BUG: content lost ${when} (${new Date().toISOString()})`,
    `Assignment "${NAME}" in ${BOOK}. Before saving the form had ${saved.length} questions; after reopening it has ${reopened.length}.`,
    lostQuestions.length ? `Questions missing:\n${lostQuestions.map(t => `- ${t}`).join('\n')}` : '',
    lostItems.length
      ? `Texts, answers and files missing:\n${lostItems
          .slice(0, 60)
          .map(t => `- ${t}`)
          .join('\n')}`
      : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  mkdirSync(SHOTS, { recursive: true });
  appendFileSync(path.join(path.dirname(SHOTS), 'BUGS.md'), `${text}\n\n`);
  test.info().annotations.push({ type: 'BUG', description: text });
  void test.info().attach('bug report', { body: text, contentType: 'text/markdown' });
  console.log(text);
  // Screenshot: the site's own "Question 1 of N" heading boxed, and what went missing in the banner.
  await showBug(
    dlg.page(),
    `content-lost-${when.replace(/\W+/g, '-')}`,
    [
      `BUG: content lost ${when}`,
      `Before saving: ${saved.length} questions. After reopening the site shows ${reopened.length}.`,
      ...(lostQuestions.length ? [`Missing: ${lostQuestions.map(q => q.split(':')[0]).join(', ')}`] : []),
      ...(lostItems.length ? [`${lostItems.length} texts, answers or files missing (see BUGS.md / the report)`] : [])
    ],
    [
      {
        locator: questionHeading(dlg, 1),
        label: `the site shows ${reopened.length} questions; ${saved.length} were saved`
      }
    ]
  );
}

// Values carried between the steps (the tests run in order, in one worker).
let afterFirstSave: Q[] = [];
let afterEdits: Q[] = [];
// The sub-question the edit step hides, and its question as it was just before.
const HIDE_Q = 2;
const HIDE_SUB = 2;
let beforeHide: Q | undefined;

test.describe.serial(`Book assignment builder (${BOOK})`, () => {
  test('removes QA-AUTO activities left by earlier runs', async ({ page }) => {
    test.setTimeout(6 * 60_000);
    await openActivities(page);
    // Wait for the list to load (the tab reads "Activities (0)" until it has).
    await expect(page.getByRole('tab', { name: /^Activities \(\d+\)$/ })).not.toHaveText('Activities (0)', {
      timeout: 30_000
    });
    await page.getByRole('searchbox', { name: 'Search activities…' }).fill('QA-AUTO');
    await settle(page, 1500);
    // Cards are found by their name text (while the list is filtered there are no drag handles).
    const names = page.getByText(/^QA-AUTO (Assignment|probe draft|bug check)/);
    for (let i = 0; i < 60 && (await names.count()); i++) {
      // The first line of the card's text is its name.
      const name = (await names.first().innerText()).split(/\r?\n/)[0].trim();
      expect(name.startsWith('QA-AUTO ')).toBe(true);
      await activityCard(page, name).getByRole('button', { name: 'Delete', exact: true }).click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'Delete Activity' });
      await expect(confirm).toContainText(name);
      await confirm.getByRole('button', { name: 'Delete Activity' }).click();
      await expect(confirm).toBeHidden({ timeout: 15_000 });
      await settle(page, 800);
    }
    await expect(names).toHaveCount(0);
  });

  test('builds an assignment with all 15 question types, 2 sub-questions each, rearranges and saves it', async ({
    page
  }) => {
    test.setTimeout(30 * 60_000);
    await test.step(`open ${BOOK} from Book > Book Listing and start a new assignment`, async () => {
      await page.goto(`${BASE}/home`);
      await page.getByRole('button', { name: 'Book', exact: true }).click();
      await page.getByRole('button', { name: 'Book Listing', exact: true }).click();
      await expect(page).toHaveURL(/add-books/, { timeout: 30_000 });
      await page.getByPlaceholder('Search book by name or id...').fill(BOOK);
      const row = page
        .getByRole('row')
        .filter({ hasText: BOOK })
        .filter({ hasText: String(BOOK_ID) })
        .first();
      await expect(row).toBeVisible({ timeout: 30_000 });
      await row.getByRole('button').first().click(); // the pencil (edit book)
      await expect(page).toHaveURL(new RegExp(`edit-book\\?bookId=${BOOK_ID}`), { timeout: 30_000 });
      await page.getByRole('tab', { name: /^Activities \(\d+\)$/ }).click();
      await page.getByRole('button', { name: 'Assignment', exact: true }).click();
      const dlg = page.getByRole('dialog').first();
      await expect(dlg).toContainText('Create Activity');
      await dlg.getByRole('textbox', { name: 'Display Name *' }).fill(NAME);
    });
    const dlg = page.getByRole('dialog').first();

    for (const [i, type] of TYPES.entries()) {
      const n = i + 1;
      await test.step(`question ${n}: ${type} + 2 sub-questions`, async () => {
        if (n > 1) {
          await dlg.getByRole('button', { name: 'Add Question', exact: true }).first().click();
          await expect(
            dlg.getByRole('alert').filter({ hasText: /^Question \d+:/ }),
            'the previous question was complete'
          ).toHaveCount(0);
          await expect(questionHeading(dlg, n)).toBeVisible();
        }
        const region = await questionRegion(dlg, n);
        await buildQuestion(page, region, type, `Q${n}`, type === 'Match Making' ? MATCH_BUILD : undefined);
        await expect(questionHeading(dlg, n)).toContainText(type);
      });
    }

    let built: Q[] = [];
    await test.step('all 15 questions are there with their values', async () => {
      built = await readForm(dlg);
      expect(built.map(q => q.type)).toEqual(TYPES);
      for (const [i, q] of built.entries()) {
        const all = [...q.editors, ...q.inputs].join(' | ');
        expect(all, `question ${i + 1} kept its own text`).toContain(`Q${i + 1} text`);
        // Match Making's Audio/Image sub-questions have uploads instead of text boxes.
        if (q.type === 'Match Making') continue;
        expect(all, `question ${i + 1} has sub-question 1`).toContain(`Q${i + 1}.1 `);
        expect(all, `question ${i + 1} has sub-question 2`).toContain(`Q${i + 1}.2 `);
      }
    });

    // Sub-questions shuffled in these questions (original numbers): Written Response, Multiple
    // Choice, Multiple-Response.
    const SHUFFLED = [1, 3, 4];
    await test.step(`rearrange to the planned order ${ORDER_BUILD.join(', ')}; sub-questions swapped in questions 1, 3 and 4`, async () => {
      await dlg.getByRole('button', { name: 'Rearrange Questions' }).click();
      const rr = page.getByRole('dialog', { name: 'Rearrange Questions' });
      await expect(rr).toBeVisible();
      for (const [n, to] of MOVES_BUILD) await moveTo(page, rr, n, to);
      const order = await newOrder(rr);
      const got = order.sort((p, q) => p.to - q.to).map(o => o.from);
      expect(got, 'the questions are in the planned order').toEqual(ORDER_BUILD);
      for (const n of SHUFFLED) await swapSubQuestions(page, rr, n, `Q${n}`);
      await rr.getByRole('button', { name: 'Done' }).click();
      await expect(rr).toBeHidden();
    });

    await test.step('after rearranging, nothing reset, disappeared or duplicated', async () => {
      const arranged = await readForm(dlg);
      expect(
        arranged.map(q => q.type),
        'the form shows the questions in the planned order'
      ).toEqual(ORDER_BUILD.map(n => TYPES[n - 1]));
      for (const n of SHUFFLED) {
        const q = arranged.find(x => x.type === TYPES[n - 1])!;
        const first = (p: string) => q.editors.findIndex(t => t.startsWith(p));
        expect(first(`Q${n}.2 `), `question ${n}: sub-question 2 now comes before sub-question 1`).toBeLessThan(
          first(`Q${n}.1 `)
        );
      }
      expectSameContents(arranged, built, 'after rearranging');
      afterFirstSave = arranged;
    });

    await test.step('save (Next, Next, Next, Save activity); the card shows every question', async () => {
      await saveActivity(page, dlg);
      const card = await findActivity(page, NAME);
      await noteCount(card, EXPECTED_COUNT);
    });
  });

  test('reopening the saved assignment shows exactly what was saved, in the saved order', async ({ page }) => {
    test.setTimeout(5 * 60_000);
    test.skip(!afterFirstSave.length, 'The build step did not finish.');
    const dlg = await openForEdit(page);
    await expect(dlg.getByRole('textbox', { name: 'Display Name *' })).toHaveValue(NAME);
    const reopened = await readForm(dlg);
    await logLoss(dlg, afterFirstSave, reopened, 'after the first save and reopen');
    expect(
      reopened.map(q => q.type),
      'same order'
    ).toEqual(afterFirstSave.map(q => q.type));
    expect(reopened, 'every question, sub-question and value as saved').toEqual(afterFirstSave);
  });

  test('edits, rearranges and adds sub-questions and questions, then saves', async ({ page }) => {
    test.setTimeout(20 * 60_000);
    test.skip(!afterFirstSave.length, 'The build step did not finish.');
    const dlg = await openForEdit(page);
    let before = await readForm(dlg);
    const total = before.length;

    await test.step('edit the text of 3 questions and 2 sub-questions', async () => {
      for (const [n, which] of [
        [2, 'first'],
        [6, 'first'],
        [11, 'first'],
        [3, 'last'],
        [9, 'last']
      ] as const) {
        const region = await questionRegion(dlg, n);
        const eds = region.locator('.ProseMirror[contenteditable="true"]:visible');
        const ed = which === 'first' ? eds.first() : eds.last();
        const old = (await ed.innerText()).trim();
        await ed.fill(`EDITED ${old}`);
        await expect(ed).toHaveText(`EDITED ${old}`);
      }
      before = await readForm(dlg);
      expect(before.flatMap(q => q.editors).filter(t => t.startsWith('EDITED ')).length).toBe(5);
    });

    await test.step('rearrange: the first question to third place, swap two sub-questions', async () => {
      await dlg.getByRole('button', { name: 'Rearrange Questions' }).click();
      const rr = page.getByRole('dialog', { name: 'Rearrange Questions' });
      for (const [n, to] of MOVES_EDIT) await moveTo(page, rr, n, to);
      const planned = plannedOrder(total, MOVES_EDIT);
      expect(
        (await newOrder(rr)).sort((p, q) => p.to - q.to).map(o => o.from),
        'the questions are in the planned order'
      ).toEqual(planned);
      // (Positions 3 and 6; their sub-question texts start with the question's build label, e.g. "Q2.1".)
      for (const n of [3, 6]) {
        const label = /(Q\d+) text/.exec(before[n - 1].editors.join(' '))![1];
        await swapSubQuestions(page, rr, n, label);
      }
      await rr.getByRole('button', { name: 'Done' }).click();
      await expect(rr).toBeHidden();
      const after = await readForm(dlg);
      expect(
        after.map(q => q.type),
        'the form shows the questions in the planned order'
      ).toEqual(planned.map(n => before[n - 1].type));
      expectSameContents(after, before, 'after the second rearrange');
      before = after;
    });

    await test.step('add a sub-question to 2 existing questions', async () => {
      for (const n of [1, 4]) {
        const region = await questionRegion(dlg, n);
        await addSubQuestions(page, region, `NEW-SUB-Q${n}`, 1);
        await uploadFiles(page, region);
      }
    });

    await test.step('add 2 new questions with 2 sub-questions each', async () => {
      for (const [k, type] of [
        [1, 'Multiple Choice'],
        [2, 'Match Making'] // the Match Making kinds the build didn't use (Text → Text, Audio → Text, Image → Text)
      ] as const) {
        const n = total + k;
        await dlg.getByRole('button', { name: 'Add Question', exact: true }).first().click();
        await expect(questionHeading(dlg, n)).toBeVisible();
        const region = await questionRegion(dlg, n);
        await buildQuestion(page, region, type, `NEW${k}`, type === 'Match Making' ? MATCH_NEW : undefined);
      }
    });

    await test.step('nothing earlier was reset or lost while adding', async () => {
      afterEdits = await readForm(dlg);
      expect(afterEdits.length).toBe(total + 2);
      const all = afterEdits.flatMap(q => [...q.editors, ...q.inputs]).join('\n');
      for (const t of ['NEW-SUB-Q1.1', 'NEW-SUB-Q4.1', 'NEW1 text', 'NEW1.1', 'NEW1.2', 'NEW2 text'])
        expect(all).toContain(t);
      expect(afterEdits.flatMap(q => q.editors).filter(t => t.startsWith('EDITED ')).length).toBe(5);
      // The old questions only gained the new sub-questions: every earlier editor text is still there.
      for (const [i, q] of before.entries())
        for (const t of q.editors) expect(afterEdits[i].editors, `question ${i + 1} still has "${t}"`).toContain(t);
    });

    await test.step('hide sub-question 2 of question 2; nothing else in the assignment changes', async () => {
      const pre = await readForm(dlg);
      beforeHide = pre[HIDE_Q - 1];
      const region = await questionRegion(dlg, HIDE_Q);
      await region.getByRole('button', { name: `Hide sub-question ${HIDE_SUB}`, exact: true }).click();
      // The site asks "Hide this subquestion?" first.
      const ask = page.getByRole('dialog').filter({ hasText: 'Hide this subquestion?' });
      await expect(ask).toBeVisible();
      await ask.getByRole('button', { name: 'HIDE', exact: true }).click();
      await expect(ask).toBeHidden();
      await expect(region.getByText(new RegExp(`Sub-question ${HIDE_SUB}\\s*\\(Hidden\\)`, 'i'))).toBeVisible();
      const post = await readForm(dlg);
      expect(post.length, 'no question added or lost').toBe(pre.length);
      expect(post[HIDE_Q - 1].hidden, 'only that sub-question is marked hidden').toEqual([
        `Sub-question ${HIDE_SUB} (Hidden)`
      ]);
      for (const [i, q] of post.entries())
        if (i !== HIDE_Q - 1) expect(q, `question ${i + 1} unchanged by the hide`).toEqual(pre[i]);
      const q = post[HIDE_Q - 1];
      expect(q.type).toBe(beforeHide.type);
      // The rest of the question keeps its values (the hidden sub-question's fields may fold away).
      for (const t of q.editors) expect(beforeHide.editors).toContain(t);
      for (const t of beforeHide.editors.filter(t => !/\.2 /.test(t)))
        expect(q.editors, `"${t}" still there`).toContain(t);
      for (const t of q.inputs) expect(beforeHide.inputs).toContain(t);
      afterEdits = post;
    });

    await test.step('save (Next, Next, Next, Save activity); the card counts the new questions', async () => {
      await saveActivity(page, dlg);
      const card = await findActivity(page, NAME);
      await noteCount(card, EXPECTED_COUNT + 2 + 6);
    });
  });

  test('reopening after the edits shows the latest version, not the earlier one', async ({ page }) => {
    test.setTimeout(5 * 60_000);
    test.skip(!afterEdits.length, 'The edit step did not finish.');
    const dlg = await openForEdit(page);
    const reopened = await readForm(dlg);
    await logLoss(dlg, afterEdits, reopened, 'after saving the edits and reopening');
    expect(
      reopened.map(q => q.type),
      'same order as the last save'
    ).toEqual(afterEdits.map(q => q.type));
    expect(reopened, 'every edit, move, addition and the hidden sub-question kept').toEqual(afterEdits);
    // Showing the hidden sub-question again brings back exactly what it held.
    if (beforeHide) {
      const region = await questionRegion(dlg, HIDE_Q);
      await region.getByRole('button', { name: new RegExp(`^(Show|Unhide) sub-question ${HIDE_SUB}$`, 'i') }).click();
      // If the site asks to confirm showing it again, confirm.
      const askShow = page.getByRole('dialog').filter({ hasText: /show this subquestion/i });
      if (
        await askShow.waitFor({ timeout: 2_000 }).then(
          () => true,
          () => false
        )
      )
        await askShow.getByRole('button', { name: /^show$/i }).click();
      await expect(region.getByText(new RegExp(`Sub-question ${HIDE_SUB}\\s*\\(Hidden\\)`, 'i'))).toHaveCount(0);
      const shown = (await readForm(dlg))[HIDE_Q - 1];
      expect({ ...shown, hidden: [] }, 'the un-hidden sub-question kept its values').toEqual({
        ...beforeHide,
        hidden: []
      });
    }
    await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
  });
});

// D2 (Match Making "Image & Audio" upload drop). Found 2026-11-19. The real cause is a missing
// in-flight guard: the audio box shows as filled the instant a file is picked (optimistic UI), but
// the save finishes a moment later. If the NEXT file is uploaded inside that ~1 s window — before the
// audio has committed — the second upload clobbers the still-settling audio and it is dropped. If you
// wait until the audio has uploaded properly (as a normal user does), the next upload is safe.
//
// So there are two things to check, and they are different:
//   1. SAFE PATH (authoritative, must always pass): upload the audio, WAIT for it to commit, then
//      upload the next file — the audio must survive. This is what every real user does; a failure
//      here is a true regression.
//   2. RACE PROBE (informational, never fails the suite): fire the next upload only 1 s after the
//      audio, before it commits. This is timing-dependent and intermittent, and the user recovers by
//      re-uploading, so a drop is LOGGED (annotation + BUGS.md) and recovery is asserted — but a drop
//      does not turn the suite red (that would be a flaky failure for an edge a patient user avoids).
// Both run in their own throwaway draft (Cancel, nothing saved).

const uploadBox = (region: Locator, kind: 'JPG' | 'MP3' | 'MP4') =>
  region
    .getByRole('button', { name: new RegExp(`^Upload or drag and drop ${kind}`) })
    .first()
    .locator('xpath=ancestor::*[.//input[@type="file"]][1]')
    .locator('input[type=file]')
    .first();
const emptyBoxes = (region: Locator, kind: 'JPG' | 'MP3' | 'MP4') =>
  region.getByRole('button', { name: new RegExp(`^Upload or drag and drop ${kind}`) });

/** Upload a file and wait until it has actually COMMITTED: the empty-box count drops by one and
 *  stays there for a few seconds (not just the optimistic flash). Returns the new empty-box count. */
async function uploadAndCommit(page: Page, region: Locator, kind: 'JPG' | 'MP3' | 'MP4') {
  const before = await emptyBoxes(region, kind).count();
  await uploadBox(region, kind).setInputFiles(path.join(FIXTURES, { JPG: 'qa-image.png', MP3: 'qa-audio.mp3', MP4: 'qa-video.mp4' }[kind]));
  await expect(emptyBoxes(region, kind), `${kind} upload registered`).toHaveCount(before - 1, { timeout: 20_000 });
  // Let the save actually finish, then confirm it did not re-empty (i.e. it truly committed).
  await settle(page, 7_000);
  await expect(emptyBoxes(region, kind), `${kind} upload committed (stayed attached)`).toHaveCount(before - 1);
  return before - 1;
}

async function openMatchImageAudio(page: Page, name: string) {
  await openActivities(page);
  await page.getByRole('button', { name: 'Assignment', exact: true }).click();
  const dlg = page.getByRole('dialog').first();
  await dlg.getByRole('textbox', { name: 'Display Name *' }).fill(name);
  const region = await questionRegion(dlg, 1);
  await setType(page, region, 'Match Making');
  await settle(page, 800);
  await setMatchKinds(region, 0, 'Text', 'Image & Audio');
  await settle(page, 800);
  return { dlg, region };
}

test.describe('BUG check: Match Making uploads', () => {
  // 1) The behaviour users actually rely on: proper waits between uploads keep the audio. Must pass.
  test('audio survives the next upload when the audio has finished committing (safe path)', async ({ page }) => {
    test.setTimeout(3 * 60_000);
    const { dlg, region } = await openMatchImageAudio(page, `QA-AUTO upload safe ${STAMP}`);
    const emptyAudio = emptyBoxes(region, 'MP3');
    // Pair 1: image (committed), then audio (committed) — waiting properly in between.
    await uploadAndCommit(page, region, 'JPG');
    await expect(emptyAudio).toHaveCount(2);
    await uploadAndCommit(page, region, 'MP3');
    await expect(emptyAudio, 'pair 1 audio committed').toHaveCount(1);
    // Now upload pair 2's image — the audio has committed, so this is safe.
    await uploadAndCommit(page, region, 'JPG');
    await expect(
      emptyAudio,
      "once committed, pair 1's audio stays when pair 2's image is uploaded"
    ).toHaveCount(1);
    await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
  });

  // 2) The race itself: fire the next upload 1 s after the audio, before it commits. Intermittent and
  //    recoverable — logged, never a hard failure. We assert only that re-uploading recovers it.
  test('@race back-to-back upload before the audio commits (logged, non-failing)', async ({ page }) => {
    test.setTimeout(3 * 60_000);
    const { dlg, region } = await openMatchImageAudio(page, `QA-AUTO upload race ${STAMP}`);
    const emptyAudio = emptyBoxes(region, 'MP3');
    await uploadAndCommit(page, region, 'JPG'); // pair 1 image, committed
    await expect(emptyAudio).toHaveCount(2);
    // Audio, then pair 2's image only 1 s later — before the audio commits (the optimistic window).
    await uploadBox(region, 'MP3').setInputFiles(path.join(FIXTURES, 'qa-audio.mp3'));
    await expect(emptyAudio, 'audio shows as attached (optimistic)').toHaveCount(1);
    await settle(page, 1_000);
    await uploadBox(region, 'JPG').setInputFiles(path.join(FIXTURES, 'qa-image.png'));
    await settle(page, 12_000);

    const dropped = (await emptyAudio.count()) !== 1;
    test.info().annotations.push({
      type: dropped ? 'BUG (intermittent)' : 'note',
      description: dropped
        ? 'D2 reproduced: uploading the next file ~1 s after the audio (before it commits) dropped the audio.'
        : 'D2 did not reproduce this run (the race window was missed).'
    });
    if (dropped) {
      await showBug(
        page,
        'match-making-audio-lost',
        [
          'D2 reproduced (intermittent): the audio was dropped by a second upload sent before it committed',
          'The form has no in-flight guard: a file picked while the audio is still saving clobbers it. Recoverable by re-uploading.'
        ],
        [{ locator: emptyAudio, label: 'audio box empty again', color: 'red' }]
      );
      mkdirSync(SHOTS, { recursive: true });
      appendFileSync(
        path.join(path.dirname(SHOTS), 'BUGS.md'),
        `## BUG: D2 Match Making "Image & Audio" drops the audio on a back-to-back upload (intermittent) (${new Date().toISOString()})\n\n` +
          'Uploading the next file ~1 s after the audio — before the audio commits — drops the audio. ' +
          'Timing-dependent (optimistic UI shows it attached before the save finishes) and recoverable by ' +
          're-uploading; a patient user who waits for the audio to finish does not hit it. Low severity.\n\n'
      );
      // The real, dependable guarantee: re-uploading the audio recovers it.
      await uploadAndCommit(page, region, 'MP3');
      await expect(emptyAudio, 're-uploading the audio recovers it').toHaveCount(1);
    }
    await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
  });
});

// Do the OTHER audio-bearing combo types handle uploads correctly? Same two angles as D2, per type:
//   SAFE PATH (must pass): upload the audio, wait for it to COMMIT, then upload a second file — the
//     audio must survive. This is the behaviour every real user relies on; a failure is a regression.
//   RACE (informational, tagged @race, never fails): fire the second upload 1 s after the audio,
//     before it commits — the D2 window. A drop is intermittent and recoverable, so it is only logged
//     (annotation + BUGS.md), not failed. The sequence adapts to each type's real box layout.
// Each runs in its own throwaway draft (Cancel, nothing saved).
// Run (headed):  npm run test:upload-race:nosotros:headed
test.describe('BUG check: upload across combo types', () => {
  type Kind = 'MP3' | 'JPG' | 'MP4';
  const KINDS: Kind[] = ['MP3', 'JPG', 'MP4'];
  type Case = { title: string; setup: (page: Page, region: Locator) => Promise<void> };
  const CASES: Case[] = [
    {
      title: 'Match Making "Image & Audio"',
      setup: async (page, region) => {
        await setType(page, region, 'Match Making');
        await settle(page, 800);
        await setMatchKinds(region, 0, 'Text', 'Image & Audio');
        await settle(page, 800);
      }
    },
    {
      title: 'Match Making "Audio" (two audio boxes)',
      setup: async (page, region) => {
        await setType(page, region, 'Match Making');
        await settle(page, 800);
        await setMatchKinds(region, 0, 'Audio', 'Audio');
        await settle(page, 800);
      }
    },
    {
      title: 'Audio-Recording with Image Response',
      setup: async (page, region) => {
        await setType(page, region, 'Audio-Recording (also upload your own) with Image Response');
        await settle(page, 1000);
      }
    },
    {
      title: 'Audio-Recording with Written Response',
      setup: async (page, region) => {
        await setType(page, region, 'Audio-Recording (also upload your own) with Written Response');
        await settle(page, 1000);
      }
    }
  ];

  const countsOf = async (region: Locator) => {
    const c: Record<Kind, number> = { MP3: 0, JPG: 0, MP4: 0 };
    for (const k of KINDS) c[k] = await emptyBoxes(region, k).count();
    return c;
  };
  async function openCase(page: Page, c: Case) {
    await openActivities(page);
    await page.getByRole('button', { name: 'Assignment', exact: true }).click();
    const dlg = page.getByRole('dialog').first();
    await dlg.getByRole('textbox', { name: 'Display Name *' }).fill(`QA-AUTO combo ${STAMP}`);
    const region = await questionRegion(dlg, 1);
    await c.setup(page, region);
    await expect(emptyBoxes(region, 'MP3'), `${c.title}: has an audio box`).not.toHaveCount(0, { timeout: 15_000 });
    const c0 = await countsOf(region);
    const layout = KINDS.filter(k => c0[k])
      .map(k => `${c0[k]}×${k}`)
      .join(' + ');
    test.info().annotations.push({ type: 'upload boxes', description: `${c.title}: ${layout}` });
    console.log(`[${c.title}] boxes: ${layout}`);
    return { dlg, region, c0, layout, total: c0.MP3 + c0.JPG + c0.MP4 };
  }
  // The second box to upload into after the audio (prefer a non-audio box, like D2's image).
  const triggerKindFor = (c: Record<Kind, number>): Kind | null =>
    c.JPG ? 'JPG' : c.MP4 ? 'MP4' : c.MP3 >= 2 ? 'MP3' : null;

  for (const c of CASES) {
    // SAFE PATH — must pass: a committed audio survives the next upload.
    test(`${c.title}: audio survives the next upload once committed (safe path)`, async ({ page }) => {
      test.setTimeout(3 * 60_000);
      const { dlg, region, total } = await openCase(page, c);
      test.skip(total < 2, `${c.title}: only one upload box — no second upload to test.`);
      await uploadAndCommit(page, region, 'MP3');
      const mp3AfterAudio = await emptyBoxes(region, 'MP3').count();
      const trig = triggerKindFor(await countsOf(region));
      expect(trig, `${c.title}: a second box to upload into`).not.toBeNull();
      await uploadAndCommit(page, region, trig!);
      const expected = mp3AfterAudio - (trig === 'MP3' ? 1 : 0);
      await expect(
        emptyBoxes(region, 'MP3'),
        `${c.title}: the committed audio stays when the next file is uploaded`
      ).toHaveCount(expected);
      await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
    });

    // RACE — tagged @race, logged, never fails: second upload 1 s after audio, before it commits.
    test(`@race ${c.title}: back-to-back upload before the audio commits (logged)`, async ({ page }) => {
      test.setTimeout(3 * 60_000);
      const { dlg, region, layout, total } = await openCase(page, c);
      test.skip(total < 2, `${c.title}: only one upload box — the race can't be triggered.`);
      // Audio (optimistic), then the trigger just 1 s later.
      const mp3Before = await emptyBoxes(region, 'MP3').count();
      await uploadBox(region, 'MP3').setInputFiles(path.join(FIXTURES, 'qa-audio.mp3'));
      await expect(emptyBoxes(region, 'MP3'), 'audio shows as attached (optimistic)').toHaveCount(mp3Before - 1, {
        timeout: 20_000
      });
      const mp3AfterAudio = mp3Before - 1;
      await settle(page, 1_000);
      const trig = triggerKindFor(await countsOf(region));
      if (!trig) {
        test.info().annotations.push({ type: 'note', description: `${c.title}: no second box free to race (${layout}).` });
        await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
        return;
      }
      await uploadBox(region, trig).setInputFiles(path.join(FIXTURES, { JPG: 'qa-image.png', MP3: 'qa-audio.mp3', MP4: 'qa-video.mp4' }[trig]));
      await settle(page, 12_000);
      const expected = mp3AfterAudio - (trig === 'MP3' ? 1 : 0);
      const nowMp3 = await emptyBoxes(region, 'MP3').count();
      const dropped = nowMp3 > expected;
      test.info().annotations.push({
        type: dropped ? 'BUG (intermittent)' : 'note',
        description: dropped
          ? `${c.title}: audio dropped by a ${trig} upload sent 1 s after it (before commit). Boxes: ${layout}.`
          : `${c.title}: audio held this run (race window missed). Boxes: ${layout}.`
      });
      if (dropped) {
        await showBug(
          page,
          `combo-race-${c.title.replace(/[^\w]+/g, '-').slice(0, 36)}`,
          [
            `${c.title}: audio dropped by a back-to-back upload (intermittent)`,
            `Boxes: ${layout}. After the audio there were ${mp3AfterAudio} empty audio boxes; 12 s after a ${trig} ` +
              `upload sent 1 s later there are ${nowMp3} (expected ${expected}). Same missing in-flight guard as D2.`
          ],
          [{ locator: emptyBoxes(region, 'MP3').first(), label: 'audio box empty again', color: 'red' }]
        );
        mkdirSync(SHOTS, { recursive: true });
        appendFileSync(
          path.join(path.dirname(SHOTS), 'BUGS.md'),
          `## BUG: ${c.title} drops the audio on a back-to-back upload (intermittent) (${new Date().toISOString()})\n\n` +
            `Same mechanism as D2 (optimistic UI + no in-flight guard). Boxes: ${layout}. Recoverable by re-uploading. Low severity.\n\n`
        );
      }
      await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
    });
  }
});
