import { test, expect } from '@playwright/test';
import { authAllowed } from '../../src/config.js';
import { API_MAX_MS, API_ROLES, bearer, endpointsFor, timedGet, tokenFor } from '../../src/api/client.js';

// Every read endpoint each role's pages call (load/lib/journeys.js) must answer
// 200 with JSON, quickly, and paginated lists must honor page/pageSize.

test.describe('Endpoints per role', () => {
  test.skip(!authAllowed(), 'Set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true');

  for (const role of API_ROLES) {
    for (const path of endpointsFor(role)) {
      test(`${role}: GET ${path}`, async ({ request }) => {
        const token = await tokenFor(request, role);
        test.skip(!token, `${role} could not log in (check .env credentials)`);
        const { res, ms } = await timedGet(request, path, bearer(token!));

        expect(res.status(), await res.text().then(t => t.slice(0, 300))).toBe(200);
        expect(res.headers()['content-type'] ?? '').toContain('application/json');
        const body = await res.json();
        expect(body, 'response body is not empty').not.toBeNull();
        expect(ms, `responded in ${ms} ms (limit API_MAX_MS=${API_MAX_MS})`).toBeLessThan(API_MAX_MS);

        const query = new URLSearchParams(path.split('?')[1] ?? '');
        if (query.has('page') && query.has('pageSize') && typeof body === 'object' && 'total' in body) {
          expect(body.page, 'echoes the requested page').toBe(Number(query.get('page')));
          expect(body.pageSize, 'echoes the requested pageSize').toBe(Number(query.get('pageSize')));
          expect(Number.isInteger(body.total) && body.total >= 0, 'total is a non-negative integer').toBe(true);
          // The list itself never exceeds pageSize.
          const list = Object.values(body).find(Array.isArray) as unknown[] | undefined;
          if (list) expect(list.length).toBeLessThanOrEqual(body.pageSize);
        }
      });
    }
  }
});
