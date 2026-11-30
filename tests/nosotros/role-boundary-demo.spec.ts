import { expect, type Page } from '@playwright/test';
import { api, apiArray, apiLogin, apiUnwrap, BASE, logBug, nosotrosTest, settle, type ApiSession } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO of two role-boundary findings from the 2026-11-30 sweep. For showing to people.
// Run so you can watch:  npm run test:boundary:nosotros:headed
//
//   A. The admin dashboard widget GET /api/admin-dashboard/unregistered-google-logins returns HTTP 400
//      and leaks the raw database error (Prisma, table/column name, Postgres code 42703) to the client.
//   B. A plain TEACHER and the PLACEMENT EXAM ADMIN can read ANOTHER district's student list (cross-
//      tenant). A District Admin is correctly scoped (403) — shown as the "this is what secure looks
//      like" contrast.
//
// FAIL-ON-VULN: evidence (captions, panels, screenshots, BUGS.md) is saved first, then each test FAILS
// while the bug is live and turns green once it is fixed. Read-only: no site data is changed.

const { test } = nosotrosTest('superadmin', 'role-boundary');
test.describe.configure({ mode: 'default', timeout: 180_000 });
test.use({ trace: 'off', video: 'off', viewport: { width: 1500, height: 900 } });

const BEAT = 2300;
const ABC_ORG = 'ea29cf5e-7cfb-5892-890c-8bdc04962a7e';
const DASH = '/admin-dashboard/unregistered-google-logins?window=24h&page=1&page_size=10';
const LEAK = /prisma|42703|does not exist|meta_data|Database schema is missing|column /i;
const mask = (s: string) => (!s ? '—' : s.length <= 2 ? '••' : `${s[0]}${'•'.repeat(Math.min(s.length - 1, 8))}`);
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

const KINDS = ['student', 'teacher', 'parent'] as const;
type Kind = (typeof KINDS)[number];

/** A list of another district's users of one kind. */
async function listKind(s: ApiSession, orgId: string, kind: Kind) {
  const r = await api('GET', `/users?org_id=${orgId}&source=2&role=${kind}&page=1&page_size=5`, s);
  return { status: r.status, rows: apiArray(apiUnwrap(r.body)) };
}

/**
 * Pick a real, non-ABC district that has students, teachers AND parents, so the cross-tenant read
 * covers every user type. Falls back to a students-only district if none is fully populated.
 */
async function findOtherDistrict(admin: ApiSession): Promise<{ id: string; name: string }> {
  const list = apiArray(
    apiUnwrap((await api('GET', '/organizations/districts?page=1&page_size=40&source=2', admin)).body)
  );
  let fallback: { id: string; name: string } | null = null;
  for (const org of list.slice(0, 20)) {
    const id = String(org.id);
    if (id === ABC_ORG) continue;
    const name = String(org.display_name ?? org.displayName ?? id);
    const students = (await listKind(admin, id, 'student')).rows.length;
    if (!students) continue;
    if (!fallback) fallback = { id, name };
    const parents = (await listKind(admin, id, 'parent')).rows.length;
    if (parents > 0) return { id, name };
  }
  if (fallback) return fallback;
  throw new Error('no non-ABC district with students found');
}

// =====================================================================================================
// A. Admin dashboard widget: 400 + database-internals leak
// =====================================================================================================

