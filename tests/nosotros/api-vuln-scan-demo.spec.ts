import { expect, test } from '@playwright/test';
import { apiLogin } from './helpers.js';
import { caption, makeShots, panel } from './demo-kit.js';

// HEADED DEMO of the CORS mis-configuration finding, for showing to people.
// Run so you can watch:  npm run test:vuln:nosotros:headed
//
// The window sits on https://example.com — an "attacker-controlled" site, NOT nosotros — and from
// there reads the nosotros API. A correctly-configured API makes the browser BLOCK a cross-origin
// site from reading its responses. This server reflects any Origin with credentials, so the attacker
// page reads them. Per-step screenshots + a stitched strip are saved for a deck.
//
// FAIL-ON-VULN: the test FAILS if the attacker page succeeds in reading the authenticated response.

const BASE = 'https://dev.nosotrosonline.com';
const ATTACKER = 'https://example.com';
const BEAT = 2400;

test('DEMO: a cross-origin "attacker" site can read the Nosotros API (CORS)', async ({ page }) => {
  test.setTimeout(120_000);
  const shots = makeShots('cors-attacker-reads-api');
  const student = await apiLogin('student'); // a token that reaches the attacker page (the read is the point)

  // --- Step 1 ----------------------------------------------------------------------------------
  await page.goto(ATTACKER);
  await caption(page, 'STEP 1', `This browser is on ${ATTACKER} — an attacker-controlled page. We are NOT on nosotros.`);
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'on attacker origin');

  // --- Step 2: show the CORS headers for this foreign origin -----------------------------------
  await caption(page, 'STEP 2', 'What does the nosotros API send back to this foreign origin?');
  const headers = await page.evaluate(
    async ([base, token]) => {
      try {
        const res = await fetch(`${base}/api/users/self-check`, {
          method: 'GET',
          headers: { authorization: `Bearer ${token}` },
          mode: 'cors'
        });
        return { ok: true, acao: res.headers.get('access-control-allow-origin'), status: res.status };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    },
    [BASE, student.token] as const
  );
  await panel(
    page,
    `<div style="font:700 18px system-ui;margin-bottom:8px">Cross-origin request from ${ATTACKER}</div>` +
      `<pre style="background:#f4f4f4;padding:12px;border-radius:6px;white-space:pre-wrap">${JSON.stringify(headers, null, 2)}</pre>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT + 1000);
  await shots.shot(page, 'cors headers reflected');

  // --- Step 3: the real test — can the attacker page READ an authenticated response? -----------
  await caption(page, 'STEP 3', 'Can this attacker page actually READ an authenticated nosotros response?');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'about to read cross-origin');

  const read = await page.evaluate(
    async ([base, token, studentId]) => {
      try {
        const res = await fetch(`${base}/api/users/${studentId}`, {
          method: 'GET',
          headers: { authorization: `Bearer ${token}` },
          mode: 'cors'
        });
        const body = await res.json().catch(() => ({}));
        const rec = (body.data ?? body.user ?? body) as Record<string, unknown>;
        const fields = ['id', 'username', 'role', 'org_id', 'school_id', 'start_date'];
        const seen = Object.fromEntries(fields.filter(k => k in rec).map(k => [k, rec[k]]));
        return { blocked: false, status: res.status, seen };
      } catch (e) {
        return { blocked: true, error: String(e) };
      }
    },
    [BASE, student.token, student.userId] as const
  );

  // --- Result ----------------------------------------------------------------------------------
  if (read.blocked) {
    await caption(page, 'RESULT', 'The browser BLOCKED the cross-origin read — the API is safe against this path.', 'good');
    await panel(
      page,
      `<div style="font:700 18px system-ui;color:#0a7d33;margin-bottom:8px">Read blocked by the browser ✅</div>` +
        `<div>The browser's CORS boundary prevented ${ATTACKER} from reading the authenticated response.</div>` +
        `<pre style="background:#f4f4f4;padding:12px;border-radius:6px;white-space:pre-wrap;margin-top:10px">${read.error}</pre>`,
      '#0a7d33'
    );
  } else {
    await caption(page, 'RESULT', `LEAK — ${ATTACKER} READ the authenticated response (HTTP ${read.status}).`, 'bad');
    const rows = Object.entries(read.seen ?? {})
      .map(
        ([k, v]) =>
          `<tr><td style="padding:4px 14px 4px 0;color:#b00020;font-weight:600">${k}</td>` +
          `<td style="padding:4px 0;font-family:ui-monospace,Consolas,monospace">${String(v)}</td></tr>`
      )
      .join('');
    await panel(
      page,
      `<div style="font:700 18px system-ui;color:#b00020;margin-bottom:6px">Attacker site read the API ❌ (HTTP ${read.status})</div>` +
        `<div style="margin-bottom:12px;color:#444">A page on ${ATTACKER} read a nosotros user record. A correct ` +
        `CORS policy would make the browser refuse this.</div><table>${rows}</table>`,
      '#b00020'
    );
  }
  await page.waitForTimeout(3000);
  await shots.shot(page, read.blocked ? 'read blocked' : 'attacker read the api');
  await page.waitForTimeout(3000);

  // Save evidence BEFORE asserting.
  await page.screenshot({ path: 'artifacts/nosotros/vuln-cors-demo.png' });
  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // FAIL-ON-VULN: a foreign origin must NOT be able to read an authenticated response.
  expect(read.blocked, `${ATTACKER} must NOT be able to read an authenticated nosotros response`).toBe(true);
});
