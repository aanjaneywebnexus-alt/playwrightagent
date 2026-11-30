import { expect, test } from '@playwright/test';
import { api, apiLogin, apiLoginRaw, credsFor, type ApiSession } from './helpers.js';

// End-to-end, cross-role journeys for dev.nosotrosonline.com, driven through the API so they run
// fast and without a browser (npm run test:e2e:nosotros). They read across all three roles and
// confirm the roles agree, and they exercise the account lifecycle (disable -> re-enable), always
// putting any change back. The UI equivalents live in cross-role-links.spec.ts.

const CLASS = 'Spanish Art - 3';
const CLASS_CODE = '5wzctvctyq';

const unwrap = (b: Record<string, unknown>) => (b.data ?? b.user ?? b) as Record<string, unknown>;
function arrOf(v: unknown): Record<string, unknown>[] {
  if (Array.isArray(v)) return v as Record<string, unknown>[];
  const o = (v ?? {}) as Record<string, unknown>;
  for (const k of ['classes', 'items', 'students', 'users', 'data', 'rows', 'results'])
    if (Array.isArray(o[k])) return o[k] as Record<string, unknown>[];
  return [];
}

test.describe('Nosotros end-to-end journeys (API)', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let admin: ApiSession, teacher: ApiSession, student: ApiSession;
  let orgId = '';

  test.beforeEach(async () => {
    [admin, teacher, student] = await Promise.all([apiLogin('superadmin'), apiLogin('teacher'), apiLogin('student')]);
    const srec = unwrap((await api('GET', `/users/${student.userId}`, admin)).body);
    orgId = String(srec.org_id ?? '');
  });

  test('all three roles agree the student is in the teacher\'s class', async () => {
    // SuperAdmin's Data Browser: the student is found, is a student, in the same org.
    const username = credsFor('student')!.username;
    const search = await api('GET', `/users?org_id=${orgId}&source=2&role=student&page=1&page_size=10&search=${username}`, admin);
    const found = arrOf(unwrap(search.body));
    const me = found.find(u => u.id === student.userId) ?? found[0];
    expect(me, 'the Data Browser lists the student').toBeTruthy();
    expect(String(me.role ?? 'student')).toBe('student');
    expect(String(me.org_id), 'same org as the student record').toBe(orgId);

    // The teacher's roster includes the student, tied to a class id.
    const roster = arrOf(unwrap((await api('GET', `/users/teacher/${teacher.userId}/students`, teacher)).body));
    const onRoster = roster.find(s => s.id === student.userId);
    expect(onRoster, "the student is on the teacher's roster").toBeTruthy();
    const rosterClassIds = [onRoster!.student_class_id, ...((onRoster!.student_class_ids as unknown[]) ?? [])]
      .filter(Boolean)
      .map(String);
    expect(rosterClassIds.length, 'the roster entry names a class').toBeGreaterThan(0);

    // The student's own class list names Spanish Art - 3 with its code, and shares a class id.
    const classes = arrOf(unwrap((await api('GET', `/users/${student.userId}/classes?view=list`, student)).body));
    const cls = classes.find(c => new RegExp(CLASS).test(String(c.displayName ?? c.name ?? '')));
    expect(cls, `the student's classes include "${CLASS}"`).toBeTruthy();
    expect(String(cls!.code ?? ''), 'the class code matches').toBe(CLASS_CODE);
    expect(rosterClassIds, "the teacher's roster and the student's class share an id").toContain(String(cls!.id));
  });

  test('disabling the student blocks login and re-enabling restores it; the class is untouched', async () => {
    const creds = credsFor('student')!;
    const classesBefore = arrOf(unwrap((await api('GET', `/users/${student.userId}/classes?view=list`, student)).body)).length;
    expect(classesBefore, 'the student starts with at least one class').toBeGreaterThan(0);

    const disable = await api('PUT', `/users/${student.userId}`, admin, { active: false });
    expect([200, 204], 'admin disabled the student').toContain(disable.status);
    try {
      // The student can no longer log in.
      const refused = await apiLoginRaw(creds.username, creds.password);
      expect(refused.status, 'disabled student cannot log in').toBeGreaterThanOrEqual(400);
      expect(String(refused.body.code ?? refused.body.message ?? '')).toMatch(/inactive|deactivat/i);
      // The teacher is unaffected: still logs in and still has the class.
      const t = await apiLogin('teacher');
      const tClasses = arrOf(unwrap((await api('GET', `/users/${t.userId}/classes?view=list`, t)).body));
      expect(tClasses.some(c => new RegExp(CLASS).test(String(c.displayName ?? c.name ?? ''))), 'teacher still has the class').toBe(true);
    } finally {
      const enable = await api('PUT', `/users/${student.userId}`, admin, { active: true });
      expect([200, 204], 'admin re-enabled the student').toContain(enable.status);
    }
    // The student logs in again and still has the same class.
    const back = await apiLogin('student');
    const classesAfter = arrOf(unwrap((await api('GET', `/users/${back.userId}/classes?view=list`, back)).body));
    expect(classesAfter.some(c => new RegExp(CLASS).test(String(c.displayName ?? c.name ?? ''))), 'student still in the class').toBe(true);
    expect(classesAfter.length, 'same number of classes as before').toBe(classesBefore);
  });

  test('the student record the admin sees matches what the student and teacher see', async () => {
    const adminView = unwrap((await api('GET', `/users/${student.userId}`, admin)).body);
    expect(String(adminView.role)).toBe('student');
    expect(adminView.active, 'the student is active').not.toBe(false);
    // The teacher's roster entry for the student carries the same name.
    const roster = arrOf(unwrap((await api('GET', `/users/teacher/${teacher.userId}/students`, teacher)).body));
    const onRoster = roster.find(s => s.id === student.userId)!;
    expect(String(onRoster.first_name ?? '')).toBe(String(adminView.first_name ?? ''));
    expect(String(onRoster.last_name ?? '')).toBe(String(adminView.last_name ?? ''));
  });
});
