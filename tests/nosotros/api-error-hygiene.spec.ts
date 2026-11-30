import { expect, test } from '@playwright/test';
import { api, apiLogin, logBug, type ApiSession } from './helpers.js';

// Error-hygiene: on bad input, the API must return a clean error — never raw database internals.
// Sweep 2026-11-30 found several endpoints leaking Postgres details (code 22P02, "invalid input
// syntax for type uuid: <reflected input>") or an ORM/migration error, while /users/:id handles the
// same bad id cleanly ("User does not exist in our database"). That inconsistency is the bug: it
// confirms the DB engine, exposes the Postgres error code, and reflects the caller's input.
//
// FAIL-ON-VULN: each case asserts the response body has no DB-internals marker, and logs the leak to
// BUGS.md. Red while the endpoint leaks; green once it returns a sanitised error. Read-only.
//
// Run:  npm run test:errhygiene:nosotros

// Markers that must never appear in a client-facing error body.
const DB_INTERNALS =
  /22P02|42703|invalid input syntax|prisma|prismaclient|queryfailed|relation "|\/node_modules\/|\bat Object\.|Database schema is missing|ECONNREFUSED|does not exist for type/i;

const BAD = 'not-a-uuid';
const INJECT = "1' OR '1'='1";

// Each endpoint hit with a bad id. `role`: who can reach it (student = lowest privilege).
type Case = { name: string; path: string; role: 'student' | 'superadmin' };
const CASES: Case[] = [
  {
    name: 'GET /organizations/districts/:id (bad id)',
    path: `/organizations/districts/${BAD}?source=2`,
    role: 'student'
  },
  {
    name: 'GET /organizations/districts/:id (injection id)',
    path: `/organizations/districts/${encodeURIComponent(INJECT)}?source=2`,
    role: 'student'
  },
  {
    name: 'GET /activities/assigned/teacher (bad classId)',
    path: `/activities/assigned/teacher?classId=${BAD}`,
    role: 'student'
  },
  {
    name: 'GET /activities/assigned/teacher (injection classId)',
    path: `/activities/assigned/teacher?classId=${encodeURIComponent(INJECT)}`,
    role: 'student'
  },
  {
    name: 'GET /admin-dashboard/unregistered-google-logins',
    path: '/admin-dashboard/unregistered-google-logins?window=24h&page=1&page_size=10',
    role: 'superadmin'
  }
];

test.describe('Nosotros API error hygiene (no DB internals in error bodies)', () => {
  test.describe.configure({ mode: 'default', retries: 1 });

  const sessions: Partial<Record<'student' | 'superadmin', ApiSession>> = {};
  test.beforeAll(async ({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once, in desktop-chromium.');
    sessions.student = await apiLogin('student');
    sessions.superadmin = await apiLogin('superadmin');
  });

  for (const c of CASES) {
    test(`${c.name} returns a clean error, no DB internals`, async () => {
      const s = sessions[c.role]!;
      const r = await api('GET', c.path, s);
      const body = JSON.stringify(r.body);
      const leaks = DB_INTERNALS.test(body);
      const code = String((r.body as Record<string, unknown>).code ?? '');
      const detail = String((r.body as Record<string, unknown>).detail ?? '');

      if (leaks)
        logBug(
          `API error leaks DB internals: ${c.name}`,
          `As ${c.role}, ${c.name} returned ${r.status} with database internals in the body` +
            `${code ? ` (code "${code}")` : ''}${detail ? ` detail: "${detail.slice(0, 120)}"` : ''}. ` +
            `It should return a sanitised error like /users/:id does ("User does not exist in our database").`
        );

      // FAIL-ON-VULN: no raw DB error / ORM / Postgres code / reflected cast error in the response.
      expect(leaks, `${c.name}: response body must not expose database internals`).toBe(false);
    });
  }

  // Positive control: the endpoint that already does it right must keep doing it right.
  test('GET /users/:id (bad id) returns a clean "not found", proving the correct pattern', async () => {
    const r = await api('GET', `/users/${BAD}`, sessions.student!);
    const body = JSON.stringify(r.body);
    expect([400, 404], 'a bad user id is a clean 4xx').toContain(r.status);
    expect(DB_INTERNALS.test(body), 'the reference endpoint stays clean').toBe(false);
  });
});
