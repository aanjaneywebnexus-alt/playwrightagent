import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { resolveCredentials, siteLogin } from '../../src/site/login.js';

// Nosotros SuperAdmin workflow: the Home dashboard and the Data Browser (user management).
//
// What it changes on the site (approved): each run creates ONE demo district named
// "QA-AUTO District <date-time>" with a school in it, edits it, deactivates and re-activates it,
// and leaves it deactivated at the end (the site has no delete). Real districts, schools and users
// are only read: no edits, password changes, blocking or deactivating. "Login as Teacher" opens the
// teacher account from the admin side without changing it.
//
// Needs the "superadmin" account in .env: SITE_USERNAME_SUPERADMIN / SITE_PASSWORD_SUPERADMIN.
// Run:   npm run test:nosotros            (headless)
//        npm run test:nosotros:headed     (watch it: a maximised window the page fits, at human pace)
// A screenshot of every test is saved to artifacts/nosotros/<date>/ and shown in the HTML report
// (npx playwright show-report).
//
// How the site fits together (as the Data Browser shows it):
//   District -> Schools -> Teachers -> Classes -> Students (+ Parents, District Admins)
// The teacher account in .env (SITE_USERNAME, "Test Two") belongs to district "ABC", school
// "ABC SCHOOL wsd fdcv ed"; the teacher tests follow that chain from the admin side.

const BASE = 'https://dev.nosotrosonline.com';
const DISTRICT = process.env.NOSOTROS_TEST_DISTRICT || 'ABC';
const SCHOOL = process.env.NOSOTROS_TEST_SCHOOL || 'ABC SCHOOL wsd fdcv ed';
const TEACHER = process.env.NOSOTROS_TEST_TEACHER || 'Test Two';
const TEACHER_CLASS = process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3';

const account = resolveCredentials(BASE, { account: 'superadmin' });
const SHOTS = path.resolve('artifacts/nosotros', new Date().toISOString().slice(0, 10));
// The test district made by this run (date + time, so runs never clash).
const STAMP = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const QA_DISTRICT = `QA-AUTO District ${STAMP}`;
const QA_SCHOOL = `QA-AUTO School ${STAMP}`;

// The site keeps its login in the tab's sessionStorage (no cookies), so a saved storageState
// doesn't carry it. Log in once, keep that tab's sessionStorage, and copy it into each test's page
// before the site's scripts run, like duplicating a logged-in browser tab.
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

// Page size comes from the project: 1920x1080 headless; in watch mode it fits the real window.
test.use({ screenshot: 'on' });
// Full flows on a slow site (create, confirm, search, details): more than the default 45 s each.
test.describe.configure({ timeout: 120_000 });

test.beforeAll(async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once, in desktop-chromium.');
  test.skip(!account, 'Needs SITE_USERNAME_SUPERADMIN and SITE_PASSWORD_SUPERADMIN in .env.');
  const context = await browser.newContext();
  const page = await context.newPage();
  const r = await siteLogin(page, BASE, account!);
  if (!r.ok) throw new Error(`SuperAdmin login failed: ${r.message}`);
  session = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
  if (!session['OweAuth.accessToken']) throw new Error('Logged in, but the site stored no OweAuth.accessToken.');
  await context.close();
});

// A named screenshot of how every test ended, pass or fail.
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

/** "Active (379)" -> 379, for the tab whose whole name matches `label`. */
async function tabCount(page: Page, label: RegExp): Promise<number> {
  const tab = page.getByRole('tab', { name: label });
  await expect(tab).toBeVisible();
  const m = /\((\d+)\)\s*$/.exec((await tab.textContent()) ?? '');
  return m ? Number(m[1]) : NaN;
}
const ACTIVE = /^Active \(\d+\)$/;
const INACTIVE = /^Inactive \(\d+\)$/;
const DEMO = /^Demo \(\d+\)$/;

