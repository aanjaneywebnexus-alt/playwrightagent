import http from 'k6/http';
import { check, sleep } from 'k6';

const base = (__ENV.LOAD_BASE_URL || '').trim().replace(/\/+$/, '');
if (!/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?(?:\/.*)?$/.test(base)) {
  throw new Error('LOAD_BASE_URL must be a valid HTTPS URL (received: ' + (base ? '[invalid value]' : '[empty]') + ')');
}
if (__ENV.LOAD_TEST_APPROVED !== 'true' || __ENV.HOSTED_TEST_ENV_APPROVED !== 'true') {
  throw new Error(
    'Set LOAD_TEST_APPROVED=true and HOSTED_TEST_ENV_APPROVED=true to allow this single-request smoke test'
  );
}

export const options = {
  scenarios: { smoke: { executor: 'shared-iterations', vus: 1, iterations: 1, maxDuration: '30s' } },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<3000'] }
};

export default function () {
  const res = http.get(base + '/login', { timeout: '10s', tags: { test: 'single-request-smoke' } });
  check(res, { 'login route reachable': r => r.status >= 200 && r.status < 400 });
  sleep(1);
}
