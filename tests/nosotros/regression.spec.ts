import { expect, test } from '@playwright/test';
import { api, apiLogin, credsFor, logBug, type Account, type ApiSession } from './helpers.js';

// Regression guards for dev.nosotrosonline.com, at the API level (npm run test:regression:nosotros).
// These protect the test fixtures and re-check behaviours/bugs found earlier, so environment drift
// or a reintroduced bug is caught quickly. Read-only except the enable/disable round-trip, which
// is reverted.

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

test.describe('Nosotros regression (API)', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  test('the four seeded accounts still log in with their expected roles', async () => {
    const expected: [Account, string][] = [
      ['superadmin', 'super-admin'],
      ['teacher', 'teacher'],
      ['teacher2', 'teacher'],
      ['student', 'student']
    ];
    for (const [account, roleWanted] of expected) {
      const s = await apiLogin(account);
      const rec = unwrap((await api('GET', `/users/${s.userId}`, s)).body);
      // The role field may use a dash or different casing; just check the right word is in it.
      const role = String(rec.role ?? '').toLowerCase();
      if (account === 'superadmin') expect(role, `${account} is an admin`).toMatch(/admin/);
      else expect(role, `${account} role`).toContain(roleWanted);
    }
  });

  test('the student is in exactly one class, "Spanish Art - 3" with its known code', async () => {
    const student = await apiLogin('student');
    const classes = arrOf(unwrap((await api('GET', `/users/${student.userId}/classes?view=list`, student)).body));
    expect(classes.length, 'the student has one class').toBe(1);
    expect(String(classes[0].displayName ?? classes[0].name ?? ''), 'class name').toContain(CLASS);
    expect(String(classes[0].code ?? ''), 'class code').toBe(CLASS_CODE);
  });

  test("the teacher's roster is non-empty and includes the test student", async () => {
    const teacher = await apiLogin('teacher');
    const student = await apiLogin('student');
    const roster = arrOf(unwrap((await api('GET', `/users/teacher/${teacher.userId}/students`, teacher)).body));
    expect(roster.length, 'the roster is not empty').toBeGreaterThan(0);
    expect(roster.some(s => s.id === student.userId), 'the test student is on the roster').toBe(true);
  });

  test('the student record is in a saveable state: grade is a number 1-12 (guards the Grade "B" bug)', async () => {
    const admin = await apiLogin('superadmin');
    const student = await apiLogin('student');
    const rec = unwrap((await api('GET', `/users/${student.userId}`, admin)).body);
    const grade = String(rec.grade ?? '');
    const valid = /^(?:[1-9]|1[0-2])$/.test(grade);
    if (!valid)
      logBug(
        'Regression: the student\'s grade is not a saveable 1-12 value',
        `The student's grade is ${JSON.stringify(grade)}. The Edit Student form only saves grades 1-12, ` +
          `so a non-numeric grade (e.g. "B") blocks saving the profile. See the earlier "Grade list" bug.`
      );
    expect(valid, `the student's grade "${grade}" is between 1 and 12`).toBe(true);
  });

  test('enabling/disabling the student round-trips and is idempotent', async () => {
    const admin = await apiLogin('superadmin');
    const student = await apiLogin('student');
    const activeNow = () =>
      api('GET', `/users/${student.userId}`, admin).then(r => unwrap(r.body).active !== false);
    expect(await activeNow(), 'the student starts active').toBe(true);
    try {
      // Disabling twice is harmless, and the state is disabled.
      await api('PUT', `/users/${student.userId}`, admin, { active: false });
      await api('PUT', `/users/${student.userId}`, admin, { active: false });
      expect(await activeNow(), 'the student is disabled').toBe(false);
    } finally {
      await api('PUT', `/users/${student.userId}`, admin, { active: true });
    }
    expect(await activeNow(), 'the student is active again').toBe(true);
  });
});
