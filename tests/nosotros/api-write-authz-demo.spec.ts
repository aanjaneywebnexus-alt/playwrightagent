import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { api, apiContext, nosotrosTest, settle, type ApiSession, type NosotrosIds } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO of the write-authorization matrix (api-write-authz.spec.ts is the headless assertion
// version). Run so you can watch:  npm run test:writeauthz:nosotros:headed
//
// Every probe is NON-MUTATING: a no-op body (active:true), an invalid body, or a nonexistent id.
//   STEP 1  logged in (SuperAdmin page used only as a stage for the captions).
//   STEP 2  PUT /users/:teacher {active:true} as student, teacher2, teacher -> each 403 (BLOCKED).
//   STEP 3  the same PUT as the SuperAdmin -> 200 (the only role allowed; a no-op).
//   STEP 4  a student tries other writes (create district, delete activity, create user) -> all refused.
//
// FAIL-ON-VULN: a low-privilege role writing a user record (anything but 403) fails the test.

const { test } = nosotrosTest('superadmin', 'write-authz');
const BEAT = 2400;

test('DEMO: who can write to the Nosotros API', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('api-write-authz');
  const ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds } =
    await apiContext();
  const sess: Record<string, ApiSession> = {
    student: ctx.student,
    teacher2: ctx.teacher2,
    teacher: ctx.teacher,
    admin: ctx.admin
  };

  await page.goto('https://dev.nosotrosonline.com/home');
  await settle(page, 1500);
  await caption(page, 'STEP 1', 'Write-authorization check: who may change data through the Nosotros API?');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'logged in');

  // --- STEP 2: low roles try PUT /users/:teacher {active:true} (a no-op) -------------------------
  const target = ctx.teacher.userId;
  const lowRoles = ['student', 'teacher2', 'teacher'] as const;
  const lowResults: { role: string; status: number; blocked: boolean }[] = [];
  for (const role of lowRoles) {
    const r = await api('PUT', `/users/${target}`, sess[role], { active: true });
    lowResults.push({ role, status: r.status, blocked: r.status === 403 });
  }
  const allBlocked = lowResults.every(x => x.blocked);
  await caption(
    page,
    'STEP 2',
    'A student, a spare teacher and a teacher each try to WRITE a user record…',
    allBlocked ? 'good' : 'bad'
  );
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">PUT /api/users/&lt;teacher&gt; {active:true} — a no-op</div>` +
      `<table style="border-collapse:collapse">${lowResults
        .map(
          x =>
            `<tr><td style="padding:4px 16px 4px 0">${x.role}</td><td style="padding:4px 0">${verdict(x.blocked, x.status)}</td></tr>`
        )
        .join('')}</table>` +
      `<div style="margin-top:8px;color:#444">A non-admin must not be able to write another user's record.</div>`,
    allBlocked ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 800);
  await shots.shot(page, `low roles ${allBlocked ? 'blocked' : 'LEAKED'}`);

  // --- STEP 3: the SuperAdmin performs the same write (allowed, no-op) ---------------------------
  const adminPut = await api('PUT', `/users/${target}`, sess.admin, { active: true });
  const adminOk = adminPut.status >= 200 && adminPut.status < 300;
  await caption(page, 'STEP 3', 'Only the SuperAdmin may write — and here it is just a no-op.', 'info');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">PUT /api/users/&lt;teacher&gt; as the SuperAdmin</div>` +
      `<div>Result: <span style="color:#0b3d91;font-weight:700">HTTP ${adminPut.status}${adminOk ? ' — allowed (expected)' : ''}</span></div>` +
      `<div style="margin-top:8px;color:#444">active:true changes nothing; it only proves the SuperAdmin is the role with write access.</div>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT + 400);
  await shots.shot(page, 'superadmin allowed');

  // --- STEP 4: a student tries other mutating endpoints -----------------------------------------
  const writes: { label: string; method: string; path: string; body?: unknown }[] = [
    { label: 'create a district', method: 'POST', path: '/organizations/districts', body: { name: `QA-AUTO must-not-create ${Date.now()}` } },
    { label: 'delete an activity', method: 'DELETE', path: `/activities/book-assignment/${randomUUID()}` },
    { label: 'create a user', method: 'POST', path: '/users', body: {} }
  ];
  const writeResults: { label: string; status: number; refused: boolean }[] = [];
  for (const w of writes) {
    const r = await api(w.method, w.path, sess.student, w.body);
    writeResults.push({ label: w.label, status: r.status, refused: !(r.status >= 200 && r.status < 300) });
  }
  const allRefused = writeResults.every(x => x.refused);
  await caption(page, 'STEP 4', 'The student tries three more writes — none may succeed.', allRefused ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Student → mutating endpoints</div>` +
      `<table style="border-collapse:collapse">${writeResults
        .map(
          x =>
            `<tr><td style="padding:4px 16px 4px 0">${x.label}</td><td style="padding:4px 0">${
              x.refused
                ? `<span style="color:#0a7d33;font-weight:700">REFUSED (HTTP ${x.status}) ✅</span>`
                : `<span style="color:#b00020;font-weight:700">SUCCEEDED (HTTP ${x.status}) ❌</span>`
            }</td></tr>`
        )
        .join('')}</table>`,
    allRefused ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 1000);
  await shots.shot(page, `student writes ${allRefused ? 'refused' : 'SUCCEEDED'}`);

  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // Assertions (mirror api-write-authz.spec.ts).
  expect(allBlocked, 'every low-privilege role is forbidden (403) from writing a user record').toBe(true);
  expect(adminOk, 'the SuperAdmin may perform the write (no-op)').toBe(true);
  expect(allRefused, 'the student never succeeds at any mutating endpoint').toBe(true);
});
