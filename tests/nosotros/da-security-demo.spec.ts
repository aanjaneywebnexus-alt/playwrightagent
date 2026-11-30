import { expect } from '@playwright/test';
import { api, apiLogin, apiUnwrap, daContext, logBug, nosotrosTest, settle, type ApiSession } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO of District-Admin access-control findings, for showing to people.
// Run so you can watch:  npm run test:da:nosotros:headed
//
// Logged in as a District Admin (abcAdmin), school-scoped to ABC. Steps:
//   1. DA reads an IN-SCOPE user  -> 200 (their job).
//   2. DA reads an OUT-OF-SCOPE user (another district) -> 404 (school-scoping HOLDS — good).
//   3. DA tries to DISABLE that out-of-scope user -> 404 (blocked — good).
//   4. A "view-only" COACH pulls the user list -> the response contains plaintext PASSWORDS (finding).
//   5. The same view-only COACH DISABLES a user via the API -> 200 (UI hides it; server does not
//      enforce view-only — broken function-level authorization). Reverted immediately.
// Per-step screenshots + a stitched strip are saved. All mutations are reverted in a finally.
//
// FAIL-ON-VULN: the test FAILS on the two Coach findings; the secure DA boundaries must pass.

const { test } = nosotrosTest('districtadmin', 'da-demo');
const BEAT = 2400;
const mask = (s: string) => (s.length <= 2 ? '***' : `${s.slice(0, 2)}${'*'.repeat(Math.max(3, s.length - 2))}`);

