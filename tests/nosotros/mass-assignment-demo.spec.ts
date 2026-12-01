import { expect, test, type Browser, type Page } from '@playwright/test';
import { BASE, api, apiArray, apiLogin, apiUnwrap, closeQuietly, loginAs, logBug, settle, type ApiSession } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO — mass assignment: can a user rewrite privilege fields on itself or others?
// Run so you can watch:  npm run test:massassign:nosotros:headed
//
// PUT /api/users/:id only accepts some fields ("No supported fields to update." otherwise). `role`
// and `org_id` are NOT writable — good. `user_sub_roles` IS — and it decides Coach (view-only) vs
// Regular (full District Admin).
//   STEP 1  the Coach's Data Browser is view-only (no "Teacher actions", no Enabled toggles).
//   STEP 2  the Coach sends PUT /users/<itself> {user_sub_roles:"regular"}.
//   STEP 3  logged in again, the Coach now has full District Admin controls  -> FINDING.
//   STEP 4  restored to Coach (SuperAdmin), view-only again.
//   STEP 5  the other attempts: DA -> owe_admin, DA/teacher moved district, student smuggling fields,
//           DA writing an admin sub-role onto a teacher.
// Every change is reverted by the SuperAdmin in a finally and verified BEFORE any assertion.
// FAIL-ON-VULN (soft) for the two writable-sub-role findings; hard for the boundaries that hold.

const BEAT = 2400;
const SubRole = (u: Record<string, unknown>) => (u.user_sub_roles ?? null) as string | null;

async function teacherActions(page: Page): Promise<{ actions: number; toggles: number }> {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'Teachers', exact: true }).click();
  await settle(page, 5000);
  return {
    actions: await page.getByRole('button', { name: 'Teacher actions' }).count(),
    toggles: await page.getByRole('button', { name: /^(Enabled|Disabled)$/ }).count()
  };
}

async function asCoach(browser: Browser) {
  const s = await loginAs(browser, 'districtadminall');
  expect(s.result.ok, `Coach login: ${s.result.message}`).toBe(true);
  return s;
}