test('DEMO A: an admin dashboard call fails with a raw database error (info disclosure)', async ({ page }) => {
  const shots = makeShots('dashboard-db-error-leak');
  const admin = await apiLogin('superadmin');

  await page.goto(`${BASE}/home`);
  await settle(page, 1500);
  await caption(
    page,
    'A · 1',
    'SuperAdmin dashboard. One of its widgets calls an admin-dashboard endpoint on every load.'
  );
  await panel(page, `We will call that endpoint directly:<br><code>GET /api${DASH.split('?')[0]}</code>`, '#0b3d91');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'admin dashboard');

  // SuperAdmin — the broken widget + the leak.
  const r = await api('GET', DASH, admin);
  const body = JSON.stringify(r.body);
  const leaks = LEAK.test(body);
  const msg = String((r.body as Record<string, unknown>).message ?? '');
  const detail = String((r.body as Record<string, unknown>).detail ?? '');
  const code = String((r.body as Record<string, unknown>).code ?? '');
  await caption(
    page,
    'A · 2',
    `The endpoint answers HTTP ${r.status} — and the body spills the database internals.`,
    'bad'
  );
  await panel(
    page,
    `<div style="font:700 15px system-ui;margin-bottom:6px">GET /api${DASH.split('?')[0]} → ${r.status}</div>` +
      `<pre style="margin:0;white-space:pre-wrap;color:#b00020">${esc(JSON.stringify({ message: msg, code, detail }, null, 1))}</pre>` +
      `<div style="margin-top:8px">${verdict(!leaks, r.status)} — ` +
      `${leaks ? 'leaks the ORM (Prisma), a table/column name and the Postgres error code to the client.' : 'no internal details exposed.'}</div>`,
    leaks ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 800);
  await shots.shot(page, 'superadmin db error leak');

  // Placement exam admin hits the same leak (and shouldn't even reach an admin endpoint).
  const pa = await apiLogin('placementadmin');
  const rp = await api('GET', DASH, pa);
  const paLeaks = LEAK.test(JSON.stringify(rp.body));
  // A non-admin (student) is correctly refused — the "handled" contrast.
  const student = await apiLogin('student');
  const rs = await api('GET', DASH, student);
  await caption(
    page,
    'A · 3',
    'Same leak for the Placement exam admin. A student is correctly refused (no leak).',
    paLeaks ? 'bad' : 'good'
  );
  await panel(
    page,
    `<b>Placement exam admin:</b> ${rp.status} ${paLeaks ? '<span style="color:#b00020;font-weight:700">same DB leak ❌</span>' : 'no leak'}<br>` +
      `<b>Student:</b> ${rs.status} — "${esc(String((rs.body as Record<string, unknown>).message ?? '').slice(0, 60))}" ` +
      `<span style="color:#0a7d33;font-weight:700">(correctly refused ✅)</span>`,
    paLeaks ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, 'placement admin same leak');

  if (leaks || paLeaks)
    logBug(
      'API: admin-dashboard/unregistered-google-logins returns 400 and leaks DB internals',
      `GET /api${DASH} returned ${r.status} with a raw database error: message="${msg}" code="${code}" detail="${detail}". ` +
        `It exposes the ORM, a table/column name and the Postgres error code. Same leak for the Placement exam admin (${rp.status}). ` +
        `The widget is also broken (pending migration). A student is correctly refused (${rs.status}).`
    );
  await shots.strip(page);

  // FAIL-ON-VULN: the API must not leak DB internals, and the widget should not 400 for an admin.
  expect.soft(leaks, 'SuperAdmin: the response must not expose database internals').toBe(false);
  expect.soft(paLeaks, 'Placement exam admin: the response must not expose database internals').toBe(false);
  expect.soft(r.status, 'the dashboard widget must not return a 400 server error to an admin').not.toBe(400);
});

// =====================================================================================================
// B. Cross-district user-list read (broken tenant scoping)
// =====================================================================================================