/** Active + Inactive + Demo must equal All (the three states a record can be in). */
async function expectStatusCountsAddUp(page: Page, all: RegExp) {
  const read = () =>
    Promise.all([tabCount(page, ACTIVE), tabCount(page, INACTIVE), tabCount(page, DEMO), tabCount(page, all)]);
  // The counts load one by one; give them a moment to agree, then check with the numbers in the message.
  await expect
    .poll(async () => {
      const [a, i, d, t] = await read();
      return a + i + d === t;
    })
    .toBe(true)
    .catch(() => {});
  const [a, i, d, t] = await read();
  expect(a + i + d, `Active ${a} + Inactive ${i} + Demo ${d} should equal All (${t})`).toBe(t);
  return { active: a, inactive: i, demo: d, all: t };
}

async function expectColumns(page: Page, names: (string | RegExp)[]) {
  for (const name of names) await expect(page.getByRole('columnheader', { name }).first()).toBeVisible();
}

/** The small box holding a dashboard figure: e.g. "Districts 628 Total Districts". */
const kpi = (page: Page, caption: string): Locator => page.getByText(caption, { exact: true }).locator('xpath=..');

/** An unlabeled form input that follows its caption, e.g. "District Name*". */
const field = (page: Page, caption: string) =>
  page.getByText(caption, { exact: true }).locator('xpath=following::input[1]');

async function openDataBrowser(page: Page, tab = 'Districts') {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true');
  await settle(page);
}

/** The Districts list filtered to one name, optionally on a status tab. */
async function findDistrict(page: Page, name: string, status?: RegExp) {
  await openDataBrowser(page, 'Districts');
  const ALL = /^All Districts \(\d+\)$/;
  const unfiltered = await tabCount(page, ALL);
  await page.getByRole('textbox', { name: 'Search district by name...' }).fill(name);
  // The search filters after a short pause: wait for the list to change, and for every district
  // left to match (a unique name leaves 0 or 1).
  await expect.poll(() => tabCount(page, ALL), { timeout: 15_000 }).toBeLessThan(unfiltered);
  await settle(page);
  if (status) {
    await page.getByRole('tab', { name: status }).click();
    await settle(page);
  }
}

/** Whether something (e.g. a confirmation dialog) shows up within a few seconds. */
const appears = (locator: Locator, timeout = 5_000) =>
  locator.waitFor({ state: 'visible', timeout }).then(
    () => true,
    () => false
  );

