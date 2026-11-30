import { expect } from '@playwright/test';
import { api, apiLogin, apiRaw, apiUnwrap, nosotrosTest, settle } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO: a token still works after the user logs out (no server-side session invalidation).
// Run so you can watch:  npm run test:authsession:nosotros:headed
//
// Logged in as a STUDENT (browser stage). A throwaway student token is used to show: it works, the
// user "logs out" (POST /api/auth/logout → 200), and then THE SAME TOKEN STILL READS DATA. Per-step
// screenshots + a stitched strip are saved. FAIL-ON-VULN: the test fails while the token survives logout.

const { test } = nosotrosTest('student', 'auth-session-demo');
const BEAT = 2400;

test('DEMO: a token still works after logout (no session invalidation)', async ({ page }) => {
  test.setTimeout(120_000);
  const shots = makeShots('token-survives-logout');
  const s = await apiLogin('student'); // throwaway session so we never disturb other suites

  await page.goto('https://dev.nosotrosonline.com/home');
  await settle(page, 1500);

  // --- Step 1 ----------------------------------------------------------------------------------
  await caption(page, 'STEP 1', 'A student is logged in. The app has issued them a session token (JWT).');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'student logged in');

  // --- Step 2: token works ---------------------------------------------------------------------
  const before = await api('GET', `/users/${s.userId}`, s);
  await caption(page, 'STEP 2', 'The token works — it can read the student record.');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">GET /api/users/&lt;self&gt; with the token</div>` +
      `<div>Result: <span style="color:#0a7d33;font-weight:700">${before.status} OK</span></div>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'token works before logout');

  // --- Step 3: log out -------------------------------------------------------------------------
  const logout = await apiRaw('POST', '/auth/logout', { headers: { authorization: `Bearer ${s.token}` } });
  await caption(page, 'STEP 3', 'The user clicks LOG OUT. The server accepts it…');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">POST /api/auth/logout</div>` +
      `<div>Result: <span style="color:#0a7d33;font-weight:700">HTTP ${logout.status}</span> — "logged out".</div>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'logged out http-' + logout.status);

  // --- Step 4: the same token STILL works ------------------------------------------------------
  const after = await api('GET', `/users/${s.userId}`, s);
  const invalidated = after.status === 401;
  await caption(
    page,
    'STEP 4',
    invalidated
      ? 'After logout the token is rejected — sessions are invalidated. Good.'
      : 'But the SAME token STILL reads data after logout — the session was never invalidated.',
    invalidated ? 'good' : 'bad'
  );
  const rec = apiUnwrap(after.body);
  const fields = ['id', 'username', 'role', 'org_id', 'school_id'];
  const rows = fields
    .filter(k => k in rec)
    .map(
      k =>
        `<tr><td style="padding:3px 14px 3px 0;color:#b00020;font-weight:600">${k}</td>` +
        `<td style="padding:3px 0;font-family:ui-monospace,Consolas,monospace">${String(rec[k])}</td></tr>`
    )
    .join('');
  await panel(
    page,
    `<div style="font:700 17px system-ui;color:${invalidated ? '#0a7d33' : '#b00020'};margin-bottom:6px">` +
      `GET /api/users/&lt;self&gt; AFTER logout → ${verdict(invalidated, after.status)}</div>` +
      (invalidated
        ? `<div style="color:#444">The browser's logout actually killed the token. </div>`
        : `<div style="margin-bottom:10px;color:#444">A stolen/leaked token stays valid until it expires (~30 min), ` +
          `even though the user logged out:</div><table>${rows}</table>`),
    invalidated ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(3500);
  await shots.shot(page, invalidated ? 'token rejected after logout' : 'token STILL works after logout');
  await page.waitForTimeout(2500);

  // Save evidence BEFORE asserting.
  await page.screenshot({ path: 'artifacts/nosotros/auth-session-demo.png' });
  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // FAIL-ON-VULN: the token must stop working after logout.
  expect(after.status, 'the token must be rejected (401) after logout').toBe(401);
});
