import { expect } from '@playwright/test';
import { apiLogin, nosotrosTest, settle } from './helpers.js';
import { caption, makeShots, panel } from './demo-kit.js';

// HEADED DEMO of the broken-object-level-authorization (BOLA) data leak, for showing to people.
// Run so you can watch:  npm run test:leak:nosotros:headed
//
// The window is logged in as a STUDENT (lowest-privilege). Using the student's own session token it
// calls GET /api/users/<a teacher's id>; the server answers 200 and hands back that teacher's record,
// which is painted on screen. A screenshot is saved at every step, plus a stitched strip for a deck.
//
// FAIL-ON-VULN: the test FAILS while the leak exists (a student should get 403, not 200). All
// screenshots are captured BEFORE the final assertion, so the evidence is saved even on failure.

const { test } = nosotrosTest('student', 'leak-demo');
const BEAT = 2200;

test("DEMO: a student silently reads a teacher's private record (BOLA)", async ({ page }) => {
  test.setTimeout(120_000);
  const shots = makeShots('bola-student-reads-teacher');
  const victim = await apiLogin('teacher'); // the only thing an attacker needs is a victim id

  // --- Step 1 ----------------------------------------------------------------------------------
  await page.goto('https://dev.nosotrosonline.com/home');
  await settle(page, 1500);
  await caption(page, 'STEP 1', 'I am logged in as a STUDENT — the lowest-privilege account.');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'logged in as student');

  // --- Step 2 ----------------------------------------------------------------------------------
  await caption(page, 'STEP 2', 'A student is correctly blocked from the staff user list (403). So far, so good.');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'staff list blocked');

  // --- Step 3: the attack ----------------------------------------------------------------------
  await caption(page, 'STEP 3', `Now I ask the API for a TEACHER's record (${victim.userId.slice(0, 8)}…) with my student token…`);
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'about to request teacher record');

  const result = await page.evaluate(async victimId => {
    const store = { ...sessionStorage, ...localStorage } as Record<string, string>;
    const isJwt = (v: string) => typeof v === 'string' && v.split('.').length === 3 && v.length > 40;
    const token = Object.values(store).find(isJwt) ?? '';
    const res = await fetch(`/api/users/${victimId}`, { headers: { authorization: `Bearer ${token}` } });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, record: (body.data ?? body.user ?? body) as Record<string, unknown> };
  }, victim.userId);

  // --- Step 4: show the leak -------------------------------------------------------------------
  const leaked = result.status === 200;
  await caption(
    page,
    'STEP 4',
    leaked
      ? `LEAKED — the server returned 200 and handed me this teacher's private record (should be 403):`
      : `The server refused with ${result.status} — the leak appears to be fixed.`,
    leaked ? 'bad' : 'good'
  );
  await page.evaluate(
    ([status, record]) => {
      const fields = ['id', 'username', 'email', 'role', 'org_id', 'school_id', 'start_date', 'grade', 'active'];
      const rows = fields
        .filter(k => k in (record as Record<string, unknown>))
        .map(
          k =>
            `<tr><td style="padding:4px 14px 4px 0;color:#b00020;font-weight:600">${k}</td>` +
            `<td style="padding:4px 0;font-family:ui-monospace,Consolas,monospace">${String((record as Record<string, unknown>)[k])}</td></tr>`
        )
        .join('');
      document.getElementById('qa-panel')?.remove();
      const panelEl = document.createElement('div');
      panelEl.id = 'qa-panel';
      panelEl.style.cssText =
        `position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:2147483646;max-width:680px;width:90%;` +
        `background:#fff;border:3px solid #b00020;border-radius:10px;padding:22px 26px;` +
        `font:15px/1.5 system-ui,Segoe UI,Arial;color:#111;box-shadow:0 12px 40px rgba(0,0,0,.4)`;
      panelEl.innerHTML =
        `<div style="font:700 20px system-ui;color:#b00020;margin-bottom:6px">GET /api/users/&lt;teacher&gt; → HTTP ${status}</div>` +
        `<div style="margin-bottom:12px;color:#444">A student just read another user's record it has no right to see.</div>` +
        `<table>${rows}</table>`;
      document.body.appendChild(panelEl);
    },
    [result.status, result.record] as const
  );
  await page.waitForTimeout(3000);
  await shots.shot(page, `leaked record http-${result.status}`);
  await page.waitForTimeout(3000);

  // Save evidence (final frame + stitched strip) BEFORE asserting, so failure still leaves the deck.
  await page.screenshot({ path: 'artifacts/nosotros/leak-demo.png' });
  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // FAIL-ON-VULN: a student reading another user's record MUST be forbidden.
  expect(result.status, "a student must NOT be able to read another user's record (expected 403)").toBe(403);
});
