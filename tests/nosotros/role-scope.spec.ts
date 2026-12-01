import { expect, test } from '@playwright/test';
import { api, apiArray, apiLogin, apiUnwrap, logBug, type ApiSession } from './helpers.js';

// Parent & placement-admin API scope — two roles never put in an authz matrix (api-endpoints.ts and
// da-endpoints.ts cover student/teacher/admin and the DA). Asserts the secure boundaries that hold as
// green invariants, and flags over-scope behaviour as soft fail-on-vuln findings. Read-only.
// npm run test:rolescope:nosotros
//
// Note: cross-user record reads and district list/record reads return 200 to these roles too, but
// those are the platform's accepted behaviour (see api-authz-matrix / da-api-authz), so they are not
// re-flagged here.

const SECRET_RE = /"(?:password|plain|pwd|secret|hash)"\s*:\s*"[^"]+"/i;

test.describe('Parent & placement-admin API scope', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let parent: ApiSession, placement: ApiSession, admin: ApiSession, teacher: ApiSession, student: ApiSession;
  const ids = { childId: '', orgId: '', classId: '', teacherId: '' };

  test.beforeAll(async () => {
    [parent, placement, admin, teacher, student] = await Promise.all([
      apiLogin('parent'),
      apiLogin('placementadmin'),
      apiLogin('superadmin'),
      apiLogin('teacher'),
      apiLogin('student')
    ]);
    const prec = apiUnwrap((await api('GET', `/users/${parent.userId}`, admin)).body) as Record<string, unknown>;
    ids.childId = String(((prec.linked_student ?? {}) as Record<string, unknown>).id ?? '');
    ids.orgId = String(prec.org_id ?? '');
    ids.teacherId = teacher.userId;
    const classes = apiArray(apiUnwrap((await api('GET', `/users/${student.userId}/classes?view=list`, admin)).body));
    ids.classId = String(classes[0]?.id ?? '');
  });

  // ---- Parent: the boundaries that must hold -----------------------------------------------------
  test('a parent reads its own child but cannot list users, reveal passwords, or read a gradebook', async () => {
    expect(ids.childId, 'the parent has a linked child').toBeTruthy();
    expect((await api('GET', `/users/${ids.childId}`, parent)).status, "parent reads its own child's record").toBe(200);
    expect(
      (await api('GET', `/users?org_id=${ids.orgId}&source=2&role=teacher&page=1&page_size=5`, parent)).status,
      'a parent cannot list users'
    ).toBe(403);
    expect(
      (await api('GET', `/users/${ids.teacherId}/password-reveal`, parent)).status,
      "a parent cannot reveal a user's password"
    ).toBe(403);
    expect(
      (await api('GET', `/classes/${ids.classId}/gradebook/init?limit=1`, parent)).status,
      'a parent cannot read a class gradebook'
    ).toBe(403);
  });

  // ---- Placement-admin: the boundary that holds --------------------------------------------------
  test('a placement-admin cannot read a class gradebook', async () => {
    expect((await api('GET', `/classes/${ids.classId}/gradebook/init?limit=1`, placement)).status).toBe(403);
  });

  // ---- Placement-admin: over-scope findings (soft fail-on-vuln) ----------------------------------
  test('FINDING: a placement-admin stays within its "Home + Placement Exams" scope', async () => {
    // 1) It should not read the full admin dashboard.
    const dash = await api('GET', '/admin-dashboard/overview', placement);
    if (dash.status >= 200 && dash.status < 300)
      logBug(
        'API: a placement-exam admin can read the full admin dashboard',
        `GET /api/admin-dashboard/overview as the placement-admin returned ${dash.status}. Its menu is "Home + ` +
          `Placement Exams only", so admin-dashboard data is out of scope (broken function-level authorization).`
      );
    expect.soft(dash.status, 'placement-admin should not read admin-dashboard/overview (expected 403)').toBe(403);

    // 2) The user-list it can pull should not contain plaintext passwords.
    const list = await api('GET', `/users?org_id=${ids.orgId}&source=2&role=teacher&page=1&page_size=5`, placement);
    const listLeaks = SECRET_RE.test(JSON.stringify(list.body));
    if (listLeaks)
      logBug(
        'API: the user-list returns plaintext passwords to a placement-admin',
        `GET /api/users?...role=teacher as the placement-admin returned a plaintext "password" field. Passwords ` +
          `are stored/returned in recoverable plaintext and exposed to a limited role.`
      );
    expect.soft(listLeaks, 'the user-list must not expose plaintext passwords to a placement-admin').toBe(false);

    // 3) It should not be able to reveal another user's plaintext password.
    const reveal = await api('GET', `/users/${ids.teacherId}/password-reveal`, placement);
    const plain = (apiUnwrap(reveal.body) as Record<string, unknown>).plain;
    const gotPlain = reveal.status >= 200 && reveal.status < 300 && !!plain;
    if (gotPlain)
      logBug(
        'API: a placement-admin can reveal a user’s plaintext password',
        `GET /api/users/{teacher}/password-reveal as the placement-admin returned ${reveal.status} with a plaintext ` +
          `password. Password reveal should be limited to full admins, not a placement-exam admin.`
      );
    expect.soft(gotPlain, 'a placement-admin should not obtain a plaintext password').toBe(false);
  });
});