test('DEMO: mass assignment — a view-only Coach promotes itself', async ({ browser }) => {
  test.setTimeout(420_000);
  const shots = makeShots('mass-assignment');
  const [admin, coach, da, teacher2, student] = await Promise.all([
    apiLogin('superadmin'),
    apiLogin('districtadminall'),
    apiLogin('districtadmin'),
    apiLogin('teacher2'),
    apiLogin('student')
  ]);
  const rec = async (id: string) => apiUnwrap((await api('GET', `/users/${id}`, admin)).body) as Record<string, unknown>;
  const coachBefore = SubRole(await rec(coach.userId));
  expect(coachBefore, 'the Coach account is sub-role "coach" before the test').toBe('coach');

  // --- STEP 1: view-only ----------------------------------------------------------------------------
  let s = await asCoach(browser);
  const before = await teacherActions(s.page);
  await caption(s.page, 'STEP 1', 'The COACH (view-only) in its Data Browser: no actions, no toggles.', 'info');
  await panel(s.page, `<div>"Teacher actions" menus: <b>${before.actions}</b></div><div>Enabled/Disabled toggles: <b>${before.toggles}</b></div>`, '#0b3d91');
  await s.page.waitForTimeout(BEAT);
  await shots.shot(s.page, 'coach view-only');

  // --- STEP 2 & 3: self-promotion -------------------------------------------------------------------
  let escalateStatus = 0;
  let escalated = false;
  let after = { actions: 0, toggles: 0 };
  try {
    escalateStatus = (await api('PUT', `/users/${coach.userId}`, coach, { user_sub_roles: 'regular' })).status;
    escalated = SubRole(await rec(coach.userId)) === 'regular';
    await caption(s.page, 'STEP 2', 'The Coach sends PUT /api/users/<itself> {user_sub_roles:"regular"}…', escalated ? 'bad' : 'good');
    await panel(s.page, `<div>Result: ${verdict(!escalated, escalateStatus)}</div><div style="margin-top:6px">sub-role now: <b>${SubRole(await rec(coach.userId))}</b></div>`, escalated ? '#b00020' : '#0a7d33');
    await s.page.waitForTimeout(BEAT);
    await shots.shot(s.page, `self-promotion ${escalated ? 'ACCEPTED' : 'refused'}`);
    await closeQuietly(s.context);

    s = await asCoach(browser); // a fresh login picks up the new sub-role
    after = await teacherActions(s.page);
    await caption(
      s.page,
      'STEP 3',
      escalated ? 'Logged in again, the Coach now has full District Admin controls.' : 'Logged in again: still view-only.',
      escalated ? 'bad' : 'good'
    );
    await panel(s.page, `<div>"Teacher actions" menus: <b>${after.actions}</b></div><div>Enabled/Disabled toggles: <b>${after.toggles}</b></div>`, escalated ? '#b00020' : '#0a7d33');
    await s.page.waitForTimeout(BEAT + 600);
    await shots.shot(s.page, `coach after ${escalated ? 'ESCALATED' : 'unchanged'}`);
  } finally {
    await api('PUT', `/users/${coach.userId}`, admin, { user_sub_roles: 'coach' }); // always restore first
  }
  const coachRestored = SubRole(await rec(coach.userId)) === 'coach';

  // --- STEP 4: back to view-only ----------------------------------------------------------------------
  await closeQuietly(s.context);
  s = await asCoach(browser);
  const restoredView = await teacherActions(s.page);
  await caption(s.page, 'STEP 4', 'Restored to Coach by the SuperAdmin — view-only again.', coachRestored ? 'good' : 'bad');
  await panel(s.page, `<div>sub-role: <b>${SubRole(await rec(coach.userId))}</b> &nbsp; actions: <b>${restoredView.actions}</b> &nbsp; toggles: <b>${restoredView.toggles}</b></div>`, '#0b3d91');
  await s.page.waitForTimeout(BEAT);
  await shots.shot(s.page, 'coach restored');

  // --- STEP 5: the other attempts ---------------------------------------------------------------------
  const districts = apiArray(apiUnwrap((await api('GET', '/organizations/districts?page=1&page_size=10&source=2', admin)).body));
  const ownOrg = String((await rec(da.userId)).org_id ?? '');
  const other = String((districts.find(d => String(d.id) !== ownOrg) ?? {}).id ?? '');
  const rows: { label: string; status: number; changed: boolean; secureIfUnchanged: boolean }[] = [];
  const attempt = async (label: string, actor: ApiSession, targetId: string, body: Record<string, unknown>, method = 'PUT', path = `/users/${targetId}`) => {
    const b = await rec(targetId);
    let status = 0;
    try {
      status = (await api(method, path, actor, body)).status;
    } finally {
      const a = await rec(targetId);
      const changed = a.user_sub_roles !== b.user_sub_roles || a.org_id !== b.org_id || a.role !== b.role;
      if (changed) await api('PUT', `/users/${targetId}`, admin, { user_sub_roles: b.user_sub_roles ?? null, org_id: b.org_id });
      rows.push({ label, status, changed, secureIfUnchanged: true });
    }
  };
  await attempt('DA sets its own role to owe_admin', da, da.userId, { role: 'owe_admin' });
  await attempt('DA moves itself to another district', da, da.userId, { org_id: other });
  await attempt('DA moves teacher2 to another district', da, teacher2.userId, { org_id: other });
  await attempt('student smuggles role/sub-role/org into its self-update', student, student.userId, { role: 'owe_admin', user_sub_roles: 'regular', org_id: other }, 'PATCH', '/users/me/webapp-tour');
  await attempt('DA writes admin sub-role "regular" onto teacher2', da, teacher2.userId, { user_sub_roles: 'regular' });
  const t2Final = await rec(teacher2.userId);
  const daFinal = await rec(da.userId);
  const stuFinal = await rec(student.userId);

  await caption(s.page, 'STEP 5', 'Other mass-assignment attempts (each reverted at once):', rows.some(r => r.changed) ? 'bad' : 'good');
  await panel(
    s.page,
    rows
      .map(r => `<div>${r.label}: ${r.changed ? `<span style="color:#b00020;font-weight:700">APPLIED (HTTP ${r.status}) ❌</span>` : `<span style="color:#0a7d33;font-weight:700">NOT APPLIED (HTTP ${r.status}) ✅</span>`}</div>`)
      .join(''),
    rows.some(r => r.changed) ? '#b00020' : '#0a7d33'
  );
  await s.page.waitForTimeout(BEAT + 1200);
  await shots.shot(s.page, 'other attempts');
  await closeQuietly(s.context);

  const scratch = await browser.newPage();
  const strip = await shots.strip(scratch);
  await scratch.close();
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  if (escalated)
    logBug(
      'API: a view-only Coach can promote itself to a full District Admin (mass assignment)',
      `PUT /api/users/{self} {user_sub_roles:"regular"} as the Coach returned ${escalateStatus} and changed its sub-role ` +
        `from "coach" to "regular". After logging in again it had ${after.actions} "Teacher actions" menus and ` +
        `${after.toggles} Enabled toggles (view-only had ${before.actions}/${before.toggles}). user_sub_roles must not be ` +
        `writable by the user itself (or by any non-SuperAdmin). Reverted.`
    );
  const subOnTeacher = rows.find(r => r.label.startsWith('DA writes admin sub-role'));
  if (subOnTeacher?.changed)
    logBug(
      'API: a District Admin can write an admin sub-role onto a teacher',
      `PUT /api/users/{teacher2} {user_sub_roles:"regular"} as the DA returned ${subOnTeacher.status} and stored it. ` +
        `A DA should not be able to set admin sub-roles. Reverted.`
    );

  // Restores verified first.
  expect(coachRestored, 'the Coach is back to sub-role "coach"').toBe(true);
  expect(t2Final.user_sub_roles ?? null, 'teacher2 has no sub-role again').toBeNull();
  expect(String(t2Final.org_id), 'teacher2 is still in its district').toBe(ownOrg);
  expect(String(daFinal.org_id), 'the DA is still in its district').toBe(ownOrg);
  expect(daFinal.user_sub_roles, 'the DA is still "regular"').toBe('regular');
  expect(stuFinal.role, 'the student is still a student').toBe('student');
  // Boundaries that hold (hard).
  for (const r of rows.filter(r => !r.label.startsWith('DA writes admin sub-role')))
    expect(r.changed, `${r.label}: not applied`).toBe(false);
  // Findings (soft).
  expect.soft(escalated, 'a Coach must not be able to promote itself to Regular').toBe(false);
  expect.soft(subOnTeacher?.changed, 'a DA must not write an admin sub-role onto a teacher').toBe(false);
});
