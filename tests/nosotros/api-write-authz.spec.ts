import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { api, apiContext, type ApiSession, type NosotrosIds } from './helpers.js';

// Write-authorization & safety matrix. The GET matrices (api-endpoints.ts, da-endpoints.ts) cover
// reads; this covers the mutating endpoints (POST/PUT/DELETE) that had no systematic coverage.
//
// Every probe is NON-MUTATING: a no-op body (active:true), an invalid/incomplete body, or a
// well-formed-but-nonexistent id — so nothing is created, changed, or deleted. No SuperAdmin create
// is ever sent.
//
// Observed on the live API (2026-12-01): the API validates the request body BEFORE it checks
// authorization, so an invalid body returns 400 for EVERY role and hides the authz layer. The one
// endpoint where authorization is cleanly observable is PUT /users/:id — low-privilege roles get 403
// and only the SuperAdmin succeeds (with a no-op). So this spec has two parts:
//   1) PUT /users/:id — the exact authorization grid (FAIL-ON-VULN: a low role must not get past 403).
//   2) the other writes — the safety invariant every mutating endpoint must hold: a token is required
//      (401), a low-privilege role never succeeds (never 2xx), the server never crashes (no 5xx), and
//      no secret or stack trace leaks.
// npm run test:writeauthz:nosotros

type Role = 'student' | 'teacher2' | 'teacher' | 'admin';
const ROLES: Role[] = ['student', 'teacher2', 'teacher', 'admin'];
const HARD_SECRET = /"(?:password|pwd|secret|hash|refreshToken|idToken|accessToken)"\s*:\s*"[^"]+"/i;
const STACK = /at Object|node_modules|\.ts:\d|\.js:\d|\n\s+at\s/;

test.describe('Nosotros API write authorization & safety', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds };
  const sessions = (): Record<Role, ApiSession> => ({
    student: ctx.student,
    teacher2: ctx.teacher2,
    teacher: ctx.teacher,
    admin: ctx.admin
  });
  test.beforeAll(async () => {
    ctx = await apiContext();
  });

  // ---- 1) PUT /users/:id — the observable authorization grid -------------------------------------
  // active:true is a no-op (it never disables anyone), so the SuperAdmin's 200 changes nothing.
  for (const target of ['teacher', 'student'] as const) {
    test(`PUT /users/:${target} {active:true}: only the SuperAdmin may write (low roles 403)`, async () => {
      const id = target === 'teacher' ? ctx.teacher.userId : ctx.student.userId;

      const anon = await api('PUT', `/users/${id}`, null, { active: true });
      expect(anon.status, 'no token is 401').toBe(401);

      const s = sessions();
      for (const role of ROLES) {
        const r = await api('PUT', `/users/${id}`, s[role], { active: true });
        if (role === 'admin') {
          // FAIL-ON-VULN baseline: the SuperAdmin may update the record (a no-op here).
          expect(r.status, 'the SuperAdmin may update a user (2xx)').toBeGreaterThanOrEqual(200);
          expect(r.status, 'the SuperAdmin update is a success, not an error').toBeLessThan(300);
        } else {
          // FAIL-ON-VULN: a non-admin writing a user record must be forbidden. Red if one starts to pass.
          expect(r.status, `${role} must be forbidden from writing the ${target} record`).toBe(403);
        }
      }
    });
  }

  // ---- 2) other writes — the safety invariant (token required, low roles never succeed, no crash) -
  const WRITES: { name: string; method: string; path: (ids: NosotrosIds) => string; body?: unknown }[] = [
    {
      name: 'POST /organizations/districts',
      method: 'POST',
      path: () => '/organizations/districts',
      body: { name: `QA-AUTO must-not-create ${Date.now()}` }
    },
    {
      name: 'PUT /organizations/districts/:org',
      method: 'PUT',
      path: i => `/organizations/districts/${i.orgId}?source=2`,
      body: {}
    },
    {
      name: 'DELETE /activities/book-assignment/:nonexistent',
      method: 'DELETE',
      path: () => `/activities/book-assignment/${randomUUID()}`
    },
    {
      name: 'POST /activities/:nonexistent/class-assignments',
      method: 'POST',
      path: () => `/activities/${randomUUID()}/class-assignments`,
      body: { classIds: [] }
    },
    { name: 'POST /users (incomplete)', method: 'POST', path: () => '/users', body: {} }
  ];

  for (const w of WRITES) {
    test(`${w.name}: token required, low roles never succeed, no crash, no leak`, async () => {
      const path = w.path(ctx.ids);

      const anon = await api(w.method, path, null, w.body);
      expect(anon.status, `${w.name}: no token is 401`).toBe(401);

      const s = sessions();
      // Low-privilege roles must never get a successful write, and the server must stay healthy.
      for (const role of ['student', 'teacher2'] as Role[]) {
        const r = await api(w.method, path, s[role], w.body);
        const json = JSON.stringify(r.body);
        expect(r.status < 200 || r.status >= 300, `${w.name}: ${role} never gets a 2xx (got ${r.status})`).toBe(true);
        expect(r.status, `${w.name}: ${role} gets a client error`).toBeGreaterThanOrEqual(400);
        expect(r.status, `${w.name}: ${role} — no server crash`).toBeLessThan(500);
        expect(HARD_SECRET.test(json), `${w.name}: ${role} — no secret leaked`).toBe(false);
        expect(STACK.test(json), `${w.name}: ${role} — no stack trace leaked`).toBe(false);
      }
    });
  }
});
