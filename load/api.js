// Logged-in users browsing the app: each virtual user picks a role (weighted by
// LOAD_ROLE_MIX), then visits that role's pages, firing the same read-only API
// calls the browser does. Roles log in once in setup() and share the token, so the
// auth endpoint isn't hammered (use login.js to load-test login itself).
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Trend } from 'k6/metrics';
import { API_URL, baseThresholds, stagesFor, thinkTime } from './lib/config.js';
import { apiLogin, authHeaders } from './lib/auth.js';
import { JOURNEYS, endpointName, roleMix } from './lib/journeys.js';

const pageLoad = new Trend('api_page_load', true);
const ENDPOINT_P95 = Number(__ENV.LOAD_ENDPOINT_P95_MS || 3000);

// One threshold per endpoint, so the summary breaks timings down by endpoint
// and the run fails if any single endpoint is slow.
const endpointThresholds = {};
for (const pages of Object.values(JOURNEYS))
  for (const paths of Object.values(pages))
    for (const p of paths) {
      endpointThresholds[`http_req_duration{name:${endpointName(p)}}`] = [`p(95)<${ENDPOINT_P95}`];
    }

export const options = {
  scenarios: {
    api_users: { executor: 'ramping-vus', startVUs: 0, stages: stagesFor(), gracefulRampDown: '30s', exec: 'apiUsers' }
  },
  thresholds: { ...baseThresholds, ...endpointThresholds, api_page_load: ['p(95)<3000'] },
  setupTimeout: '2m'
};

export function setup() {
  const tokens = {};
  for (const role of Object.keys(JOURNEYS)) {
    const t = apiLogin(role, { phase: 'setup' });
    if (t) tokens[role] = t;
    else console.warn(`Skipping role ${role}: no credentials or login failed.`);
  }
  if (!Object.keys(tokens).length) throw new Error('No role could log in; check credentials in .env.');
  return { tokens };
}

let pick;
const vuTokens = {};

export function apiUsers(data) {
  if (!pick) pick = roleMix(Object.keys(data.tokens));
  const role = pick();
  const pages = Object.entries(JOURNEYS[role]);
  const [pageName, paths] = pages[Math.floor(Math.random() * pages.length)];

  group(`${role}:${pageName}`, () => {
    const started = Date.now();
    const res = fetchPage(role, paths, data);
    pageLoad.add(Date.now() - started, { role, page: pageName });
    check(res, { [`${role} ${pageName}: all API calls 2xx`]: rs => rs.every(r => r.status >= 200 && r.status < 300) });
  });
  sleep(thinkTime());
}

function fetchPage(role, paths, data, retried = false) {
  const token = vuTokens[role] || data.tokens[role];
  // Browsers load a page's API calls in parallel, so use http.batch.
  const res = http.batch(
    paths.map(p => [
      'GET',
      `${API_URL}/api/v1${p}`,
      null,
      {
        headers: authHeaders(token),
        tags: { name: endpointName(p), role },
        timeout: '30s'
      }
    ])
  );
  if (!retried && res.some(r => r.status === 401)) {
    // Token expired during a long run: log this VU in again, once.
    const fresh = apiLogin(role, { phase: 'relogin' });
    if (fresh) {
      vuTokens[role] = fresh;
      return fetchPage(role, paths, data, true);
    }
  }
  return res;
}