async function districtAction(page: Page, item: string) {
  await page.getByRole('button', { name: 'District actions' }).first().click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** Turn on the first book group in a district/school form (a district needs at least one). */
async function enableFirstBookGroup(page: Page) {
  await page.getByRole('checkbox', { name: 'Enable Group' }).first().check({ force: true });
}

/** Pick a district in the header's "Select district" box (the Schools/Teachers tabs follow it). */
async function selectDistrict(page: Page, name: string) {
  const box = page.getByRole('combobox', { name: 'Select district' });
  await box.click();
  await box.fill(name);
  await page
    .getByRole('option', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
    .first()
    .click();
  await expect(box).toHaveValue(name);
  await settle(page);
}

// ---- Home ---------------------------------------------------------------------------------------

test.describe('Home', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 20_000 });
  });

  test('Dashboard: side menu and a figure for every total', async ({ page }) => {
    await expect(page.getByText('Track performance and program usage across your organization.')).toBeVisible();
    for (const item of ['Home', 'Data Browser', 'Quotes', 'Standards Manager', 'Overall Report', 'Usage', 'Support'])
      await expect(page.getByRole('button', { name: item, exact: true })).toBeVisible();
    for (const caption of [
      'Total Districts',
      'Total Schools',
      'Total Teachers',
      'Total Students',
      'Total Submitted',
      'Active Classes'
    ])
      // e.g. "628", "4,999", "191.9k", "1.3M"
      await expect(kpi(page, caption), `${caption} shows a number`).toContainText(/\d[\d.,]*\s*[kKM]?/);
  });

  test('Academic Year can be switched and switched back', async ({ page }) => {
    const year = page.getByRole('combobox').first();
    // Empty until the years have loaded.
    await expect(year).toHaveText(/^\s*\d{4}-\d{4}\s*$/, { timeout: 20_000 });
    const original = (await year.textContent())!.trim();
    await year.click();
    const names = (await page.getByRole('option').allTextContents()).map(t => t.trim());
    expect(names, 'the current year is one of the choices').toContain(original);
    const other = names.find(n => n !== original);
    test.skip(!other, 'Only one academic year to choose from.');
    await page.getByRole('option', { name: other!, exact: true }).click();
    await expect(year).toHaveText(other!);
    await settle(page);
    await expect(kpi(page, 'Total Districts')).toContainText(/\d/);
    await year.click();
    await page.getByRole('option', { name: original, exact: true }).click();
    await expect(year).toHaveText(original);
  });

  test('Download gives a report file', async ({ page }) => {
    const download = page.waitForEvent('download', { timeout: 30_000 }).catch(() => null);
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    const file = await download;
    expect(
      file,
      'No file was downloaded within 30 s. (Seen while writing this test: the page fetches the logo from d3jvj25r66nbrf.cloudfront.net for the report, the browser blocks it with a CORS error, and the download silently never happens.)'
    ).not.toBeNull();
    const saved = path.join(SHOTS, `download-${file!.suggestedFilename()}`);
    await file!.saveAs(saved);
    expect((await import('node:fs')).statSync(saved).size, 'the downloaded file is not empty').toBeGreaterThan(0);
  });

  test('Panels: Support Tickets, Request Videos, District Expiry, Inappropriate Words', async ({ page }) => {
    for (const h of ['Support Tickets', 'Request Videos', 'District Expiry', 'Inappropriate Words'])
      await expect(page.getByRole('heading', { name: h, level: 2 })).toBeVisible();
    for (const t of ['Pending', 'Today', 'Demo Account', 'Real Account']) {
      await page.getByRole('tab', { name: t, exact: true }).click();
      await expect(page.getByRole('tab', { name: t, exact: true })).toHaveAttribute('aria-selected', 'true');
    }
  });

  test('District Expiry: "N days left" matches each expiry date', async ({ page }) => {
    const panel = page
      .getByRole('heading', { name: 'District Expiry', level: 2 })
      .locator('xpath=ancestor::*[contains(., "left") or contains(., "No ")][1]');
    await expect(panel).toBeVisible();
    await settle(page);
    const text = (await panel.innerText()).replace(/\s+/g, ' ');
    const entries = [...text.matchAll(/(\d{4}-\d{2}-\d{2}) (\d+) days? left/g)];
    test.skip(!entries.length, 'No districts are about to expire right now.');
    const today = new Date(new Date().toISOString().slice(0, 10)).getTime();
    for (const [, date, left] of entries) {
      const expected = Math.round((new Date(date).getTime() - today) / 86_400_000);
      // A day either way for time zones.
      expect(
        Math.abs(Number(left) - expected),
        `${date}: shows ${left} days left, expected about ${expected}`
      ).toBeLessThanOrEqual(1);
    }
  });

  test('"View all support tickets" opens the Support page', async ({ page }) => {
    await page.getByRole('button', { name: 'View all support tickets' }).click();
    await expect(page).toHaveURL(/\/user-reported-issues/);
    await expect(page.getByRole('heading', { name: 'Support', level: 1 })).toBeVisible();
  });
});

// ---- Data Browser (reading) ----------------------------------------------------------------------

