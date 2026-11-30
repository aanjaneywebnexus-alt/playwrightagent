import { expect, type Page } from '@playwright/test';
import {
  api,
  apiArray,
  apiLogin,
  apiUnwrap,
  BASE,
  credsFor,
  daContext,
  logBug,
  nosotrosTest,
  settle,
  type ApiSession,
  type DaIds
} from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMOS for the four findings that previously had no visual walkthrough. For showing people.
// Run so you can watch:  npm run test:finding-demos:nosotros:headed  (or one with -g "<title words>").
//
//   L2  A bad id makes an endpoint spill raw Postgres internals (code 22P02, "invalid input syntax
//       for type uuid: <reflected input>"), while /users/:id answers the same bad id cleanly.
//   L3  The class-assign endpoint answers a STUDENT 200 ("draft saved") instead of 403 (it does not
//       actually assign, but a student should be refused outright).
//   M4  A District Admin is correctly scoped out of another district's USER list (403) yet can read
//       that district's ORG record (200); its account-expiry call also 500s instead of 403.
//   L6  The "Edit Student" Grade list offers a value the form itself rejects ("Grade must be between
//       1 and 12"), so a validly-saved student cannot be re-saved until the grade is changed.
//
// FAIL-ON-VULN: evidence (captions, panels, screenshots, BUGS.md) is saved first, then each test
// FAILS while the bug is live and turns green once it is fixed. Read-only: L3 deletes the throwaway
// activity it creates; L6 never saves the form.

const { test } = nosotrosTest('superadmin', 'finding-demos');
test.describe.configure({ mode: 'default', timeout: 240_000 });
test.use({ trace: 'off', video: 'off', viewport: { width: 1500, height: 900 } });

const BEAT = 2300;
const DISTRICT = 'ABC';
const DB_INTERNALS =
  /22P02|42703|invalid input syntax|prisma|prismaclient|queryfailed|relation "|\/node_modules\/|\bat Object\.|Database schema is missing|ECONNREFUSED|does not exist for type/i;

const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const field = (b: unknown, k: string) => String((b as Record<string, unknown>)?.[k] ?? '');

// =====================================================================================================
// L2. Bad input leaks raw database internals (information disclosure)
// =====================================================================================================

