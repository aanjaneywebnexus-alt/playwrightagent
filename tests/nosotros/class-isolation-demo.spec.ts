import { expect } from '@playwright/test';
import { api, apiArray, apiContext, apiUnwrap, logBug, nosotrosTest, settle, type ApiSession, type NosotrosIds } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO — class-data isolation (BOLA/IDOR boundary for a student).
// Run so you can watch:  npm run test:classisolation:nosotros:headed
//
// A student is enrolled in exactly one class. This checks that passing the id of a class the student
// is NOT enrolled in leaks nothing:
//   STEP 1  the student reads its OWN class -> it sees its activity entries & assigned work (expected).
//   STEP 2  the student reads a class it is NOT in -> entries empty, assigned rows 0, gradebook 403.
// Read-only. FAIL-ON-VULN: red if a non-enrolled student receives another class's data.

const { test } = nosotrosTest('student', 'class-isolation');
const BEAT = 2400;

const studentEntries = (body: Record<string, unknown>) => {
  const u = apiUnwrap(body) as Record<string, unknown>;
  return Array.isArray(u.studentEntries) ? (u.studentEntries as unknown[]) : [];
};

test('DEMO: a student cannot read another class’s data (cross-class isolation)', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('class-isolation');
  const ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds } =
    await apiContext();

  // The student's own class, and a class it is NOT enrolled in (one of teacher2's classes).
  const myClasses = apiArray(apiUnwrap((await api('GET', `/users/${ctx.student.userId}/classes?view=list`, ctx.student)).body));
  const myClassId = String(myClasses[0]?.id ?? '');
  const otherClasses = apiArray(apiUnwrap((await api('GET', `/users/${ctx.teacher2.userId}/classes?view=list`, ctx.admin)).body));
  const otherClassId = String((otherClasses.find(c => String(c.id) !== myClassId) ?? {}).id ?? '');
  expect(myClassId, 'the student has a class').toBeTruthy();
  expect(otherClassId, 'a class the student is NOT in exists to test against').toBeTruthy();
  expect(otherClassId).not.toBe(myClassId);

  await page.goto('https://dev.nosotrosonline.com/student/home').catch(() => {});
  await settle(page, 1500);

  // --- STEP 1: own class (allowed) --------------------------------------------------------------
  const ownSa = await api('GET', `/student-activity/class/${myClassId}`, ctx.student);
  const ownAssigned = apiArray(apiUnwrap((await api('GET', `/activities/assigned/student?classId=${myClassId}`, ctx.student)).body));
  const ownEntries = studentEntries(ownSa.body);
  await caption(page, 'STEP 1', 'The student reads ITS OWN class — it sees its activity entries and assigned work.');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Own class</div>` +
      `<div>/student-activity/class → <b>${ownEntries.length}</b> entr${ownEntries.length === 1 ? 'y' : 'ies'}</div>` +
      `<div>/activities/assigned/student → <b>${ownAssigned.length}</b> assigned</div>` +
      `<div style="margin-top:6px;color:#0a7d33">This is the student’s own data — expected.</div>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT + 400);
  await shots.shot(page, 'own class visible');

  // --- STEP 2: a class the student is NOT in (must be empty / forbidden) -------------------------
  const otherSa = await api('GET', `/student-activity/class/${otherClassId}`, ctx.student);
  const otherAssigned = apiArray(apiUnwrap((await api('GET', `/activities/assigned/student?classId=${otherClassId}`, ctx.student)).body));
  const otherEntries = studentEntries(otherSa.body);
  const grade = await api('GET', `/classes/${otherClassId}/gradebook/init?limit=1`, ctx.student);

  const isolated = otherEntries.length === 0 && otherAssigned.length === 0 && grade.status === 403;
  if (!isolated)
    logBug(
      'API: a student can read a class it is not enrolled in (cross-class BOLA)',
      `For a non-enrolled class the student saw ${otherEntries.length} activity entr(ies), ${otherAssigned.length} ` +
        `assigned item(s), and gradebook/init returned ${grade.status} (expected 403). Class data is not scoped to enrolment.`
    );
  await caption(page, 'STEP 2', 'Now the student asks for a class it is NOT enrolled in…', isolated ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">A class the student is NOT in</div>` +
      `<div>/student-activity/class → <b>${otherEntries.length}</b> entries ${otherEntries.length === 0 ? '✅' : '❌'}</div>` +
      `<div>/activities/assigned/student → <b>${otherAssigned.length}</b> assigned ${otherAssigned.length === 0 ? '✅' : '❌'}</div>` +
      `<div>/classes/…/gradebook/init → ${verdict(grade.status === 403, grade.status)}</div>` +
      `<div style="margin-top:8px;color:#444">${isolated ? 'Enrolment scoping holds — no other class’s data is served.' : 'Data from a class the student is not in was served.'}</div>`,
    isolated ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 1000);
  await shots.shot(page, `other class ${isolated ? 'isolated' : 'LEAKED'}`);

  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // Sanity: the student really does see its own class (so the "empty other" result is meaningful).
  expect(ownAssigned.length, 'the student sees assigned work in its own class').toBeGreaterThan(0);
  // FAIL-ON-VULN: a non-enrolled class must leak nothing.
  expect(otherEntries.length, 'no activity entries from a non-enrolled class').toBe(0);
  expect(otherAssigned.length, 'no assigned work from a non-enrolled class').toBe(0);
  expect(grade.status, 'the gradebook of a non-enrolled class is forbidden').toBe(403);
});