test.describe('Data Browser', () => {
  test('opens on User Management with every tab', async ({ page }) => {
    await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Data Browser', exact: true }).click();
    await expect(page).toHaveURL(/\/data-browser/);
    await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Select district' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Search users, schools, or districts...' })).toBeVisible();
    for (const t of [
      'Districts',
      'Schools',
      'Teachers',
      'Students',
      'Parents',
      'District Admins',
      'Classes',
      'Recorded Trainings'
    ])
      await expect(page.getByRole('tab', { name: t, exact: true })).toBeVisible();
  });

  test('Districts: columns, counts add up, row actions', async ({ page }) => {
    await openDataBrowser(page, 'Districts');
    await expectColumns(page, [
      /^District Name/,
      'Schools',
      'Teachers',
      'Students',
      'Licenses',
      'Licenses Used',
      'Licenses Available',
      'License Overused',
      'Integration',
      'Action'
    ]);
    expect((await expectStatusCountsAddUp(page, /^All Districts \(\d+\)$/)).all).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'District actions' }).first().click();
    for (const item of ['View Details', 'Edit Profile', 'Deactivate District', 'Block Access'])
      await expect(page.getByRole('menuitem', { name: item })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('Districts: search narrows the list to matching names, Clear Filters restores it', async ({ page }) => {
    await openDataBrowser(page, 'Districts');
    const all = await tabCount(page, ACTIVE);
    const search = page.getByRole('textbox', { name: 'Search district by name...' });
    await search.fill(DISTRICT);
    await expect.poll(() => tabCount(page, ACTIVE), { message: 'fewer districts after searching' }).toBeLessThan(all);
    await expect(page.getByRole('button', { name: DISTRICT, exact: true }).first()).toBeVisible();
    const names = (
      await page
        .getByRole('button', { name: /^View schools for / })
        .evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? ''))
    ).map(n => n.replace(/^View schools for /, ''));
    for (const n of names) expect(n.toLowerCase(), `"${n}" matches "${DISTRICT}"`).toContain(DISTRICT.toLowerCase());
    await page.getByRole('button', { name: 'Clear Filters' }).click();
    await expect(search).toHaveValue('');
    await expect.poll(() => tabCount(page, ACTIVE)).toBe(all);
  });

  const TABS: { tab: string; all: RegExp; search: string; columns: string[]; add?: string }[] = [
    {
      tab: 'Schools',
      all: /^All Schools \(\d+\)$/,
      search: 'Search school by name...',
      columns: ['School Name', 'District', 'Licenses Used', 'Students', 'Teachers', 'Integration', 'Action'],
      add: 'Add School'
    },
    {
      tab: 'Teachers',
      all: /^All Teachers \(\d+\)$/,
      search: 'Search teacher by name...',
      columns: ['School Name', 'First Name', 'Last Name', 'Classes', 'Password', 'Status', 'Action']
    },
    {
      tab: 'Students',
      all: /^All Students \(\d+\)$/,
      search: 'Search student by name or username...',
      columns: [
        'School Name',
        'First Name',
        'Last Name',
        'Classes',
        'Primary Class',
        'Primary Teacher',
        'Status',
        'Action'
      ]
    },
    {
      tab: 'Parents',
      all: /^All Parents \(\d+\)$/,
      search: 'Search parent by name, username, or linked student...',
      columns: ['School Name', 'First Name', 'Last Name', 'Parent of', 'Status', 'Action'],
      add: 'Add Parent'
    },
    {
      tab: 'District Admins',
      all: /^All District Admins \(\d+\)$/,
      search: 'Search district admin by name...',
      columns: ['First Name', 'Last Name', 'Username', 'Role', 'School Access', 'Status', 'Action']
    },
    {
      tab: 'Classes',
      all: /^All Classes \(\d+\)$/,
      search: 'Search class by name, school, code, or teacher...',
      columns: ['School Name', 'Class Name', 'Code', 'Primary Teacher', 'Students']
    }
  ];
  for (const t of TABS)
    test(`${t.tab}: columns, search box and counts add up`, async ({ page }) => {
      await openDataBrowser(page, t.tab);
      await expect(page.getByRole('textbox', { name: t.search })).toBeVisible();
      await expectColumns(page, t.columns);
      await expectStatusCountsAddUp(page, t.all);
      if (t.add) await expect(page.getByRole('button', { name: t.add })).toBeVisible();
    });

  test('Recorded Trainings: video library', async ({ page }) => {
    await openDataBrowser(page, 'Recorded Trainings');
    await expect(page.getByRole('heading', { name: 'Recorded Trainings', level: 1 })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Search videos...' })).toBeVisible();
    await expect(page.getByText(/^\d+ videos?$/)).toBeVisible();
  });
});

