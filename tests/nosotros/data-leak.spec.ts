import { expect, test } from '@playwright/test';
import { api, apiLogin, apiUnwrap, logBug, type ApiSession } from './helpers.js';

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

// Fields a student must never receive about another user.
const CROSS_USER_FIELDS = [
  'email',
  'phone',
  'org_id',
  'school_id',
  'start_date',
  'end_date',
  'grade',
  'schoology_id',
  'canvas_id',
  'clever_id',
  'google_id',
  'classlink_id'
] as const;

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

  test("FLAGGED: a student can read a teacher's record it does not own (should be 403)", async () => {
    const r = await api('GET', `/users/${teacher.userId}`, student);
    const rec = apiUnwrap(r.body);

    const leaked = CROSS_USER_FIELDS.filter(k => rec[k] !== undefined && rec[k] !== null && rec[k] !== '');
    const secretField = Object.keys(rec).find(k => SECRET_RE.test(k) && rec[k]);

    // Invariant that must ALWAYS hold, fixed or not: no secret is ever returned on this path.
    expect(secretField, `no password/secret field is returned (saw: ${secretField ?? 'none'})`).toBeUndefined();

    if (r.status === 200) {
      logBug(
        "API: a student can read another user's record (broken object-level authorization)",
        `GET /api/users/{teacherId} as the student (lowest-privilege role) returned 200; it must be 403.\n` +
          `Attacker (student) id: ${student.userId}\n` +
          `Victim (teacher) id:   ${teacher.userId}\n` +
          `Leaked fields for this victim: ${leaked.join(', ') || '(none of the cross-user set were populated)'}.\n` +
          `No password/hash is exposed on this endpoint. Other users may have email or LMS link ids ` +
          `populated, which the same endpoint would expose to any authenticated student. ` +
          `Ids are UUIDv5 (not sequential), so bulk enumeration needs ids learned elsewhere ` +
          `(rosters, submissions, class data).`
      );
      test.info().annotations.push({
        type: 'security',
        description: `BOLA: student read teacher record; leaked [${leaked.join(', ')}]. See BUGS.md.`
      });
    }

    // SECURITY GATE: a student reading another user's record MUST be forbidden. This FAILS while the
    // server leaks (today it returns 200 with the fields above) and turns green once it returns 403.
    expect(r.status, "a student must NOT be able to read another user's record (expected 403)").toBe(403);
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
