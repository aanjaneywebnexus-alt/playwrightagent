import 'dotenv/config';
import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import { credentialsFor, type Role } from '../roles.js';
import { JOURNEYS } from '../../load/lib/journeys.js';

// Helpers for the API test suite (tests/api). Tests call the SkillPassport REST
// API directly, with no browser: one endpoint, one behavior per test.

export const API_URL =
  (process.env.API_BASE_URL || process.env.LOAD_API_URL || 'https://skillpassportapi.hireacoder.in').replace(
    /\/+$/,
    ''
  ) + '/api/v1';
export const API_MAX_MS = Number(process.env.API_MAX_MS || 2000);

// Roles that have API journeys (the recruiter/reviewer job-company roles have none recorded yet).
export const API_ROLES = Object.keys(JOURNEYS) as Role[];

// The API requires a UUID deviceId; same fixed ids as the load tests.
const DEVICE_IDS: Record<string, string> = {
  candidate: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e01',
  superAdmin: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e02',
  jobCompanyAdmin: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e03',
  jobCompanyRecruiter: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e04',
  jobCompanyReviewer: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e05',
  verifierCompany: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e06',
  reviewerCompany: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e07'
};
export const deviceIdFor = (role: string) => DEVICE_IDS[role] ?? '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e00';

// One login per role per test run: the token is reused across test files in the worker.
const tokens = new Map<string, Promise<string | null>>();

export function tokenFor(request: APIRequestContext, role: Role): Promise<string | null> {
  if (!tokens.has(role)) {
    tokens.set(
      role,
      (async () => {
        const c = credentialsFor(role);
        if (!c) return null;
        const res = await request.post(`${API_URL}/auth/login`, {
          data: { email: c.email, password: c.password, deviceId: deviceIdFor(role) }
        });
        if (res.status() !== 200) return null;
        return (await res.json()).accessToken ?? null;
      })()
    );
  }
  return tokens.get(role)!;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Every distinct GET path (with query) a role's pages call. */
export function endpointsFor(role: string): string[] {
  return [...new Set(Object.values(JOURNEYS[role] ?? {}).flat())];
}

// Endpoints every logged-in role uses; excluded from the permission matrix.
const SHARED = /^\/(auth\/me|notifications|lookups|country-master|company\/profile)(\/|\?|$)/;
/** One path per route (first query variant) used only by this role. */
export function roleOnlyEndpoints(role: string): string[] {
  const byRoute = new Map<string, string>();
  for (const p of endpointsFor(role))
    if (!SHARED.test(p) && !byRoute.has(p.split('?')[0])) byRoute.set(p.split('?')[0], p);
  return [...byRoute.values()];
}

/** GET with timing, so tests can assert on response time too. */
export async function timedGet(request: APIRequestContext, path: string, headers: Record<string, string> = {}) {
  const started = Date.now();
  const res = await request.get(`${API_URL}${path}`, { headers, failOnStatusCode: false });
  return { res, ms: Date.now() - started };
}

/** The API's error envelope: { code, message, details? }. */
export async function expectErrorBody(res: APIResponse, code?: string) {
  expect(res.headers()['content-type'] ?? '').toContain('application/json');
  const body = await res.json();
  expect(typeof body.code, 'error body has a code').toBe('string');
  expect(typeof body.message, 'error body has a message').toBe('string');
  if (code) expect(body.code).toBe(code);
  // Errors must not leak internals.
  expect(JSON.stringify(body)).not.toMatch(/stack|at \w+ \(|node_modules|SELECT |sql|ECONN/i);
  return body;
}
