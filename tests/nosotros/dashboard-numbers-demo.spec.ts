import { expect, type Page } from '@playwright/test';
import { BASE, api, apiLogin, apiUnwrap, logBug, nosotrosTest, settle, type ApiSession } from './helpers.js';
import { caption, makeShots, panel } from './demo-kit.js';

// HEADED DEMO — District Admin dashboard numbers vs independent sources.
// Run so you can watch:  npm run test:dashnumbers:nosotros:headed
//
// The KPI tiles were only checked for being visible. This checks they are RIGHT:
//   STEP 1  every tile on screen equals what /admin-dashboard/overview returns (the UI renders its data).
//   STEP 2  Total Schools equals the district's school list.
//   STEP 3  Total Teachers equals the teacher list minus archived teachers (Active + Demo).
//   STEP 4  Total Students should follow the same rule — FINDING (soft) when it does not.
// Read-only. (Total Classes and Total Submitted have no independent list endpoint to compare with.)

const { test } = nosotrosTest('districtadmin', 'dashboard-numbers');
const BEAT = 2200;
const TILES = ['Total Schools', 'Total Teachers', 'Total Students', 'Total Submitted', 'Active Classes'] as const;

async function tileValue(page: Page, cap: string): Promise<number> {
  const card = page.getByText(cap, { exact: true }).first().locator('xpath=ancestor::*[self::div][2]');
  // The card reads e.g. "Schools 9 Total Schools" / "Assignments Submitted 3,296 Total Submitted".
  const text = (await card.innerText().catch(() => '')).replace(/\s+/g, ' ');
  const num = text.match(/\d[\d,]*/)?.[0];
  return num ? Number(num.replace(/,/g, '')) : NaN;
}

async function statusCounts(s: ApiSession, org: string, role: 'teacher' | 'student') {
  const b = (await api('GET', `/users?org_id=${org}&source=2&role=${role}&page=1&page_size=1`, s)).body as Record<string, unknown>;
  return (b.status_counts ?? {}) as Record<string, number>;
}

test('DEMO: the District Admin dashboard numbers are correct', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('dashboard-numbers');
  const [da, admin] = await Promise.all([apiLogin('districtadmin'), apiLogin('superadmin')]);
  const org = String((apiUnwrap((await api('GET', `/users/${da.userId}`, admin)).body) as Record<string, unknown>).org_id ?? '');

  const ov = ((apiUnwrap((await api('GET', `/admin-dashboard/overview?district_id=${org}`, da)).body) as Record<string, unknown>)
    .overview ?? {}) as Record<string, number>;
  const apiVals: Record<(typeof TILES)[number], number> = {
    'Total Schools': ov.total_schools,
    'Total Teachers': ov.total_teachers,
    'Total Students': ov.total_students,
    'Total Submitted': ov.total_assignments_submitted,
    'Active Classes': ov.total_classes
  };

  // --- STEP 1: screen == overview API -------------------------------------------------------------
  await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Total Schools', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page, 4000);
  const screen: Record<string, number> = {};
  for (const t of TILES) screen[t] = await tileValue(page, t);
  const uiMatches = TILES.every(t => screen[t] === apiVals[t]);
  await caption(page, 'STEP 1', 'Each tile on screen vs. what the dashboard API returned.', uiMatches ? 'good' : 'bad');
  await panel(
    page,
    `<table style="border-collapse:collapse"><tr><th style="text-align:left;padding-right:18px">tile</th><th style="padding-right:18px">screen</th><th>API</th></tr>${TILES.map(
      t => `<tr><td style="padding-right:18px">${t}</td><td style="padding-right:18px">${screen[t]}</td><td>${apiVals[t]} ${screen[t] === apiVals[t] ? '✅' : '❌'}</td></tr>`
    ).join('')}</table>`,
    uiMatches ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, 'screen vs api');

  // --- STEP 2: schools == school list -------------------------------------------------------------
  const schoolsBody = (await api('GET', `/organizations/districts/${org}/schools?page=1&page_size=500`, da)).body;
  const schoolList = Array.isArray(schoolsBody) ? schoolsBody : (((schoolsBody as Record<string, unknown>).data ?? []) as unknown[]);
  const schoolsOk = schoolList.length === apiVals['Total Schools'];
  await caption(page, 'STEP 2', 'Total Schools vs. the district’s school list.', schoolsOk ? 'good' : 'bad');
  await panel(page, `<div>Dashboard: <b>${apiVals['Total Schools']}</b> &nbsp; School list: <b>${schoolList.length}</b> ${schoolsOk ? '✅' : '❌'}</div>`, schoolsOk ? '#0a7d33' : '#b00020');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'schools');

  // --- STEP 3 & 4: teachers / students vs the user lists (all minus archived) ----------------------
  const tc = await statusCounts(da, org, 'teacher');
  const sc = await statusCounts(da, org, 'student');
  const teachersExpected = (tc.all ?? 0) - (tc.Archive ?? 0);
  const studentsExpected = (sc.all ?? 0) - (sc.Archive ?? 0);
  const teachersOk = teachersExpected === apiVals['Total Teachers'];
  const studentsOk = studentsExpected === apiVals['Total Students'];
  await caption(page, 'STEP 3', 'Teachers and students vs. the user lists (everyone except archived).', teachersOk && studentsOk ? 'good' : 'bad');
  await panel(
    page,
    `<div>Teachers — dashboard <b>${apiVals['Total Teachers']}</b>, list ${tc.all} − ${tc.Archive ?? 0} archived = <b>${teachersExpected}</b> ${teachersOk ? '✅' : '❌'}</div>` +
      `<div>Students — dashboard <b>${apiVals['Total Students']}</b>, list ${sc.all} − ${sc.Archive ?? 0} archived = <b>${studentsExpected}</b> ${studentsOk ? '✅' : '❌'}</div>`,
    teachersOk && studentsOk ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 1000);
  await shots.shot(page, `people ${studentsOk ? 'match' : 'MISMATCH'}`);

  if (!studentsOk)
    logBug(
      'Dashboard: Total Students does not reconcile with the student list',
      `The DA dashboard shows ${apiVals['Total Students']} students, but the district's student list has ${sc.all} ` +
        `(${sc.Archive ?? 0} archived), i.e. ${studentsExpected} non-archived. Teachers reconcile with the same rule ` +
        `(${apiVals['Total Teachers']} = ${tc.all} - ${tc.Archive ?? 0}). The ${studentsExpected - apiVals['Total Students']}-student ` +
        `gap is not explained by active flag, school, or class enrolment. The dashboard's definition may differ; worth confirming.`
    );

  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  for (const t of TILES) expect(screen[t], `${t}: screen shows the API value`).toBe(apiVals[t]);
  expect(schoolsOk, 'Total Schools equals the school list').toBe(true);
  expect(teachersOk, 'Total Teachers equals the non-archived teacher list').toBe(true);
  expect.soft(studentsOk, `Total Students (${apiVals['Total Students']}) should equal the non-archived student list (${studentsExpected})`).toBe(true);
});
