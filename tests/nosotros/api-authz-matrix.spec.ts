import { expect, test } from '@playwright/test';
import { api, apiContext, type ApiSession, type NosotrosIds } from './helpers.js';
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

      // 2-5) Each role is allowed (2xx) or denied (4xx), per the matrix baked from the live site.
      // Cross-user record reads (a student reading another user's record) are an accepted platform
      // feature, so the expectation is simply what the live site does (ep.allow).
      for (const role of ['student', 'teacher2', 'teacher', 'admin'] as AuthedRole[]) {
        const r = await api(ep.method, path, sessions[role]);
        const allowed = r.status >= 200 && r.status < 300;
        const expected = ep.allow[role];
        expect.soft(allowed, `${ep.name}: ${role} ${expected ? 'allowed' : 'denied'} (got ${r.status})`).toBe(expected);
      }
    });
  }
});