// ---- Creating, editing and deactivating a district (changes data) ---------------------------------

/**
 * Opens Create District with DEMO switched on, and returns a submit function. With DEMO on, a form
 * the site accepts stops at the "Save with DEMO" confirmation, where submit() cancels: so these
 * validation checks can never save a district. submit() returns the error shown, or null if the
 * form was accepted (and cancelled).
 */
async function openCreateDistrictSafely(page: Page, { waitForForm = true } = {}) {
  await page.goto(`${BASE}/data-browser/add-district`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Create District', level: 1 })).toBeVisible({ timeout: 20_000 });
  // Normally wait for the whole form (book groups load last); the bug check doesn't.
  if (waitForForm) await settle(page);
  await page.getByRole('checkbox', { name: 'DEMO' }).check({ force: true });
  await expect(page.getByRole('checkbox', { name: 'DEMO' })).toBeChecked();
  const create = page.getByRole('button', { name: 'Create District' }).last();
  const alert = page.getByRole('alert');
  const confirm = page.getByRole('dialog').filter({ hasText: 'Save with DEMO' });
  return async (): Promise<string | null> => {
    await create.click();
    await expect(alert.or(confirm).first()).toBeVisible();
    if (await confirm.isVisible()) {
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await expect(confirm).toBeHidden();
      return null;
    }
    const text = (await alert.first().innerText()).trim();
    await alert
      .first()
      .getByRole('button', { name: 'Close' })
      .click()
      .catch(() => {});
    return text;
  };
}

// A known site bug, checked on its own so it doesn't stop the district tests below.
test('BUG check: Create District refuses a district without any book group', async ({ page }) => {
  await openDataBrowser(page, 'Districts');
  const before = await tabCount(page, /^All Districts \(\d+\)$/);
  // Like a quick user: submit as soon as the form shows, before the book group list has loaded.
  const submit = await openCreateDistrictSafely(page, { waitForForm: false });
  await field(page, 'District Name*').fill(`QA-AUTO District ${STAMP} (never saved)`);
  await field(page, 'Licenses*').fill('5');
  const result = await submit();
  await openDataBrowser(page, 'Districts');
  expect(await tabCount(page, /^All Districts \(\d+\)$/), 'the check itself saved nothing').toBe(before);
  expect(
    result ?? 'the form was ACCEPTED (stopped at the DEMO confirmation and cancelled by the test)',
    'BUG (seen 2026-11-17): an empty form says "At least one book group must be enabled", but with a name and licences filled in, and Create clicked before the book group list has loaded, a district with no book group is accepted and saved.'
  ).toContain('At least one book group must be enabled.');
});

// The title stays fixed: Playwright matches tests by title between processes, and the name has the time in it.
test.describe.serial('Test district (QA-AUTO District <date-time>)', () => {
  let districtsBefore = NaN;

  test('Create District refuses an incomplete form and creates nothing', async ({ page }) => {
    await openDataBrowser(page, 'Districts');
    districtsBefore = await tabCount(page, /^All Districts \(\d+\)$/);
    const submit = await openCreateDistrictSafely(page);
    // Completely empty: refused (which rule it reports first varies).
    expect(await submit(), 'an empty form is refused').toMatch(
      /At least one book group must be enabled|Please complete required fields/
    );
    // A book group and licences, but no name.
    await field(page, 'Licenses*').fill('5');
    await enableFirstBookGroup(page);
    expect(await submit(), 'a district without a name is refused').toMatch(
      /District name is required|Please complete required fields: District name/
    );
    await expect(page).toHaveURL(/\/add-district/);
    await openDataBrowser(page, 'Districts');
    expect(await tabCount(page, /^All Districts \(\d+\)$/), 'no district was created').toBe(districtsBefore);
  });

  test('Create a demo district: it is listed with the values entered', async ({ page }) => {
    await page.goto(`${BASE}/data-browser/add-district`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Create District', level: 1 })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('checkbox', { name: 'DEMO' }).check({ force: true });
    await field(page, 'District Name*').fill(QA_DISTRICT);
    await field(page, 'Licenses*').fill('5');
    // End date 12/31/2027. The date box drops month and day typed before a year is in, so the
    // year goes first (the second date box on the form is End Date; the first is Start Date).
    const endDate = page.getByRole('group').nth(1);
    for (const [part, value] of [
      ['Year', '2027'],
      ['Month', '12'],
      ['Day', '31']
    ] as const) {
      await endDate.getByRole('spinbutton', { name: part }).click();
      await page.keyboard.type(value);
    }
    await expect(endDate).toContainText(/12\s*\/\s*31\s*\/\s*2027/);
    await enableFirstBookGroup(page);
    await page.getByRole('button', { name: 'Create District' }).click();

    // Demo districts ask for confirmation, showing what will be saved.
    const confirm = page.getByRole('dialog');
    await expect(confirm.getByRole('heading', { name: 'Save with DEMO' })).toBeVisible();
    await expect(confirm.getByRole('textbox').first()).toHaveValue(QA_DISTRICT);
    await expect(confirm.getByRole('textbox').last()).toHaveValue(/2027-12-31/);
    await confirm.getByRole('button', { name: 'Create District' }).click();
    await expect(page).toHaveURL(/\/data-browser(\?|$)/, { timeout: 20_000 });

    await findDistrict(page, QA_DISTRICT, DEMO);
    expect(await tabCount(page, DEMO), 'the new district is listed under Demo').toBe(1);
    await expect(page.getByRole('button', { name: `${QA_DISTRICT} (Demo)` })).toBeVisible();
    await expect(page.getByText(/^Created on \w+ \d+, \d{4} by /)).toBeVisible();

    await districtAction(page, 'View Details');
    const details = page.getByRole('region', { name: 'User information' });
    await expect(page.getByRole('heading', { name: QA_DISTRICT, level: 2 })).toBeVisible();
    // The panel's text runs label and value together: "Licenses5Licenses available5Schools0..."
    await expect(details).toContainText(/Licenses\s*5(?!\d)/);
    await expect(details).toContainText(/Licenses available\s*5(?!\d)/);
    await expect(details).toContainText(/End Date\s*31 Dec 2027/);
    await expect(details).toContainText(/Schools\s*0(?!\d)/);
    await page.getByRole('button', { name: 'Close' }).first().click();

    await openDataBrowser(page, 'Districts');
    expect(await tabCount(page, /^All Districts \(\d+\)$/), 'All Districts went up by one').toBe(districtsBefore + 1);
  });

  test('Edit the district: the new licence count is saved and shown', async ({ page }) => {
    await findDistrict(page, QA_DISTRICT, DEMO);
    await districtAction(page, 'Edit Profile');
    await expect(page.getByRole('heading', { name: 'Edit District', level: 1 })).toBeVisible();
    await expect(field(page, 'District Name*')).toHaveValue(QA_DISTRICT);
    const licenses = field(page, 'Licenses*');
    await expect(licenses).toHaveValue('5');
    // Typed like a person: the site's number box ignores a value pasted in with fill().
    await licenses.click();
    await licenses.press('Control+A');
    await licenses.pressSequentially('6');
    await expect(licenses).toHaveValue('6');
    await page.getByRole('contentinfo').getByRole('button', { name: 'Save', exact: true }).click();
    // A demo district asks to confirm ("Save with DEMO", showing what will be saved).
    const confirm = page.getByRole('dialog').filter({ hasText: 'Save with DEMO' });
    if (await appears(confirm)) {
      await expect(confirm.getByRole('textbox').first()).toHaveValue(QA_DISTRICT);
      await confirm.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(confirm).toBeHidden({ timeout: 20_000 });
    }
    await settle(page);

    await findDistrict(page, QA_DISTRICT, DEMO);
    await districtAction(page, 'View Details');
    const details = page.getByRole('region', { name: 'User information' });
    await expect(details).toContainText(/Licenses\s*6(?!\d)/);
    await expect(details).toContainText(/Licenses available\s*6(?!\d)/);
  });

  // To add next: Add a school to the district; Deactivate the district, then activate it again.

  // Whatever happened above, leave the test district deactivated (the site can't delete it).
  test.afterAll(async ({ browser }) => {
    if (!account) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    await withSession(page);
    try {
      // Under Demo normally, under Active if it was ever saved without DEMO.
      for (const status of [DEMO, ACTIVE]) {
        await findDistrict(page, QA_DISTRICT, status);
        if ((await tabCount(page, status)) !== 1) continue;
        await districtAction(page, 'Deactivate District');
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByRole('textbox').first()).toHaveValue(QA_DISTRICT);
        await dialog.getByRole('button', { name: 'Deactivate District' }).click();
        await expect.poll(() => tabCount(page, status)).toBe(0);
      }
    } catch {
      // Nothing to clean up (it was never created) or the site is down; the next run uses a new name.
    } finally {
      await context.close();
    }
  });
});

// ---- SuperAdmin <-> teacher ------------------------------------------------------------------------

test.describe('SuperAdmin and the teacher account', () => {
  async function teacherRow(page: Page) {
    await findDistrict(page, DISTRICT);
    await page.getByRole('button', { name: `View teachers for ${DISTRICT}`, exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Teachers', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('combobox', { name: 'Select district' })).toHaveValue(DISTRICT);
    await page.getByRole('textbox', { name: 'Search teacher by name...' }).fill(TEACHER.split(' ').pop()!);
    await settle(page);
    const row = page
      .getByRole('row')
      .filter({ hasText: SCHOOL })
      .filter({ hasText: TEACHER.split(' ')[0] })
      .first();
    await expect(row, `${TEACHER} listed at ${SCHOOL}`).toBeVisible();
    return row;
  }

  test(`District "${DISTRICT}" lists ${TEACHER} at ${SCHOOL}, with "${TEACHER_CLASS}" among the classes`, async ({
    page
  }) => {
    const row = await teacherRow(page);
    await expect(row).toContainText('Enabled');
    await page.getByRole('button', { name: `View classes for ${TEACHER}`, exact: true }).click();
    await settle(page);
    await expect(page.getByText(TEACHER_CLASS).first(), `${TEACHER_CLASS} listed for ${TEACHER}`).toBeVisible();
  });

  test(`Login as Teacher opens ${TEACHER}'s own home with the same classes`, async ({ page, context }, testInfo) => {
    const row = await teacherRow(page);
    await row.getByRole('button', { name: 'Teacher actions' }).click();
    const tab = context.waitForEvent('page');
    await page.getByRole('menuitem', { name: 'Login as Teacher' }).click();
    const teacher = await tab;
    await teacher.waitForURL(/\/teacher\/home/, { timeout: 30_000 });
    const user = teacher.getByRole('button', { name: 'User menu' });
    await expect(user).toContainText(TEACHER);
    await expect(user).toContainText(SCHOOL);
    await expect(teacher.getByRole('article').filter({ hasText: TEACHER_CLASS })).toBeVisible();
    await testInfo.attach('teacher view', { body: await teacher.screenshot(), contentType: 'image/png' });
    await teacher.screenshot({ path: path.join(SHOTS, 'Login-as-Teacher-teacher-tab.png') }).catch(() => {});
    await teacher.close();
  });
});