test("DEMO B: a Teacher and a Placement admin can read ANOTHER district's whole roster", async ({ page }) => {
  const shots = makeShots('cross-district-user-list');
  const admin = await apiLogin('superadmin');
  const other = await findOtherDistrict(admin);

  await page.goto(`${BASE}/home`);
  await settle(page, 1500);
  await caption(page, 'B · 1', `Every account lives in one district. Here, "${esc(other.name)}" is NOT ours (ABC).`);
  await panel(
    page,
    `The test: can a low-privilege role in ABC list the <b>students, teachers AND parents</b> of ` +
      `<b>${esc(other.name)}</b>?<br><code>GET /api/users?org_id=&lt;${esc(other.name)}&gt;&role=student|teacher|parent</code>`,
    '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'setup');

  // Read every user type of the foreign district as one account.
  const read = async (account: 'teacher' | 'placementadmin' | 'districtadmin') => {
    const s = await apiLogin(account);
    const per: Record<Kind, { status: number; n: number }> = {} as never;
    let sample = '';
    for (const k of KINDS) {
      const { status, rows } = await listKind(s, other.id, k);
      per[k] = { status, n: rows.length };
      const u = rows[0] as Record<string, unknown> | undefined;
      if (u && !sample) {
        const name = `${String(u.first_name ?? u.firstName ?? '')} ${String(u.last_name ?? u.lastName ?? '')}`.trim();
        const phone = String(u.phone ?? '');
        sample = `${k}: ${mask(String(u.username ?? ''))} — ${esc(name)}${phone ? `, ☎ ${mask(phone)}` : ''}`;
      }
    }
    const total = KINDS.reduce((a, k) => a + per[k].n, 0);
    const blockedEverywhere = KINDS.every(k => per[k].status === 403 || per[k].status === 404);
    const counts = KINDS.map(k => `${k}s ${per[k].n}`).join(', ');
    return { per, total, blockedEverywhere, counts, sample };
  };

  // Attacker role 1: a plain Teacher.
  const teacher = await read('teacher');
  await caption(
    page,
    'B · 2',
    `A plain TEACHER in ABC pulls ${esc(other.name)}'s entire roster…`,
    teacher.total ? 'bad' : 'good'
  );
  await panel(
    page,
    `<b>Teacher</b> → ${verdict(teacher.total === 0, 200)}<br>Rows from another district: <b>${esc(teacher.counts)}</b>` +
      `${teacher.sample ? `<br><span style="color:#555">e.g. <code>${teacher.sample}</code> — parent phone numbers included</span>` : ''}`,
    teacher.total ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 800);
  await shots.shot(page, 'teacher reads whole roster');

  // Attacker role 2: the Placement exam admin ("Placement Exams only").
  const pa = await read('placementadmin');
  await caption(
    page,
    'B · 3',
    `The PLACEMENT EXAM ADMIN ("Placement Exams only") pulls the same roster…`,
    pa.total ? 'bad' : 'good'
  );
  await panel(
    page,
    `<b>Placement exam admin</b> → ${verdict(pa.total === 0, 200)}<br>Rows from another district: <b>${esc(pa.counts)}</b>` +
      `<br><span style="color:#555">Its sub-role is "Home + Placement Exams only", yet the API hands it an admin user list across districts.</span>`,
    pa.total ? '#b00020' : '#0a7d33'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, 'placement admin reads whole roster');

  // District Admin: correctly scoped on every kind — the contrast.
  const da = await read('districtadmin');
  await caption(
    page,
    'B · 4',
    `For comparison, a District Admin is blocked on every user type.`,
    da.blockedEverywhere ? 'good' : 'bad'
  );
  await panel(
    page,
    `<b>District Admin</b> → ${verdict(da.blockedEverywhere, da.per.student.status)}<br>` +
      `${da.blockedEverywhere ? 'Tenant scoping is enforced for this role on students, teachers and parents alike. This is how the other roles should behave.' : `leaked ${da.total} rows`}`,
    da.blockedEverywhere ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 600);
  await shots.shot(page, 'district admin correctly blocked');

  if (teacher.total || pa.total)
    logBug(
      'API: cross-district read reaches students, teachers AND parents (broken tenant scoping)',
      `GET /api/users?org_id=${other.id} (district "${other.name}") returned another district's roster to a plain ` +
        `Teacher (${teacher.counts}) and the Placement exam admin (${pa.counts}); parent rows include phone numbers. ` +
        `A District Admin is correctly blocked on every kind (${da.blockedEverywhere ? '403/404' : 'NOT blocked'}). ` +
        `The missing tenant check is global to these roles, not limited to the student list.`
    );
  await shots.strip(page);

  // FAIL-ON-VULN: neither low-privilege role may read ANY of another district's user types.
  expect.soft(teacher.total, "a Teacher must not read another district's roster (students+teachers+parents)").toBe(0);
  expect.soft(pa.total, "the Placement exam admin must not read another district's roster").toBe(0);
  // Sanity: the DA contrast must actually be enforced on every kind (not a false reassurance).
  expect.soft(da.blockedEverywhere, 'a District Admin is scoped out of another district on every user type').toBe(true);
});