test('DEMO L2: a bad id makes an endpoint spill raw Postgres internals', async ({ page }) => {
  const shots = makeShots('l2-db-internals-leak');
  const student = await apiLogin('student');
  const BAD = 'not-a-uuid';
  const INJECT = "1' OR '1'='1";
  const districtPath = (id: string) => `/organizations/districts/${encodeURIComponent(id)}?source=2`;

  await page.goto(`${BASE}/home`);
  await settle(page, 1500);
  await caption(page, 'L2 · 1', 'An endpoint that takes an id in the URL. We pass it a value that is not a UUID.');
  await panel(
    page,
    `As a low-privilege STUDENT:<br><code>GET /api/organizations/districts/<b>${esc(BAD)}</b>?source=2</code>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'setup');

  const bad = await api('GET', districtPath(BAD), student);
  const badBody = JSON.stringify(bad.body);
  const badLeaks = DB_INTERNALS.test(badBody);
  await caption(
    page,
    'L2 · 2',
    `It answers HTTP ${bad.status} — and the body hands back the database error verbatim.`,
    badLeaks ? 'bad' : 'good'
  );
  await panel(
    page,
    `<div style="font:700 15px system-ui;margin-bottom:6px">GET /api/organizations/districts/${esc(BAD)} → ${bad.status}</div>` +
      `<pre style="margin:0;white-space:pre-wrap;color:#b00020;max-height:200px;overflow:auto">${esc(
        JSON.stringify({ message: field(bad.body, 'message'), code: field(bad.body, 'code'), detail: field(bad.body, 'detail') }, null, 1)
      )}</pre>` +
      `<div style="margin-top:8px">${verdict(!badLeaks, bad.status)} — ` +
      `${badLeaks ? 'leaks the Postgres error code and reflects our input back as a cast error.' : 'no internals exposed.'}</div>`,
    badLeaks ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 800);
  await shots.shot(page, 'bad id leaks db error');

  // An injection-shaped id gets the same treatment (reflected in the DB error).
  const inj = await api('GET', districtPath(INJECT), student);
  const injLeaks = DB_INTERNALS.test(JSON.stringify(inj.body));
  // The reference endpoint that does it right.
  const clean = await api('GET', `/users/${BAD}`, student);
  const cleanLeaks = DB_INTERNALS.test(JSON.stringify(clean.body));
  await caption(
    page,
    'L2 · 3',
    'Same for an injection-shaped id. For contrast, /users/:id handles the same bad id cleanly.',
    injLeaks ? 'bad' : 'good'
  );
  await panel(
    page,
    `<b>Injection id</b> (<code>${esc(INJECT)}</code>) → ${inj.status} ` +
      `${injLeaks ? '<span style="color:#b00020;font-weight:700">same DB leak ❌</span>' : 'no leak'}<br>` +
      `<b>Reference</b> <code>GET /api/users/${esc(BAD)}</code> → ${clean.status} — ` +
      `"${esc(field(clean.body, 'message').slice(0, 60))}" ` +
      `<span style="color:#0a7d33;font-weight:700">(clean, no internals ✅)</span><br>` +
      `<span style="color:#555">The districts endpoint should answer the same sanitised way — it is the only one that leaks.</span>`,
    injLeaks ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, 'injection same leak, users clean');

  if (badLeaks || injLeaks)
    logBug(
      'API: organizations/districts/:id leaks raw DB internals on a bad id',
      `GET /api/organizations/districts/${BAD} as a student returned ${bad.status} with database internals ` +
        `(message="${field(bad.body, 'message')}" code="${field(bad.body, 'code')}"). An injection-shaped id leaks the same ` +
        `(${inj.status}). /users/:id answers the same bad id cleanly (${clean.status}), proving the correct pattern.`
    );
  await shots.strip(page);

  // FAIL-ON-VULN: no raw DB error / Postgres code / reflected cast error in these bodies.
  expect.soft(badLeaks, 'districts/:id (bad id) must not expose database internals').toBe(false);
  expect.soft(injLeaks, 'districts/:id (injection id) must not expose database internals').toBe(false);
  expect.soft(cleanLeaks, 'the reference endpoint /users/:id stays clean').toBe(false);
});

// =====================================================================================================
// L3. The class-assign endpoint accepts a student (200) instead of refusing (403)
// =====================================================================================================

test('DEMO L3: the assign endpoint answers a STUDENT 200 instead of 403', async ({ page }) => {
  const shots = makeShots('l3-assign-accepts-student');
  const teacher = await apiLogin('teacher');
  const student = await apiLogin('student');

  // The teacher's class id.
  const classesRaw = apiUnwrap((await api('GET', `/users/${teacher.userId}/classes?view=list`, teacher)).body);
  const classes = apiArray(classesRaw);
  const cls = classes.find(c => /Spanish Art - 3/.test(String(c.name ?? c.className ?? c.title ?? ''))) ?? classes[0];
  const classId = String(cls?.id ?? cls?.classId ?? cls?.class_id ?? '');
  expect(classId, "found the teacher's class id").toBeTruthy();

  await page.goto(`${BASE}/home`);
  await settle(page, 1500);
  await caption(page, 'L3 · 1', 'The teacher makes a throwaway draft activity. Then a STUDENT tries to assign it to the class.');
  await panel(
    page,
    `A student is not staff and must not assign work.<br>` +
      `<code>POST /api/activities/{id}/class-assignments</code> as the <b>student</b>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'setup');

  // Teacher creates the disposable activity.
  const name = `QA-AUTO assign-demo ${Date.now()}`;
  const created = await api('POST', '/activities/book-assignment', teacher, {
    bookId: 32,
    pageId: 1,
    status: 'draft',
    isAi: false,
    is_ai: false,
    createdBy: teacher.userId,
    created_by: teacher.userId,
    configAssignment: {},
    activityDetails: { displayName: name, name, language: 'Spanish' },
    questions: [{ type: 'Written Response', instruction: 'x', question: 'y', subQuestions: [] }]
  });
  expect([200, 201], `teacher created the activity (got ${created.status})`).toContain(created.status);
  const id = field(created.body.data ?? created.body, 'id') || field(created.body.data ?? created.body, 'activityId');
  expect(id, 'the new activity has an id').toBeTruthy();

  try {
    const assign = await api('POST', `/activities/${id}/class-assignments`, student, {
      classId,
      activityId: id,
      displayName: name,
      classIds: [classId],
      scheduleAt: new Date().toISOString(),
      dueDate: new Date(Date.now() + 86_400_000).toISOString()
    });
    const refused = assign.status === 403;
    await caption(
      page,
      'L3 · 2',
      `The student's assign call answers HTTP ${assign.status}${refused ? '' : ' — not the 403 a student should get'}.`,
      refused ? 'good' : 'bad'
    );
    await panel(
      page,
      `<b>Student → POST .../class-assignments</b> ${verdict(refused, assign.status)}<br>` +
        `Response: "${esc(field(assign.body, 'message').slice(0, 70) || JSON.stringify(assign.body).slice(0, 70))}"`,
      refused ? '#0a7d33' : '#b00020'
    );
    await page.waitForTimeout(BEAT + 800);
    await shots.shot(page, 'student assign returns 200');

    // The saving grace: it does NOT actually put the activity on the class.
    const assigned = await api('GET', `/activities/assigned/teacher?classId=${classId}&timezone=UTC`, teacher);
    const onClass = JSON.stringify(assigned.body).includes(name);
    await caption(
      page,
      'L3 · 3',
      `The activity is NOT actually on the class — so no privilege escalation, but the 200 is still wrong.`,
      onClass ? 'bad' : 'good'
    );
    await panel(
      page,
      `Is the student's activity on the teacher's class list? ` +
        `<b style="color:${onClass ? '#b00020' : '#0a7d33'}">${onClass ? 'YES ❌ (escalation!)' : 'NO ✅ (stays a draft)'}</b><br>` +
        `<span style="color:#555">The write is ignored, but the endpoint should answer 403, not 200 "draft saved" — ` +
        `an inconsistent authorization response that invites deeper probing.</span>`,
      onClass ? '#b00020' : '#0a7d33'
    );
    await page.waitForTimeout(BEAT + 600);
    await shots.shot(page, 'activity not on class');

    if (assign.status === 200)
      logBug(
        'API: the assign endpoint accepts a student (200) instead of refusing (403)',
        `POST /api/activities/{id}/class-assignments as the student returned ${assign.status}. It does NOT assign the ` +
          `activity (it stays a draft, not on the class list), so no escalation — but a student should get 403, not 200.`
      );
    await shots.strip(page);

    // FAIL-ON-VULN (soft): the student must be refused with 403; and it must never actually assign.
    expect.soft(onClass, "a student's assign call must never put the activity on the class").toBe(false);
    expect.soft(assign.status, 'the assign endpoint must refuse a student with 403').toBe(403);
  } finally {
    const cleanup = await api('DELETE', `/activities/book-assignment/${id}`, teacher);
    expect([200, 204, 404], `teacher cleaned up the activity (got ${cleanup.status})`).toContain(cleanup.status);
  }
});

