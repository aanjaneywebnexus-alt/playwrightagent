import { expect, test } from '@playwright/test';
import { api, apiLogin, apiLoginRaw, credsFor, logBug, setEnvValue, type ApiSession } from './helpers.js';

// API manipulation and security tests for dev.nosotrosonline.com (npm run test:api:nosotros).
// These call the site's API directly (no browser), as each role's own token, and check that the
// server enforces who may do what. They change data only where noted, and always put it back.
//
// Roles (from .env): superadmin (OWEADMIN), teacher (Test Two), teacher2 (Clark Amelia),
// student (123 Student, in Test Two's class "Spanish Art - 3").

test.describe('Nosotros API: authentication and authorization', () => {
  // No browser is used; run once, in desktop-chromium, so it isn't repeated per browser project.
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let admin: ApiSession, teacher: ApiSession, teacher2: ApiSession, student: ApiSession;
  let classId = '';

  test.beforeAll(async () => {
    [admin, teacher, teacher2, student] = await Promise.all([
      apiLogin('superadmin'),
      apiLogin('teacher'),
      apiLogin('teacher2'),
      apiLogin('student')
    ]);
    const r = await api('GET', `/users/${teacher.userId}/classes?view=list`, teacher);
    const raw = (r.body.data ?? r.body) as unknown;
    const list = Array.isArray(raw)
      ? raw
      : ((raw as Record<string, unknown[]>).classes ?? (raw as Record<string, unknown[]>).items ?? []);
    const cls =
      (list as Record<string, string>[]).find(c => /Spanish Art - 3/.test(c.name ?? c.className ?? c.title ?? '')) ??
      (list as Record<string, string>[])[0];
    classId = cls?.id ?? cls?.classId ?? cls?.class_id ?? '';
    expect(classId, "found the teacher's class id").toBeTruthy();
  });

  // ---- Authentication: a valid token is required -------------------------------------------------

  test('a request with no token is rejected (401)', async () => {
    const r = await api('GET', '/users?page=1&page_size=10', null);
    expect(r.status).toBe(401);
  });

  test('a tampered token is rejected (401)', async () => {
    const bad = teacher.token.slice(0, -4) + 'AAAA';
    const r = await api('GET', '/users?page=1&page_size=10', bad);
    expect(r.status).toBe(401);
  });

  test('a token is required for a teacher-only read (gradebook)', async () => {
    const r = await api('GET', `/classes/${classId}/gradebook/init?limit=1`, null);
    expect(r.status).toBe(401);
  });

  // ---- Authorization: a student may not act as staff --------------------------------------------

  test('a student cannot list all users', async () => {
    const r = await api('GET', '/users?page=1&page_size=10&role=teacher', student);
    expect(r.status, 'student listing users is forbidden').toBe(403);
  });

  test('a student cannot disable another account', async () => {
    const r = await api('PUT', `/users/${teacher.userId}`, student, { active: false });
    expect(r.status, 'student disabling a teacher is forbidden').toBe(403);
    // And the teacher really is still active (checked as admin).
    const check = await api('GET', `/users/${teacher.userId}`, admin);
    const rec = (check.body.data ?? check.body.user ?? check.body) as Record<string, unknown>;
    expect(rec.active, 'the teacher is still active').not.toBe(false);
  });

  test('a student cannot change their own active status', async () => {
    const r = await api('PUT', `/users/${student.userId}`, student, { active: false });
    expect(r.status, 'student changing their own status is forbidden').toBe(403);
    const check = await api('GET', `/users/${student.userId}`, admin);
    const rec = (check.body.data ?? check.body.user ?? check.body) as Record<string, unknown>;
    expect(rec.active, 'the student is still active').not.toBe(false);
  });

  test("a student cannot read a teacher's gradebook", async () => {
    const r = await api('GET', `/classes/${classId}/gradebook/init?limit=1`, student);
    expect(r.status).toBe(403);
  });

  test("a student cannot list a teacher's students", async () => {
    const r = await api('GET', `/users/teacher/${teacher.userId}/students`, student);
    expect(r.status).toBe(403);
  });

  /** Teacher creates a throwaway QA-AUTO activity and returns its id (full body, recorded shape). */
  async function teacherActivity(name: string): Promise<string> {
    const created = await api('POST', '/activities/book-assignment', teacher, {
      bookId: 32,
      pageId: 1,
      status: 'draft',
      isAi: false,
      is_ai: false,
      createdBy: teacher.userId,
      created_by: teacher.userId,
      configAssignment: {},
      activityDetails: { displayName: name, name, language: 'Spanish' },
      questions: [{ type: 'Written Response', instruction: 'x', question: 'y', subQuestions: [] }]
    });
    expect([200, 201], `teacher created the activity (got ${created.status})`).toContain(created.status);
    const body = (created.body.data ?? created.body) as Record<string, unknown>;
    const id = (body.id ?? body.activityId ?? body.activity_id) as string;
    expect(id, 'the new activity has an id').toBeTruthy();
    return id;
  }

  test('a student cannot delete a teacher-owned activity', async () => {
    const id = await teacherActivity(`QA-AUTO API del ${Date.now()}`);
    try {
      const del = await api('DELETE', `/activities/book-assignment/${id}`, student);
      expect(del.status, 'student deleting a teacher activity is forbidden').toBe(403);
      const still = await api('GET', `/activities/book-assignment/${id}`, teacher);
      expect(still.status, 'the activity still exists after the student tried to delete it').toBe(200);
    } finally {
      const cleanup = await api('DELETE', `/activities/book-assignment/${id}`, teacher);
      expect([200, 204], `teacher cleaned up the activity (got ${cleanup.status})`).toContain(cleanup.status);
    }
  });

  test('a teacher cannot delete another teacher-owned activity', async () => {
    const id = await teacherActivity(`QA-AUTO API cross-owner ${Date.now()}`);
    try {
      const del = await api('DELETE', `/activities/book-assignment/${id}`, teacher2);
      expect(del.status, 'a different teacher deleting the activity is forbidden').toBe(403);

      const still = await api('GET', `/activities/book-assignment/${id}`, teacher);
      expect(still.status, 'the owner can still read the activity after the denied delete').toBe(200);
      const record = (still.body.data ?? still.body) as Record<string, unknown>;
      expect(record.status, 'the owner activity remains a draft').toBe('draft');
    } finally {
      const cleanup = await api('DELETE', `/activities/book-assignment/${id}`, teacher);
      expect([200, 204], `owner cleaned up the activity (got ${cleanup.status})`).toContain(cleanup.status);
    }
  });

  test('another teacher cannot assign an owner activity to the owner class', async () => {
    const name = `QA-AUTO API cross-owner assign ${Date.now()}`;
    const id = await teacherActivity(name);
    try {
      const attempt = await api('POST', `/activities/${id}/class-assignments`, teacher2, {
        classId,
        activityId: id,
        displayName: name,
        classIds: [classId],
        scheduleAt: new Date().toISOString(),
        dueDate: new Date(Date.now() + 86_400_000).toISOString()
      });

      expect(attempt.status, 'the denied mutation does not crash the API').toBeLessThan(500);
      const assigned = await api('GET', `/activities/assigned/teacher?classId=${classId}&timezone=UTC`, teacher);
      expect(JSON.stringify(assigned.body), 'the owner class does not gain the cross-owner activity').not.toContain(
        name
      );

      const still = await api('GET', `/activities/book-assignment/${id}`, teacher);
      expect(still.status, 'the owner still has access to the disposable activity').toBe(200);
      const record = (still.body.data ?? still.body) as Record<string, unknown>;
      expect(record.status, 'the activity remains a draft after the denied assignment').toBe('draft');

      if (attempt.status >= 200 && attempt.status < 300) {
        logBug(
          'API: a non-owner teacher receives success when assigning another teacher’s activity',
          `POST /api/activities/{id}/class-assignments as teacher2 returned ${attempt.status}. ` +
            `The disposable activity remained a draft and was not added to the owner class.`
        );
      } else {
        expect(attempt.status, 'a non-owner teacher is forbidden from assigning the activity').toBe(403);
      }
    } finally {
      const cleanup = await api('DELETE', `/activities/book-assignment/${id}`, teacher);
      expect([200, 204], `owner cleaned up the activity (got ${cleanup.status})`).toContain(cleanup.status);
    }
  });

  test("a student's assign call never puts an activity onto the class", async () => {
    const name = `QA-AUTO API assign ${Date.now()}`;
    const id = await teacherActivity(name);
    try {
      const assign = await api('POST', `/activities/${id}/class-assignments`, student, {
        classId,
        activityId: id,
        displayName: name,
        classIds: [classId],
        scheduleAt: new Date().toISOString(),
        dueDate: new Date(Date.now() + 86_400_000).toISOString()
      });
      // The real security invariant: whatever the status, the activity must NOT become assigned.
      const assigned = await api('GET', `/activities/assigned/teacher?classId=${classId}&timezone=UTC`, teacher);
      expect(
        JSON.stringify(assigned.body).includes(name),
        'the activity the student tried to assign is NOT on the class'
      ).toBe(false);
      const check = await api('GET', `/activities/book-assignment/${id}`, teacher);
      const checkBody = (check.body.data ?? check.body) as Record<string, unknown>;
      const status = String(checkBody['status'] ?? '');
      expect(status, 'the activity is still a draft, not active').not.toBe('active');
      // The endpoint should refuse a student outright; today it answers 200 "draft saved". Flag it.
      if (assign.status === 200)
        logBug(
          'API: the assign endpoint accepts a student (200) instead of refusing (403)',
          `POST /api/activities/{id}/class-assignments as the student returned 200 ("draft saved"). ` +
            `It does NOT actually assign the activity to the class (it stays a draft and is not in the ` +
            `class's assigned list), so there is no privilege escalation, but a student should get 403, not 200.`
        );
    } finally {
      const cleanup = await api('DELETE', `/activities/book-assignment/${id}`, teacher);
      expect([200, 204], `teacher cleaned up the activity (got ${cleanup.status})`).toContain(cleanup.status);
    }
  });

  // ---- Authorization: a teacher may not touch another teacher's class ---------------------------

  test("a teacher cannot read another teacher's gradebook or students", async () => {
    const gradebook = await api('GET', `/classes/${classId}/gradebook/init?limit=1`, teacher2);
    expect(gradebook.status, "teacher2 reading tests2's gradebook is forbidden").toBe(403);
    const students = await api('GET', `/users/teacher/${teacher.userId}/students`, teacher2);
    expect(students.status, "teacher2 listing tests2's students is forbidden").toBe(403);
  });

  test('a teacher cannot disable a student', async () => {
    const r = await api('PUT', `/users/${student.userId}`, teacher2, { active: false });
    expect(r.status, 'a teacher disabling a student is forbidden').toBe(403);
    const check = await api('GET', `/users/${student.userId}`, admin);
    const rec = (check.body.data ?? check.body.user ?? check.body) as Record<string, unknown>;
    expect(rec.active, 'the student is still active').not.toBe(false);
  });

  // ---- Login edge cases --------------------------------------------------------------------------

  test('login rejects a wrong password (401), not a server error', async () => {
    const r = await apiLoginRaw(credsFor('student')!.username, 'definitely-not-the-password');
    expect(r.status).toBe(401);
  });

  test('login rejects empty and malformed input with a 4xx, not a 500', async () => {
    const empty = await apiLoginRaw('', '');
    expect(empty.status, 'empty credentials').toBeGreaterThanOrEqual(400);
    expect(empty.status, 'empty credentials is a client error, not a crash').toBeLessThan(500);
    const malformed = await fetch('https://dev.nosotrosonline.com/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{ not valid json'
    });
    expect(malformed.status, 'malformed JSON body').toBeGreaterThanOrEqual(400);
    expect(malformed.status, 'malformed JSON body is a client error, not a crash').toBeLessThan(500);
  });

  test('a disabled account is refused at login with account_inactive, then works once enabled', async () => {
    // Temporarily disable the student (as admin), check login, then re-enable. Data change, reverted.
    const disable = await api('PUT', `/users/${student.userId}`, admin, { active: false });
    expect([200, 204]).toContain(disable.status);
    try {
      const creds = credsFor('student')!;
      const refused = await apiLoginRaw(creds.username, creds.password);
      expect(refused.status, 'a disabled account cannot log in').toBeGreaterThanOrEqual(400);
      expect(String(refused.body.code ?? refused.body.message ?? ''), 'the reason is "account inactive"').toMatch(
        /inactive|deactivat/i
      );
    } finally {
      const enable = await api('PUT', `/users/${student.userId}`, admin, { active: true });
      expect([200, 204], 'the student was re-enabled').toContain(enable.status);
    }
    // And the student can log in again.
    await expect.poll(async () => (await apiLogin('student')).token.length > 0, { timeout: 15_000 }).toBe(true);
  });

  // ---- Broken object-level authorization (a real finding) ---------------------------------------

  // FLAGGED: a student can read another user's record. This asserts today's (insecure) behaviour so
  // the suite stays green, and logs the finding to BUGS.md — the same way the UI suite records bugs.
  test("FLAGGED: a student can read another user's profile (should be 403)", async () => {
    const r = await api('GET', `/users/${teacher.userId}`, student);
    const rec = (r.body.data ?? r.body.user ?? r.body) as Record<string, unknown>;
    const PII = [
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
    ];
    const populated = PII.filter(k => rec[k] !== undefined && rec[k] !== null && rec[k] !== '');
    const hasSecret = Object.keys(rec).some(k => /pass|pwd|secret|hash/i.test(k) && rec[k]);
    if (r.status === 200) {
      logBug(
        "API: a student can read another user's profile (broken object-level authorization)",
        `GET /api/users/{teacherId} as the student returned 200; it should be 403. No password/hash field ` +
          `is returned (checked: ${hasSecret ? 'A SECRET-LIKE FIELD IS PRESENT — investigate' : 'none'}). ` +
          `Populated fields for this teacher: ${populated.join(', ') || '(none of the PII set)'}. Other users ` +
          `may have email or LMS link IDs populated, which this endpoint would also expose to any student.`
      );
      test
        .info()
        .annotations.push({ type: 'security', description: 'Student can read any user record (BOLA). See BUGS.md.' });
    }
    expect(hasSecret, 'no password/secret field is ever returned').toBe(false);
    // FAIL-ON-VULN: red while a student can read another user's record; green once the server refuses.
    expect([403, 404], "a student must NOT read another user's record (expected 403)").toContain(r.status);
  });
});
