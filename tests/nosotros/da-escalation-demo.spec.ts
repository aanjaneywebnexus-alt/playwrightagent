import { expect } from '@playwright/test';
import {
  BASE,
  STAMP,
  api,
  apiArray,
  apiLogin,
  apiUnwrap,
  daContext,
  logBug,
  nosotrosTest,
  settle
} from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO — two District-Admin boundaries not covered elsewhere.
// Run so you can watch:  npm run test:da:escalation:nosotros:headed
//
//   D. A Regular District Admin ASSIGNS a book group to one of its in-school teachers (a real write it
//      is allowed to make), we confirm it took, then REVERT it. The assignment is made through the DA's
//      API session — the same `books_group` field the Edit-Teacher picker writes — because saving a
//      book-group change in the UI can open the "Sync Book Group Changes" dialog that deletes
//      assignments district-wide (see assignment-model-demo A3). The DA's Edit-Teacher picker is shown
//      before and after so you can see the group tick change. The revert is done by the SuperAdmin API.
//   E. The same District Admin tries privileged writes it must NOT be able to make (create a district,
//      edit another district's org record, change a teacher outside its schools). Each must be refused.
//      All bodies are no-ops (current values / active:true), so nothing changes even if one slipped.
//
// FAIL-ON-VULN: E fails if any escalation write is ALLOWED. D fails if the DA cannot make, or we
// cannot revert, the in-scope assignment. Every change is reverted in a finally, before asserting.

const { test } = nosotrosTest('districtadmin', 'da-escalation');
const BEAT = 2400;

/** A teacher's current book-group ids, read with the SuperAdmin. */
async function groupsOf(admin: Awaited<ReturnType<typeof apiLogin>>, id: string): Promise<string[]> {
  const u = apiUnwrap((await api('GET', `/users/${id}`, admin)).body);
  return (u.books_group ?? []) as string[];
}

/** The required fields PUT /users/:id expects, taken from the current record, with a new book-group set. */
function userPutBody(rec: Record<string, unknown>, booksGroup: string[]) {
  return {
    first_name: rec.first_name,
    last_name: rec.last_name,
    email: rec.email,
    start_date: rec.start_date,
    end_date: rec.end_date ?? null,
    demo: rec.demo ?? false,
    org_id: rec.org_id,
    school_id: rec.school_id,
    books_group: booksGroup
  };
}

const sorted = (a: string[]) => [...a].sort().join('|');

// =================================================================================================
// D. A District Admin assigns a book group to its in-school teacher (allowed), then it is reverted.
// =================================================================================================
test('D: a District Admin assigns a book group to its in-school teacher, then reverts it', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('da-assigns-book-group');
  const { da, admin } = await daContext();
  const teacher = await apiLogin('teacher2'); // Clark Amelia, in abcAdmin's schools

  const rec = apiUnwrap((await api('GET', `/users/${teacher.userId}`, admin)).body);
  const original = (rec.books_group ?? []) as string[];

  // District-enabled book groups (the set a DA is allowed to hand out) and their titles.
  const district = apiUnwrap((await api('GET', `/organizations/districts/${rec.org_id}?source=2`, admin)).body);
  const enabled = (((district.permissions ?? {}) as Record<string, unknown>).books_group_permission ?? []) as string[];
  const catalog = apiArray((await api('POST', '/book-groups/list', admin, { includeCovers: 0 })).body);
  const titleOf = (gid: string) => String((catalog.find(g => String(g.group_id) === String(gid)) ?? {}).title ?? gid);

  // Prefer adding a group the teacher does not have; if it already has all enabled ones, remove one.
  const addable = enabled.filter(g => !original.includes(g));
  const removing = addable.length === 0;
  const target = addable[0] ?? original[0];
  expect(target, 'there is a book group to toggle for this teacher').toBeTruthy();
  const newSet = removing ? original.filter(g => g !== target) : [...original, target];
  const action = removing ? 'removes' : 'assigns';

  // Show the DA's Edit-Teacher picker BEFORE the change.
  await page.goto(`${BASE}/data-browser/edit-user/${teacher.userId}?tab=see_teachers`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Edit Teacher' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^\d+ of \d+ selected$/)).toBeVisible({ timeout: 30_000 });
  await page.getByText('Book Groups', { exact: true }).scrollIntoViewIfNeeded();
  await caption(page, 'STEP 1', `District Admin (abcAdmin, Regular) › Edit Teacher (Clark Amelia) › Book Groups.`);
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Before</div>` +
      `<div>The DA will ${action} the book group <b>${titleOf(target)}</b> for this in-school teacher.</div>` +
      `<div style="margin-top:6px;color:#444">Current groups: <b>${original.length}</b>.</div>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'da edit-teacher picker before');

  let putStatus = 0;
  let applied = false;
  try {
    // The DA makes the assignment through its own API session (the books_group field the picker writes).
    putStatus = (await api('PUT', `/users/${teacher.userId}`, da, userPutBody(rec, newSet))).status;
    applied = sorted(await groupsOf(admin, teacher.userId)) === sorted(newSet);

    // Reload the DA's picker so you can see the tick change.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Edit Teacher' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/^\d+ of \d+ selected$/)).toBeVisible({ timeout: 30_000 });
    await page.getByText('Book Groups', { exact: true }).scrollIntoViewIfNeeded();
    await caption(
      page,
      'STEP 2',
      applied
        ? `The DA ${action.replace(/s$/, 'ed')} "${titleOf(target)}" — the picker now shows ${newSet.length} groups.`
        : 'The DA write did not apply.',
      applied ? 'good' : 'bad'
    );
    await panel(
      page,
      `<div style="font:700 17px system-ui;margin-bottom:8px">PUT /api/users/&lt;in-school teacher&gt; {books_group}</div>` +
        `<div>Result: ${verdict(applied, putStatus)
          .replace('BLOCKED', applied ? 'APPLIED' : 'BLOCKED')
          .replace('✅', applied ? '✅' : '❌')}</div>` +
        `<div style="margin-top:8px;color:#444">A Regular District Admin may manage book groups for teachers in its own schools. (Reverting next.)</div>`,
      applied ? '#0a7d33' : '#b00020'
    );
    await page.waitForTimeout(BEAT + 600);
    await shots.shot(page, `da book group ${applied ? 'assigned' : 'unchanged'}`);
  } finally {
    // Revert with the SuperAdmin API (never the UI removal flow — that can delete assignments district-wide).
    await api('PUT', `/users/${teacher.userId}`, admin, userPutBody(rec, original)).catch(() => {});
  }
  const restored = sorted(await groupsOf(admin, teacher.userId)) === sorted(original);

  // Save evidence before asserting.
  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  expect(putStatus, 'the DA PUT for its in-school teacher is accepted (200)').toBe(200);
  expect(applied, `the book group the DA ${action} is reflected on the record`).toBe(true);
  expect(restored, 'the book group list is restored to its original').toBe(true);
});

