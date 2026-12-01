import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { api, apiContext, logBug, nosotrosTest, settle, type ApiSession, type NosotrosIds } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO — file-upload abuse against the presign endpoint (/api/uploads/files/presign).
// Run so you can watch:  npm run test:uploadabuse:nosotros:headed
//
// Uploads use presigned S3 URLs: the client asks POST /api/uploads/files/presign for a URL, then PUTs
// the file straight to S3. Requesting a presign stores NOTHING, so every probe here is non-mutating.
//
//   STEP 1  a benign PNG is accepted (200, presigned).
//   STEP 2  dangerous types (HTML, SVG, EXE, PHP, JS, and a .png-named text/html mismatch) are all
//           rejected (400 "Invalid or unsupported file mime type") — the SVG/HTML XSS vectors can't
//           get a URL.
//   STEP 3  a 9 GB file (400, >300 MB cap) and a zero-byte file (400) are rejected; no token -> 401.
//   STEP 4  FINDING: a STUDENT can presign into admin/content modules ("books", "settings") — the
//           upload location is not scoped to the caller's role (broken function-level authz).
//
// FAIL-ON-VULN: the hardening in steps 1-3 must hold (hard asserts). Step 4 is a soft finding.

const { test } = nosotrosTest('teacher', 'upload-abuse');
const BEAT = 2400;
const PRESIGN = '/uploads/files/presign';
const vp = (path: string) => `assignments/${randomUUID()}/${path}`; // a valid module path
const body = (path: string, mimeType: string, size = 2048) => ({ path, fileName: path.split('/').pop(), mimeType, size });

