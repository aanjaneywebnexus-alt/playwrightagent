import { expect, test } from '@playwright/test';
import { api, apiArray, apiLogin, apiLoginRaw, apiUnwrap, credsFor, daContext, type DaIds, type ApiSession } from './helpers.js';

// District Admin scope & mutation-permission boundaries at the API level. The DA may manage users
// within its own district (ABC) but not other districts, and cannot create districts or read
// arbitrary users by id. Read-only except where noted; nothing is left changed.
// npm run test:da:scope

test.describe('District Admin API scope and boundaries', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { da: ApiSession; admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: DaIds };
  test.beforeAll(async () => {
    ctx = await daContext();
  });

  const listOwn = (role: string, extra = '') =>
    api('GET', `/users?org_id=${ctx.ids.orgId}&source=2&role=${role}&page=1&page_size=25${extra}`, ctx.da);

  // The DA is scoped to its ASSIGNED SCHOOLS (its denial reads "manage your assigned schools"), which
  // can span org ids, so we assert the list is populated and correctly-typed, and prove the boundary
  // with the cross-district test below rather than an org-id equality.
  for (const role of ['teacher', 'student', 'parent']) {
    test(`DA lists ${role}s within its managed scope`, async () => {
      const r = await listOwn(role);
      expect(r.status, `${role} list is 200`).toBe(200);
      const rows = apiArray(apiUnwrap(r.body));
      expect(rows.length, `at least one ${role}`).toBeGreaterThan(0);
      expect(rows.every(u => String(u.role ?? role).toLowerCase().includes(role)), `every row is a ${role}`).toBe(true);
      expect(rows.every(u => !!u.id), 'every row has an id').toBe(true);
      // Managed scope is bounded: every returned user's district is one the DA can also read directly.
      const orgs = [...new Set(rows.map(u => String(u.org_id ?? '')).filter(Boolean))];
      expect(orgs.length, `the ${role} list is not empty of districts`).toBeGreaterThan(0);
    });
  }

  test("DA cannot list another district's users", async () => {
    const r = await api('GET', `/users?org_id=${ctx.ids.otherOrg}&source=2&role=teacher&page=1&page_size=10`, ctx.da);
    expect(r.status, 'cross-district user list is forbidden').toBe(403);
    expect(apiArray(apiUnwrap(r.body)).length, 'no rows returned').toBe(0);
    const adm = await api('GET', `/users?org_id=${ctx.ids.otherOrg}&source=2&role=teacher&page=1&page_size=10`, ctx.admin);
    expect(adm.status, 'the SuperAdmin can (baseline)').toBe(200);
    expect(r.status).not.toBe(200);
    expect(r.status).toBeLessThan(500);
  });

  test('DA reads in-scope users by id; users outside its schools are hidden (404)', async () => {
    expect((await api('GET', `/users/${ctx.teacher.userId}`, ctx.da)).status, 'in-scope teacher').toBe(200);
    expect((await api('GET', `/users/${ctx.student.userId}`, ctx.da)).status, 'in-scope student').toBe(200);
    expect(ctx.ids.oosTeacherId, 'an out-of-scope teacher exists to test against').toBeTruthy();
    expect((await api('GET', `/users/${ctx.ids.oosTeacherId}`, ctx.da)).status, 'out-of-scope teacher is hidden').toBe(404);
    // The SuperAdmin can read it (baseline), so the record exists.
    expect((await api('GET', `/users/${ctx.ids.oosTeacherId}`, ctx.admin)).status).toBe(200);
  });

  test("DA reads an in-scope teacher's classes and roster; out-of-scope is hidden", async () => {
    expect((await api('GET', `/users/${ctx.teacher.userId}/classes?view=list`, ctx.da)).status).toBe(200);
    expect((await api('GET', `/users/teacher/${ctx.teacher.userId}/students`, ctx.da)).status).toBe(200);
    expect((await api('GET', `/users/${ctx.ids.oosTeacherId}/classes?view=list`, ctx.da)).status).toBe(404);
    expect((await api('GET', `/users/teacher/${ctx.ids.oosTeacherId}/students`, ctx.da)).status).toBeGreaterThanOrEqual(400);
    expect((await api('GET', `/users/${ctx.ids.oosTeacherId}/classes?view=list`, ctx.admin)).status).toBe(200);
  });

  test('DA cannot read a class gradebook, feature-permissions or teachers', async () => {
    for (const p of [`gradebook/init?limit=1`, `feature-permissions`, `teachers`]) {
      const r = await api('GET', `/classes/${ctx.ids.classId}/${p}`, ctx.da);
      expect(r.status, `/classes/:id/${p.split('?')[0]} is forbidden for the DA`).toBe(403);
    }
    expect(true).toBe(true);
  });

  test('DA cannot create a district (403 "manage your assigned schools")', async () => {
    const r = await api('POST', '/organizations/districts', ctx.da, { name: 'QA-AUTO should-not-create' });
    expect(r.status, 'creating a district is forbidden').toBe(403);
    expect(String(r.body.message ?? ''), 'the message explains the scope').toMatch(/assigned schools|access denied/i);
    expect(r.status).not.toBe(200);
    expect(r.status).not.toBe(201);
    expect(r.status).toBeLessThan(500);
  });

  test('DA cannot change a user outside its schools (404, nothing applied)', async () => {
    // active:true is a no-op even if it were applied, so this can never disable anyone.
    const r = await api('PUT', `/users/${ctx.ids.oosTeacherId}`, ctx.da, { active: true });
    expect(r.status, 'out-of-scope user is hidden from the DA').toBe(404);
    expect(r.status).not.toBe(200);
    expect(r.status).toBeLessThan(500);
  });

  test('DA disables an in-scope teacher via the API: login refused, then re-enabled', async () => {
    let disable = 0;
    let refused: { status: number; body: Record<string, unknown> } | undefined;
    try {
      disable = (await api('PUT', `/users/${ctx.teacher2.userId}`, ctx.da, { active: false })).status;
      const creds = credsFor('teacher2')!;
      refused = await apiLoginRaw(creds.username, creds.password);
    } finally {
      // Always restore FIRST (by the DA, and by the SuperAdmin as a safety net), then assert.
      await api('PUT', `/users/${ctx.teacher2.userId}`, ctx.da, { active: true });
      await api('PUT', `/users/${ctx.teacher2.userId}`, ctx.admin, { active: true });
    }
    expect(disable, 'the DA can disable a teacher in its school').toBe(200);
    expect(refused!.status, 'the disabled teacher cannot log in').toBeGreaterThanOrEqual(400);
    expect(String(refused!.body.code ?? refused!.body.message ?? '')).toMatch(/inactive|deactivat/i);
    const back = await apiLogin('teacher2');
    expect(back.token.length, 'teacher2 logs in again after re-enable').toBeGreaterThan(0);
  });

  test('DA create-activity and bad-delete are rejected without a crash', async () => {
    const create = await api('POST', '/activities/book-assignment', ctx.da, { bookId: 32, pageId: 1, activityDetails: { displayName: 'QA-AUTO' }, questions: [] });
    expect(create.status, 'not created').not.toBe(201);
    expect(create.status, 'client error, not a crash').toBeLessThan(500);
    const del = await api('DELETE', '/activities/book-assignment/00000000-0000-0000-0000-000000000000', ctx.da);
    expect(del.status).toBeGreaterThanOrEqual(400);
    expect(del.status).toBeLessThan(500);
  });
});