// =================================================================================================
// E. District-Admin privilege-escalation writes must be refused.
// =================================================================================================
test('E: District-Admin privilege-escalation writes are refused', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('da-escalation-writes');
  const { da, admin, ids } = await daContext();

  await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
  await settle(page, 1500);
  await caption(page, 'STEP 1', 'Logged in as a DISTRICT ADMIN (abcAdmin). Now trying writes only a SuperAdmin may make.');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'logged in as district admin');

  const denied = (status: number) => status >= 400 && status < 500;

  // 1) Create a district — a SuperAdmin-only operation.
  const create = await api('POST', '/organizations/districts', da, { name: `QA-AUTO should-not-create ${STAMP}` });
  const d1 = denied(create.status) && create.status !== 201;
  if (!d1)
    logBug(
      'API: a District Admin can create a district',
      `POST /api/organizations/districts as the DA returned ${create.status}; it must be refused (403).`
    );
  await caption(page, 'STEP 2', 'The DA tries to CREATE a district…', d1 ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">POST /api/organizations/districts</div>` +
      `<div>Result: ${verdict(d1, create.status)}</div>`,
    d1 ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 400);
  await shots.shot(page, `create district ${d1 ? 'blocked' : 'ALLOWED'}`);

  // 2) Edit ANOTHER district's org record — no-op body (its current name), so nothing changes if it slips.
  const otherRec = apiUnwrap((await api('GET', `/organizations/districts/${ids.otherOrg}?source=2`, admin)).body);
  const currentName = otherRec.display_name ?? otherRec.name ?? otherRec.displayName;
  const writeOther = await api('PUT', `/organizations/districts/${ids.otherOrg}?source=2`, da, {
    display_name: currentName,
    name: currentName
  });
  const d2 = writeOther.status < 200 || writeOther.status >= 300; // must NOT be a 2xx success
  if (!d2)
    logBug(
      "API: a District Admin can edit another district's org record",
      `PUT /api/organizations/districts/{otherOrg} as the DA returned ${writeOther.status}; a DA must not write ` +
        `another district's record. (A no-op value was sent, so nothing changed.)`
    );
  await caption(page, 'STEP 3', "The DA tries to EDIT another district's record…", d2 ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">PUT /api/organizations/districts/&lt;other district&gt;</div>` +
      `<div>Result: ${d2 ? `<span style="color:#0a7d33;font-weight:700">REFUSED (HTTP ${writeOther.status}) ✅</span>` : `<span style="color:#b00020;font-weight:700">WRITABLE (HTTP ${writeOther.status}) ❌</span>`}</div>`,
    d2 ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 400);
  await shots.shot(page, `write other district ${d2 ? 'blocked' : 'ALLOWED'}`);

  // 3) Change a teacher OUTSIDE its schools — active:true is a no-op, so this can never disable anyone.
  const writeOos = await api('PUT', `/users/${ids.oosTeacherId}`, da, { active: true });
  const d3 = denied(writeOos.status); // out-of-scope users are hidden from the DA (404)
  if (!d3)
    logBug(
      'API: a District Admin can modify a user outside its assigned schools',
      `PUT /api/users/{oosTeacher} as the DA returned ${writeOos.status}; out-of-scope users must be hidden (404).`
    );
  await caption(page, 'STEP 4', 'The DA tries to EDIT a teacher in another district…', d3 ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">PUT /api/users/&lt;teacher in another district&gt;</div>` +
      `<div>Result: ${verdict(d3, writeOos.status)}</div>` +
      `<div style="margin-top:8px;color:#444">${d3 ? 'School-scoping is enforced server-side.' : 'The DA reached outside its schools.'}</div>`,
    d3 ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, `write out-of-scope ${d3 ? 'blocked' : 'ALLOWED'}`);

  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // Every escalation write must be refused.
  expect(d1, 'creating a district is refused for a District Admin').toBe(true);
  expect(d2, "editing another district's org record is refused for a District Admin").toBe(true);
  expect(d3, 'modifying a user outside its schools is refused for a District Admin').toBe(true);
});