// =====================================================================================================
// M4. A District Admin can read another district's org record (and account-expiry 500s)
// =====================================================================================================

test("DEMO M4: a District Admin can read another district's org record", async ({ page }) => {
  const shots = makeShots('m4-da-cross-district-org');
  const ctx: { da: ApiSession; admin: ApiSession; ids: DaIds } = await daContext();

  await page.goto(`${BASE}/home`);
  await settle(page, 1500);
  await caption(page, 'M4 · 1', 'The ABC District Admin is scoped to its own district. We test that scope on another district.');
  await panel(
    page,
    `Two separate districts. Does the DA stay inside its own?<br>` +
      `<code>GET /api/organizations/districts/&lt;other&gt;</code> and its user list, as the DA`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'setup');

  const own = await api('GET', `/organizations/districts/${ctx.ids.orgId}?source=2`, ctx.da);
  const otherUsers = await api(
    'GET',
    `/users?org_id=${ctx.ids.otherOrg}&source=2&role=teacher&page=1&page_size=5`,
    ctx.da
  );
  const other = await api('GET', `/organizations/districts/${ctx.ids.otherOrg}?source=2`, ctx.da);
  const usersBlocked = otherUsers.status === 403 || otherUsers.status === 404;
  const orgLeaks = other.status >= 200 && other.status < 300;
  const otherName = field(apiUnwrap(other.body), 'display_name') || field(apiUnwrap(other.body), 'displayName');

  await caption(
    page,
    'M4 · 2',
    `Good news first: the DA cannot list the other district's USERS (HTTP ${otherUsers.status}).`,
    usersBlocked ? 'good' : 'bad'
  );
  await panel(
    page,
    `<b>Own district</b> → ${own.status} (expected)<br>` +
      `<b>Other district's user list</b> → ${verdict(usersBlocked, otherUsers.status)} — user data is correctly scoped.`,
    usersBlocked ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 700);
  await shots.shot(page, 'user list correctly blocked');

  await caption(
    page,
    'M4 · 3',
    `But the other district's ORG record itself is readable — HTTP ${other.status}.`,
    orgLeaks ? 'bad' : 'good'
  );
  await panel(
    page,
    `<b>Other district's org record</b> → ${verdict(!orgLeaks, other.status)}<br>` +
      `${orgLeaks ? `It returns the record for <b>"${esc(otherName || ctx.ids.otherOrg)}"</b> — a district the ABC admin has no business reading.` : 'correctly scoped.'}` +
      `<br><span style="color:#555">Same role, same scope rule — enforced on the user list, missing on the org record.</span>`,
    orgLeaks ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 700);
  await shots.shot(page, 'org record leaks across districts');

  // Bonus: the account-expiry widget 500s for a DA instead of a clean 403.
  const expiry = await api('GET', '/admin-dashboard/account-expiry', ctx.da);
  const admExpiry = await api('GET', '/admin-dashboard/account-expiry', ctx.admin);
  const expiry500 = expiry.status >= 500;
  await caption(
    page,
    'M4 · 4',
    `Related: a DA call the role can't use answers ${expiry.status} (server error), not a clean 403.`,
    expiry500 ? 'bad' : 'good'
  );
  await panel(
    page,
    `<code>GET /api/admin-dashboard/account-expiry</code><br>` +
      `<b>District Admin</b> → ${expiry.status} ${expiry500 ? '<span style="color:#b00020;font-weight:700">server error ❌</span>' : ''} · ` +
      `<b>SuperAdmin</b> → ${admExpiry.status}<br>` +
      `<span style="color:#555">A role without access should get 403, never a 5xx.</span>`,
    expiry500 ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, 'account-expiry 500 for da');

  if (orgLeaks)
    logBug(
      "DA API: a District Admin can read another district's org record",
      `GET /api/organizations/districts/{otherOrg} as the ABC District Admin returned ${other.status}. The user list ` +
        `is correctly scoped (${otherUsers.status}), but the district org record is readable across districts.` +
        (expiry500 ? ` Also: /admin-dashboard/account-expiry returns ${expiry.status} (500) for the DA instead of 403.` : '')
    );
  await shots.strip(page);

  // FAIL-ON-VULN: another district's org record must not be readable; the sanity contrast must hold.
  expect.soft(orgLeaks, "another district's org record must not be readable (expected 403/404)").toBe(false);
  expect.soft(usersBlocked, "the DA must stay blocked from another district's user list (sanity)").toBe(true);
  expect.soft(expiry.status, 'account-expiry must not be a 5xx for a District Admin (expected 403)').toBeLessThan(500);
});

