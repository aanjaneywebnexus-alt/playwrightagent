import { expect, test } from '@playwright/test';
import { api, apiContext, logBug, type ApiSession, type NosotrosIds } from './helpers.js';
import { ENDPOINTS, type AuthedRole } from './api-endpoints.js';

// One test per API endpoint; each asserts who may reach it: no token (401) plus the four roles
// (student, teacher2 = a non-member teacher, teacher = the owner, admin). Characterizes the live
// authorization rules so a regression (a role gaining or losing access) is caught.
// npm run test:authz:nosotros

test.describe('Nosotros API authorization matrix', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds };
  test.beforeAll(async () => {
    ctx = await apiContext();
  });

  for (const ep of ENDPOINTS) {
    test(`${ep.method} ${ep.name}`, async () => {
      const path = ep.path(ctx.ids);
      const sessions: Record<AuthedRole, ApiSession> = {
        student: ctx.student,
        teacher2: ctx.teacher2,
        teacher: ctx.teacher,
        admin: ctx.admin
      };

      // 1) No token is always rejected with 401.
      const anon = await api(ep.method, path, null);
      expect(anon.status, `${ep.name}: no token is 401`).toBe(401);

      // 2-5) Each role is allowed (2xx) or denied (4xx). The matrix is baked from the live site, EXCEPT
      // a student reading another user's record: that is a BOLA bug, so the expectation is "denied" and
      // this FAILS while the server allows it (FAIL-ON-VULN).
      const crossUser = /user record/.test(ep.name);
      for (const role of ['student', 'teacher2', 'teacher', 'admin'] as AuthedRole[]) {
        const r = await api(ep.method, path, sessions[role]);
        const allowed = r.status >= 200 && r.status < 300;
        const expected = crossUser && role === 'student' ? false : ep.allow[role];
        if (crossUser && role === 'student' && allowed)
          logBug(
            'API authz: a student can reach ' + ep.name,
            `GET ${path} returns 2xx to a student. A student should not read another user's record (BOLA).`
          );
        expect.soft(allowed, `${ep.name}: ${role} ${expected ? 'allowed' : 'denied'} (got ${r.status})`).toBe(expected);
      }
    });
  }
});
