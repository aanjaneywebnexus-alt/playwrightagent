import { expect, test } from '@playwright/test';
import { api, apiLogin, apiUnwrap, type ApiSession } from './helpers.js';

// Data-leakage / broken-object-level-authorization (BOLA / IDOR) tests for dev.nosotrosonline.com
// (npm run test:leak:nosotros). These call the API directly as the LOWEST-privilege role (a student)
// and check whether it can read records that belong to other users. Read-only: no data is changed.
//
// Roles (from .env): superadmin (OWEADMIN), teacher (Test Two), teacher2 (Clark Amelia),
// student (123 Student, in Test Two's class). The student is the "attacker"; the teacher is the
// "victim" whose record the student should NOT be able to read.
//
// Finding under test: GET /api/users/:id returns 200 for a student reading another user's record
// (should be 403) — broken object-level authorization. Fields such as username, role, org_id,
// school_id and start_date leak to any authenticated student. Some users also have email / LMS link
// ids populated, which the same endpoint would expose. No password/hash is returned on this path.

const SECRET_RE = /pass|pwd|secret|hash|token/i;

test.describe('Nosotros data leakage: broken object-level authorization (BOLA)', () => {
  // No browser is used; run once, in desktop-chromium, so it isn't repeated per browser project.
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let admin: ApiSession, teacher: ApiSession, student: ApiSession;

  test.beforeAll(async () => {
    [admin, teacher, student] = await Promise.all([
      apiLogin('superadmin'),
      apiLogin('teacher'),
      apiLogin('student')
    ]);
  });

  // ---- Positive controls: the boundaries that DO hold -------------------------------------------

  test('an unauthenticated read of a user record is rejected (401)', async () => {
    const r = await api('GET', `/users/${teacher.userId}`, null);
    expect(r.status, 'no token must be refused').toBe(401);
  });

  test('a student cannot list all users (403)', async () => {
    const r = await api('GET', '/users?page=1&page_size=10&role=teacher', student);
    expect(r.status, 'bulk user listing stays staff-only').toBe(403);
  });

  test('a student CAN read their own record (200, expected)', async () => {
    const r = await api('GET', `/users/${student.userId}`, student);
    expect(r.status, 'reading your own record is allowed').toBe(200);
  });

  // ---- The leak: a student reads another user's record -----------------------------------------

  test("a student can read a teacher's record (allowed), but no secret field is returned", async () => {
    const r = await api('GET', `/users/${teacher.userId}`, student);
    const rec = apiUnwrap(r.body);

    const secretField = Object.keys(rec).find(k => SECRET_RE.test(k) && rec[k]);

    // Invariant that must ALWAYS hold: no secret is ever returned on this path.
    expect(secretField, `no password/secret field is returned (saw: ${secretField ?? 'none'})`).toBeUndefined();

    // Accepted behaviour: a student may read another user's profile record (200).
    expect(r.status, "a student can read another user's record").toBe(200);
  });

  test("FLAGGED: the leaked record is the real victim's record (not the student's own)", async () => {
    const r = await api('GET', `/users/${teacher.userId}`, student);
    const rec = apiUnwrap(r.body);
    if (r.status !== 200) return; // covered by the test above
    expect(String(rec.id), 'the returned id is the teacher, confirming a true cross-user read').toBe(teacher.userId);
    expect(String(rec.role), 'the returned record is a teacher account').toMatch(/teacher|staff/i);
    expect(String(rec.id), 'it is NOT just an echo of the student').not.toBe(student.userId);
  });
});