// =====================================================================================================
// L6. The Edit Student "Grade" list offers a value the form itself rejects
// =====================================================================================================

/** Open Data Browser, pick district ABC, Students > All, search a username, return its row. */
async function findStudentRow(page: Page, username: string) {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  const box = page.getByRole('combobox', { name: 'Select district' });
  await expect(async () => {
    if ((await box.inputValue()) === DISTRICT) return;
    await box.click();
    await box.fill('');
    await box.fill(DISTRICT);
    await page.getByRole('option', { name: DISTRICT, exact: true }).first().click({ timeout: 5_000 });
    await expect(box).toHaveValue(DISTRICT, { timeout: 3_000 });
  }, `district ${DISTRICT} picked`).toPass({ timeout: 45_000 });
  await page.getByRole('tab', { name: 'Students', exact: true }).click();
  await page.getByRole('tab', { name: /^All Students \(\d+\)$/ }).click();
  await page.getByPlaceholder('Search student by name or username...').fill(username);
  const rows = page.getByRole('row').filter({ has: page.getByRole('button', { name: /^(Enabled|Disabled)$/ }) });
  await expect(rows, `exactly one row for "${username}"`).toHaveCount(1, { timeout: 20_000 });
  return rows.first();
}

test('DEMO L6: the Edit Student Grade list offers a value the form rejects', async ({ page }) => {
  const shots = makeShots('l6-grade-list-invalid-option');
  const username = credsFor('student')!.username;
  const valid = (s: string) => /^(?:[1-9]|1[0-2])$/.test(s.trim());

  await caption(page, 'L6 · 1', `Open the student in Data Browser and start Edit Profile. No change will be saved.`);
  await page.waitForTimeout(600);
  const row = await findStudentRow(page, username);
  await shots.shot(page, 'student in data browser');
  await row.getByRole('button', { name: 'Student actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit Profile', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Edit Student', level: 1 })).toBeVisible({ timeout: 30_000 });
  await settle(page, 800);
  await shots.shot(page, 'edit student form');

  // Open the Grade list and read its options.
  const grade = page.getByRole('combobox', { name: 'Search grades…' });
  const current = (await grade.inputValue()).trim();
  await grade.click();
  const options = (await page.getByRole('option').allTextContents()).map(o => o.trim()).filter(Boolean);
  const invalid = options.filter(o => !valid(o));
  await caption(
    page,
    'L6 · 2',
    `The Grade list offers values the form will reject. Current saved grade: "${esc(current)}".`,
    invalid.length ? 'bad' : 'good'
  );
  await panel(
    page,
    `<b>Grade options offered:</b> ${esc(options.join(', ')) || '(none read)'}<br>` +
      `<b>Outside 1–12 (form rejects these):</b> ` +
      `<span style="color:${invalid.length ? '#b00020' : '#0a7d33'};font-weight:700">${esc(invalid.join(', ')) || 'none ✅'}</span>` +
      `${!valid(current) ? `<br><span style="color:#555">This student is already saved with "${esc(current)}", which the form no longer accepts.</span>` : ''}`,
    invalid.length ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 800);
  await shots.shot(page, 'grade list offers invalid values');

  // Prove the form rejects the saved state: close the list and try to Save without changing anything.
  await page.keyboard.press('Escape');
  await settle(page, 400);
  await page.getByRole('button', { name: 'Save Student' }).click();
  await settle(page, 1500);
  const stillOpen = await page
    .getByRole('heading', { name: 'Edit Student', level: 1 })
    .isVisible()
    .catch(() => false);
  const gradeError = await page
    .getByText(/Grade must be between 1 and 12|between 1 and 12/i)
    .first()
    .isVisible()
    .catch(() => false);
  await caption(
    page,
    'L6 · 3',
    stillOpen ? 'Save is refused — the form rejects the very grade its own list offered.' : 'The form saved.',
    stillOpen ? 'bad' : 'good'
  );
  await panel(
    page,
    `<b>Save a validly-saved student with no changes:</b> ` +
      `<span style="color:${stillOpen ? '#b00020' : '#0a7d33'};font-weight:700">${stillOpen ? 'REFUSED ❌' : 'saved ✅'}</span><br>` +
      `${gradeError ? `<span style="color:#b00020">"Grade must be between 1 and 12"</span> — ` : ''}` +
      `the Grade picker and the Grade validator disagree, so the record is stuck until an admin picks a 1–12 value.`,
    stillOpen ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 800);
  await shots.shot(page, 'save refused, grade validation');

  // Leave without saving — no data changed.
  await page
    .getByRole('button', { name: /^(Cancel|Close)$/ })
    .first()
    .click()
    .catch(() => {});

  if (invalid.length)
    logBug(
      'Edit Student: the Grade list offers a value the form rejects',
      `The Grade list offers ${JSON.stringify(options)}; values outside 1–12 (${JSON.stringify(invalid)}) fail with ` +
        `"Grade must be between 1 and 12". A student saved with such a grade (e.g. "${current}") cannot be re-saved until ` +
        `the grade is changed. The picker and the validator must agree.`
    );
  await shots.strip(page);

  // FAIL-ON-VULN (soft): the Grade list must only offer values the form accepts.
  expect.soft(invalid, 'the Grade list must offer only values the form accepts (1–12)').toEqual([]);
});
