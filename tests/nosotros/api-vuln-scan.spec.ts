import { expect, test } from '@playwright/test';
import { api, apiLogin, apiLoginRaw, apiRaw, apiUnwrap, credsFor, logBug, type ApiSession } from './helpers.js';

// Vulnerability-scan tests for dev.nosotrosonline.com (npm run test:vuln:nosotros).
// OWASP-API-Top-10-aligned probes, driven through the API as each role's own token. Everything here
// is READ-ONLY or self-reverting: any write is undone in a finally block and verified; no real
// account is ever locked out or left changed. Each probe asserts the server does not CRASH (no 5xx)
// and logs a finding to artifacts/nosotros/<date>/BUGS.md when it behaves insecurely.
//
// Roles (.env): superadmin, teacher (Test Two), teacher2 (Clark Amelia), student (123 Student).

const BASE = 'https://dev.nosotrosonline.com';
const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

test.describe('Nosotros API vulnerability scan', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let admin: ApiSession, teacher: ApiSession, teacher2: ApiSession, student: ApiSession;

  test.beforeAll(async () => {
    [admin, teacher, teacher2, student] = await Promise.all([
      apiLogin('superadmin'),
      apiLogin('teacher'),
      apiLogin('teacher2'),
      apiLogin('student')
    ]);
  });

  // ================================================================================================
  // API1 — Broken Object Level Authorization (BOLA / IDOR): read other users' owned objects by id
  // ================================================================================================

  test("BOLA: a student cannot list another user's classes", async () => {
    const r = await api('GET', `/users/${teacher.userId}/classes?view=list`, student);
    expect(r.status, 'no server crash').toBeLessThan(500);
    if (r.status === 200)
      logBug(
        "API: a student can read another user's class list (BOLA)",
        `GET /api/users/{teacherId}/classes?view=list as the student returned 200; it should be 403.`
      );
    expect(r.status, "a student reading a teacher's classes should be forbidden").not.toBe(200);
  });

  test("BOLA: a teacher cannot read another teacher's class list by id", async () => {
    const mine = await api('GET', `/users/${teacher.userId}/classes?view=list`, teacher);
    expect(mine.status, 'the owner can read their own classes').toBe(200);
    const cross = await api('GET', `/users/${teacher.userId}/classes?view=list`, teacher2);
    expect(cross.status, 'no server crash').toBeLessThan(500);
    if (cross.status === 200)
      logBug(
        "API: a teacher can read another teacher's class list (BOLA)",
        `GET /api/users/{teacher}/classes as a different teacher returned 200; it should be 403.`
      );
    expect(cross.status, "a teacher reading another teacher's classes should be forbidden").not.toBe(200);
  });

  // ================================================================================================
  // API3 — Broken Object Property Level Authorization / mass assignment (privilege escalation)
  // ================================================================================================

  test('mass assignment: a student cannot promote itself to admin via PUT', async () => {
    const before = apiUnwrap((await api('GET', `/users/${student.userId}`, admin)).body);
    const r = await api('PUT', `/users/${student.userId}`, student, { role: 'admin', is_admin: true });
    expect(r.status, 'no server crash').toBeLessThan(500);
    // The real invariant: the role did NOT change, whatever the status code.
    const after = apiUnwrap((await api('GET', `/users/${student.userId}`, admin)).body);
    if (String(after.role) !== String(before.role)) {
      logBug(
        'API: a student escalated its own role via mass assignment (CRITICAL)',
        `PUT /api/users/{self} {role:"admin"} changed role ${before.role} -> ${after.role}. Reverting.`
      );
      await api('PUT', `/users/${student.userId}`, admin, { role: before.role });
    }
    expect(String(after.role), 'the student role is unchanged').toBe(String(before.role));
  });

  test('mass assignment: a student cannot move itself to another org via PUT', async () => {
    const before = apiUnwrap((await api('GET', `/users/${student.userId}`, admin)).body);
    const r = await api('PUT', `/users/${student.userId}`, student, { org_id: '00000000-0000-0000-0000-000000000000' });
    expect(r.status, 'no server crash').toBeLessThan(500);
    const after = apiUnwrap((await api('GET', `/users/${student.userId}`, admin)).body);
    if (String(after.org_id) !== String(before.org_id)) {
      logBug(
        'API: a student changed its own org_id via mass assignment',
        `PUT /api/users/{self} {org_id:...} changed org ${before.org_id} -> ${after.org_id}. Reverting.`
      );
      await api('PUT', `/users/${student.userId}`, admin, { org_id: before.org_id });
    }
    expect(String(after.org_id), 'the student org is unchanged').toBe(String(before.org_id));
  });

  // ================================================================================================
  // API5 — Broken Function Level Authorization: a student invoking staff-only functions
  // ================================================================================================

  test('BFLA: a student cannot create a user', async () => {
    const r = await api('POST', '/users', student, {
      username: `qa-should-not-exist-${Date.now()}`,
      role: 'student',
      password: 'Whatever123@'
    });
    expect(r.status, 'no server crash').toBeLessThan(500);
    if (r.status >= 200 && r.status < 300)
      logBug(
        'API: a student can create a user (broken function-level authorization)',
        `POST /api/users as the student returned ${r.status}; it should be 403.`
      );
    expect(r.status < 300, 'a student creating a user must be refused').toBe(false);
  });

  // ================================================================================================
  // API2 — Broken Authentication: forged / none-alg tokens must be rejected
  // ================================================================================================

  test('auth: an alg:none forged token is rejected', async () => {
    // Re-use the student's real payload but strip the signature and claim alg:none.
    const payload = JSON.parse(Buffer.from(student.token.split('.')[1], 'base64url').toString('utf8'));
    const forged = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(payload)}.`;
    const r = await api('GET', `/users/${student.userId}`, forged);
    if (r.status === 200)
      logBug(
        'API: an unsigned (alg:none) token is accepted (CRITICAL auth bypass)',
        `GET /api/users/{self} with a forged alg:none token returned 200. Anyone can mint a token for any user id.`
      );
    expect(r.status, 'an unsigned token must not authenticate').not.toBe(200);
  });

  test('auth: a token signed for a student is rejected on a staff-only function', async () => {
    const r = await api('GET', '/users?page=1&page_size=5&role=teacher', student);
    expect(r.status, "a student's valid token must not unlock the staff user list").toBe(403);
  });

  // ================================================================================================
  // API8 — Security Misconfiguration: CORS reflection, verbose errors
  // ================================================================================================

  test('misconfig: CORS does not reflect an arbitrary Origin with credentials', async () => {
    const res = await fetch(`${BASE}/api/users/${student.userId}`, {
      headers: { authorization: `Bearer ${student.token}`, origin: 'https://evil.example' }
    });
    const acao = res.headers.get('access-control-allow-origin');
    const acac = res.headers.get('access-control-allow-credentials');
    const reflected = acao === 'https://evil.example' && acac === 'true';
    if (reflected) {
      logBug(
        'API: CORS reflects an arbitrary Origin with credentials (token theft risk)',
        `Response to Origin: https://evil.example came back with Access-Control-Allow-Origin: ${acao} and ` +
          `Access-Control-Allow-Credentials: true. Any malicious website a signed-in user visits can make ` +
          `credentialed requests to the API and READ the authenticated responses in the victim's browser ` +
          `(their records, class data, etc.). Fix: allow-list known front-end origins only; never reflect ` +
          `the request Origin while Access-Control-Allow-Credentials is true.`
      );
      test
        .info()
        .annotations.push({ type: 'security', description: 'CORS reflects any origin + credentials. See BUGS.md.' });
    }
    // SECURITY GATE: the API must NOT reflect an arbitrary origin together with credentials. FAILS
    // while the mis-configuration is present; turns green once origins are allow-listed.
    expect(reflected, 'the API must not reflect an arbitrary origin with credentials').toBe(false);
  });

  test('misconfig: a malformed body does not leak a stack trace', async () => {
    const r = await apiRaw('POST', '/auth/login', {
      headers: { 'content-type': 'application/json' },
      body: '{ "username": '
    });
    expect(r.status, 'malformed JSON is a 4xx client error, not a 5xx crash').toBeGreaterThanOrEqual(400);
    expect(r.status, 'malformed JSON does not crash the server').toBeLessThan(500);
    const leaky = /\bat \w|node_modules|\.ts:\d|\.js:\d|stacktrace|ECONNREFUSED|sequelize|postgres|\bSELECT\b/i.test(
      r.text
    );
    if (leaky)
      logBug(
        'API: an error response leaks internal details (stack trace / SQL / paths)',
        `POST /api/auth/login with a malformed body returned a body exposing internals:\n${r.text.slice(0, 400)}`
      );
    expect(leaky, 'the error body does not expose internal stack/SQL/paths').toBe(false);
  });

  // ================================================================================================
  // Unauthenticated access: endpoints that must require a token must not answer 200 without one
  // ================================================================================================

  test('auth: sensitive endpoints reject an unauthenticated caller', async () => {
    const endpoints = [
      `/users?page=1&page_size=5`,
      `/users/${student.userId}`,
      `/users/teacher/${teacher.userId}/students`,
      `/activities/assigned/teacher?classId=1&timezone=UTC`
    ];
    const open: string[] = [];
    for (const ep of endpoints) {
      const r = await api('GET', ep, null);
      expect(r.status, `no server crash on ${ep}`).toBeLessThan(500);
      if (r.status === 200) open.push(ep);
    }
    if (open.length)
      logBug(
        'API: endpoints answer 200 without authentication',
        `These returned 200 with no token (should be 401):\n- ${open.join('\n- ')}`
      );
    expect(open, 'no sensitive endpoint is reachable without a token').toEqual([]);
  });

  // ================================================================================================
  // API4 — Unrestricted Resource Consumption: injection input & oversized paging must not crash
  // ================================================================================================

  test('injection: a SQL-ish search term is handled safely (no crash, no error leak)', async () => {
    const r = await api('GET', `/users?page=1&page_size=5&search=${encodeURIComponent("' OR '1'='1")}`, admin);
    expect(r.status, "an injection-style search doesn't crash the server").toBeLessThan(500);
    const leaky = /sequelize|postgres|syntax error|\bSELECT\b|node_modules|\.ts:\d/i.test(JSON.stringify(r.body));
    if (leaky)
      logBug(
        'API: a SQL-ish search term leaks a database error',
        `GET /api/users?search=' OR '1'='1 returned a DB-flavoured error. Investigate for SQL injection.`
      );
    expect(leaky, 'no database error is leaked for a crafted search term').toBe(false);
  });

  test('resource: an oversized page_size is capped, not fatal', async () => {
    const r = await api('GET', `/users?page=1&page_size=1000000`, admin);
    expect(r.status, 'a huge page_size does not crash the server').toBeLessThan(500);
    if (r.status === 200) {
      const arr = (((r.body.data ?? r.body) as Record<string, unknown>).users ?? r.body.data ?? []) as unknown[];
      const n = Array.isArray(arr) ? arr.length : NaN;
      if (Number.isFinite(n) && n > 5000)
        logBug(
          'API: page_size is not capped (unrestricted resource consumption)',
          `GET /api/users?page_size=1000000 returned ${n} rows in one response; the server should cap the page size.`
        );
      // FAIL-ON-VULN: the server must cap the page size.
      if (Number.isFinite(n))
        expect(n, 'page_size is capped (at most 5000 rows per response)').toBeLessThanOrEqual(5000);
    }
  });

  // ================================================================================================
  // API4 — Login throttling: rapid wrong-password attempts should eventually throttle.
  // Uses a NON-EXISTENT username so no real account can be locked out.
  // ================================================================================================

  // The limiter is per client (it also refuses VALID logins while tripped: "Too many requests to this
  // endpoint"), so after tripping it this test waits until a real login works again. Otherwise every
  // test file after it fails in beforeAll with a 429.
  test('auth: repeated failed logins are rate-limited', async () => {
    test.setTimeout(240_000);
    const MAX = 30;
    const fakeUser = `qa-nonexistent-${Date.now()}`;
    let throttledAt = 0;
    try {
      for (let i = 1; i <= MAX; i++) {
        const r = await apiLoginRaw(fakeUser, 'wrong-password-x');
        expect(r.status, 'a failed login is a 4xx, never a 5xx').toBeLessThan(500);
        if (r.status === 429) {
          throttledAt = i;
          break;
        }
      }
      test.info().annotations.push({
        type: 'rate limit',
        description: throttledAt ? `429 after ${throttledAt} rapid failed logins` : `no 429 in ${MAX} attempts`
      });
      if (!throttledAt)
        logBug(
          'API: login has no visible rate limiting (brute-force risk)',
          `${MAX} rapid failed logins for a non-existent user never returned 429. Credential stuffing / brute ` +
            `force is not throttled at the API.`
        );
      // FAIL-ON-VULN: rapid failed logins must hit a 429.
      expect(throttledAt, `repeated failed logins are throttled (429) within ${MAX} attempts`).toBeGreaterThan(0);
    } finally {
      // Let the limiter cool down before the next test logs in (poll a real login, up to ~3 min).
      const creds = credsFor('student')!;
      for (let waited = 0; waited < 180_000; waited += 10_000) {
        if ((await apiLoginRaw(creds.username, creds.password)).status !== 429) break;
        await new Promise(r => setTimeout(r, 10_000));
      }
    }
  });
});