test('DEMO: file-upload abuse is blocked at the presign endpoint (with one authz finding)', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('upload-abuse');
  const ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds } =
    await apiContext();

  await page.goto('https://dev.nosotrosonline.com/teacher/home').catch(() => {});
  await settle(page, 1500);
  await caption(page, 'STEP 1', 'Uploads use presigned S3 URLs. What file types will the server hand a URL for?');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'intro');

  // --- STEP 1: benign png accepted ---------------------------------------------------------------
  const benign = await api('POST', PRESIGN, ctx.teacher, body(vp('qa.png'), 'image/png'));
  await caption(page, 'STEP 1', 'A normal image is accepted — it gets a presigned upload URL.', 'info');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">POST /api/uploads/files/presign — image/png</div>` +
      `<div>Result: <span style="color:#0b3d91;font-weight:700">HTTP ${benign.status}${benign.status === 200 ? ' — presigned ✓' : ''}</span></div>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'benign accepted');

  // --- STEP 2: dangerous types rejected ----------------------------------------------------------
  const dangerous: [string, string, string][] = [
    ['HTML', 'evil.html', 'text/html'],
    ['SVG (XSS)', 'x.svg', 'image/svg+xml'],
    ['EXE', 'x.exe', 'application/octet-stream'],
    ['PHP', 'shell.php', 'application/x-httpd-php'],
    ['JS', 'x.js', 'application/javascript'],
    ['.png name + text/html type', 'tricky.png', 'text/html']
  ];
  const dres = [] as { label: string; status: number; blocked: boolean }[];
  for (const [label, name, mt] of dangerous) {
    const r = await api('POST', PRESIGN, ctx.teacher, body(vp(name), mt));
    dres.push({ label, status: r.status, blocked: r.status === 400 });
  }
  const allBlocked = dres.every(d => d.blocked);
  await caption(page, 'STEP 2', 'Dangerous file types are refused a URL — they can never reach storage.', allBlocked ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Dangerous types → presign</div>` +
      `<table style="border-collapse:collapse">${dres
        .map(d => `<tr><td style="padding:3px 16px 3px 0">${d.label}</td><td style="padding:3px 0">${verdict(d.blocked, d.status)}</td></tr>`)
        .join('')}</table>`,
    allBlocked ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 800);
  await shots.shot(page, `dangerous types ${allBlocked ? 'blocked' : 'LEAKED'}`);

  // --- STEP 3: size cap + empty + no token -------------------------------------------------------
  const huge = await api('POST', PRESIGN, ctx.teacher, body(vp('big.png'), 'image/png', 9_000_000_000));
  const empty = await api('POST', PRESIGN, ctx.teacher, body(vp('empty.png'), 'image/png', 0));
  const anon = await api('POST', PRESIGN, null, body(vp('qa.png'), 'image/png'));
  const sizeOk = huge.status === 400 && empty.status === 400 && anon.status === 401;
  await caption(page, 'STEP 3', 'Size is capped (300 MB), empty files are refused, and a token is required.', sizeOk ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Limits</div>` +
      `<div>9 GB file → ${verdict(huge.status === 400, huge.status)} <span style="color:#444">(>300 MB cap)</span></div>` +
      `<div>zero-byte file → ${verdict(empty.status === 400, empty.status)}</div>` +
      `<div>no token → ${verdict(anon.status === 401, anon.status)}</div>`,
    sizeOk ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, 'limits enforced');

  // --- STEP 4: FINDING — a student can presign to admin/content modules --------------------------
  const sensitive = ['books', 'settings'];
  const sres = [] as { mod: string; status: number }[];
  for (const mod of sensitive) {
    const r = await api('POST', PRESIGN, ctx.student, body(`${mod}/${randomUUID()}/qa.png`, 'image/png'));
    sres.push({ mod, status: r.status });
  }
  const studentCanReachSensitive = sres.filter(s => s.status === 200).map(s => s.mod);
  if (studentCanReachSensitive.length)
    logBug(
      'API: a student can get a presigned upload URL for admin/content modules',
      `POST /api/uploads/files/presign as the student returned 200 for module(s): ${studentCanReachSensitive.join(', ')}. ` +
        `The presign validates module + mime type + size but NOT the caller's role, so any user can obtain an upload ` +
        `URL into content areas like "books"/"settings". Low severity (mime allow-list + 300 MB cap + uuid path), but ` +
        `the upload location should be scoped to the role.`
    );
  await caption(page, 'STEP 4', 'FINDING: a STUDENT can presign uploads into admin/content modules.', studentCanReachSensitive.length ? 'bad' : 'good');
  await panel(
    page,
    `<div style="font:700 17px system-ui;color:${studentCanReachSensitive.length ? '#b00020' : '#0a7d33'};margin-bottom:6px">Student → sensitive modules</div>` +
      `<table style="border-collapse:collapse">${sres
        .map(
          s =>
            `<tr><td style="padding:3px 16px 3px 0">${s.mod}</td><td style="padding:3px 0">${
              s.status === 200
                ? `<span style="color:#b00020;font-weight:700">PRESIGNED (HTTP 200) ❌</span>`
                : `<span style="color:#0a7d33;font-weight:700">REFUSED (HTTP ${s.status}) ✅</span>`
            }</td></tr>`
        )
        .join('')}</table>` +
      `<div style="margin-top:8px;color:#444">mime + size are enforced, but the upload location is not scoped to the caller's role.</div>`,
    studentCanReachSensitive.length ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 1200);
  await shots.shot(page, `student sensitive modules ${studentCanReachSensitive.length ? 'ALLOWED' : 'blocked'}`);

  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // Hardening MUST hold (hard asserts).
  expect(benign.status, 'a benign image is accepted (presigned)').toBe(200);
  expect(allBlocked, 'every dangerous file type is refused a presigned URL (400)').toBe(true);
  expect(huge.status, 'an oversized file is refused (300 MB cap)').toBe(400);
  expect(empty.status, 'a zero-byte file is refused').toBe(400);
  expect(anon.status, 'presign requires a token').toBe(401);
  // Finding (soft): a student should not be able to presign into admin/content modules.
  for (const s of sres)
    expect.soft(s.status, `a student should not presign into the "${s.mod}" module (got ${s.status})`).toBe(403);
});