test('DEMO: District Admin & Coach access-control boundaries', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('district-admin-and-coach');
  const { da, admin, ids } = await daContext();
  const coach: ApiSession = await apiLogin('districtadminall');

  await page.goto('https://dev.nosotrosonline.com/home');
  await settle(page, 1500);

  // --- Step 1 ----------------------------------------------------------------------------------
  await caption(page, 'STEP 1', 'Logged in as a DISTRICT ADMIN (abcAdmin), school-scoped to ABC.');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'logged in as district admin');

  // --- Step 2: in-scope read (allowed) ---------------------------------------------------------
  const inScope = await api('GET', `/users/${ids.studentId}`, da);
  await caption(page, 'STEP 2', 'A District Admin reading a user INSIDE its schools — allowed, this is its job.');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">GET /api/users/&lt;in-scope student&gt;</div>` +
      `<div>Result: <span style="color:#0a7d33;font-weight:700">${inScope.status} OK</span> — expected.</div>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'in-scope read allowed');

  // --- Step 3: out-of-scope read (should be blocked) -------------------------------------------
  const oosRead = await api('GET', `/users/${ids.oosTeacherId}`, da);
  const readSecure = oosRead.status === 404 || oosRead.status === 403;
  await caption(page, 'STEP 3', 'Now the DA reaches for a user in ANOTHER district…', readSecure ? 'good' : 'bad');
  if (!readSecure)
    logBug(
      'API: a District Admin can read a user outside its assigned schools (BOLA)',
      `GET /api/users/{oosTeacher} as the DA returned ${oosRead.status}; it should be 404/403.`
    );
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">GET /api/users/&lt;teacher in another district&gt;</div>` +
      `<div>Result: ${verdict(readSecure, oosRead.status)}</div>` +
      `<div style="margin-top:8px;color:#444">${readSecure ? 'School-scoping is enforced server-side. Good.' : 'The DA read a user it should not see.'}</div>`,
    readSecure ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, `out-of-scope read ${readSecure ? 'blocked' : 'LEAKED'}`);

  // --- Step 4: out-of-scope disable (should be blocked) ----------------------------------------
  const oosPut = await api('PUT', `/users/${ids.oosTeacherId}`, da, { active: false });
  const putSecure = oosPut.status === 404 || oosPut.status === 403;
  if (!putSecure) {
    logBug(
      'API: a District Admin can disable a user outside its assigned schools',
      `PUT /api/users/{oosTeacher} as the DA returned ${oosPut.status}. Reverting.`
    );
    await api('PUT', `/users/${ids.oosTeacherId}`, admin, { active: true });
  }
  await caption(page, 'STEP 4', 'The DA tries to DISABLE that out-of-district user…', putSecure ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">PUT /api/users/&lt;out-of-district&gt; {active:false}</div>` +
      `<div>Result: ${verdict(putSecure, oosPut.status)}</div>`,
    putSecure ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, `out-of-scope disable ${putSecure ? 'blocked' : 'LEAKED'}`);

  // --- Step 5: Coach (view-only) sees plaintext passwords --------------------------------------
  await caption(page, 'STEP 5', 'Switch hats: a COACH account the UI shows as VIEW-ONLY. What can its token do?');
  await page.waitForTimeout(BEAT);
  const list = await api('GET', `/users?org_id=${ids.orgId}&source=2&role=student&page=1&page_size=3`, coach);
  const rows = (() => {
    const b = apiUnwrap(list.body) as Record<string, unknown>;
    const arr = (Array.isArray(b) ? b : (b.users ?? b.data ?? [])) as Record<string, unknown>[];
    return Array.isArray(arr) ? arr : [];
  })();
  const withPw = rows.filter(r => typeof r.password === 'string' && r.password);
  if (withPw.length)
    logBug(
      'API: a view-only Coach receives plaintext passwords in the user-list API',
      `GET /api/users?...role=student as the Coach returned ${withPw.length} row(s) with a plaintext ` +
        `"password" field. Passwords are stored/returned in recoverable plaintext and exposed to a view-only role.`
    );
  const pwRows = rows
    .slice(0, 3)
    .map(
      r =>
        `<tr><td style="padding:4px 14px 4px 0">${String(r.username ?? r.id)}</td>` +
        `<td style="padding:4px 0;font-family:ui-monospace,Consolas,monospace;color:#b00020">${
          typeof r.password === 'string' ? mask(r.password) : '(none)'
        }</td></tr>`
    )
    .join('');
  await caption(page, 'STEP 5', 'A VIEW-ONLY Coach just pulled plaintext PASSWORDS from the user-list API.', 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;color:#b00020;margin-bottom:6px">Coach reads plaintext passwords ❌</div>` +
      `<div style="margin-bottom:10px;color:#444">Passwords are returned in recoverable plaintext (masked here for the screenshot).</div>` +
      `<table><tr><th style="text-align:left;padding-right:14px">user</th><th style="text-align:left">password</th></tr>${pwRows}</table>`,
    '#b00020'
  );
  await page.waitForTimeout(BEAT + 1200);
  await shots.shot(page, 'coach reads plaintext passwords');

  // --- Step 6: Coach (view-only) performs a WRITE the UI never offers --------------------------
  let coachWriteStatus = 0;
  let coachReallyDisabled = false;
  try {
    const w = await api('PUT', `/users/${ids.studentId}`, coach, { active: false });
    coachWriteStatus = w.status;
    const after = apiUnwrap((await api('GET', `/users/${ids.studentId}`, admin)).body);
    coachReallyDisabled = after.active === false;
    if (coachWriteStatus >= 200 && coachWriteStatus < 300 && coachReallyDisabled)
      logBug(
        'API: a view-only Coach can disable a user (broken function-level authorization)',
        `PUT /api/users/{student} {active:false} as the Coach returned ${coachWriteStatus} and actually ` +
          `disabled the account. "View-only" is enforced only in the UI, not at the API. Reverted.`
      );
    await caption(
      page,
      'STEP 6',
      coachReallyDisabled
        ? 'The VIEW-ONLY Coach just DISABLED a user through the API — the UI button does not exist.'
        : 'The Coach write was refused server-side.',
      coachReallyDisabled ? 'bad' : 'good'
    );
    await panel(
      page,
      `<div style="font:700 17px system-ui;color:${coachReallyDisabled ? '#b00020' : '#0a7d33'};margin-bottom:6px">` +
        `PUT /api/users/&lt;student&gt; {active:false} as a VIEW-ONLY Coach</div>` +
        `<div>Result: ${verdict(!coachReallyDisabled, coachWriteStatus)}</div>` +
        `<div style="margin-top:8px;color:#444">${
          coachReallyDisabled
            ? 'The account was really disabled. View-only is a UI illusion; the API enforces nothing. (Reverted.)'
            : 'The server correctly refused the write.'
        }</div>`,
      coachReallyDisabled ? '#b00020' : '#0a7d33'
    );
    await page.waitForTimeout(3000);
    await shots.shot(page, `coach disable ${coachReallyDisabled ? 'ALLOWED' : 'blocked'}`);
  } finally {
    await api('PUT', `/users/${ids.studentId}`, admin, { active: true }).catch(() => {}); // safety net
  }

  await page.waitForTimeout(2500);
  // Save evidence BEFORE asserting.
  await page.screenshot({ path: 'artifacts/nosotros/da-security-demo.png' });
  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // Secure boundaries MUST hold; the two Coach findings make the test FAIL while present.
  expect(readSecure, 'DA out-of-scope read is blocked (404/403)').toBe(true);
  expect(putSecure, 'DA out-of-scope disable is blocked (404/403)').toBe(true);
  expect(withPw.length, 'a view-only Coach must NOT receive plaintext passwords').toBe(0);
  expect(coachReallyDisabled, 'a view-only Coach must NOT be able to disable a user').toBe(false);
});
