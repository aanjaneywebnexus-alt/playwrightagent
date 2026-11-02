// Shared settings and safety guards for every k6 scenario in load/.
// Run through `npm run load -- <scenario> <profile>` (src/cli/load.ts), which
// loads .env and passes it to k6. Running k6 directly also works if the same
// environment variables are set.

const env = (k, d) => (__ENV[k] !== undefined && __ENV[k] !== '' ? __ENV[k] : d);

function httpsBase(name, fallback) {
  const v = String(env(name, fallback || ''))
    .trim()
    .replace(/\/+$/, '');
  if (!/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(v))
    throw new Error(`${name} must be an https origin, got ${v ? '[invalid]' : '[empty]'}`);
  return v;
}

export const BASE_URL = httpsBase('LOAD_BASE_URL', env('BASE_URL', 'https://skillpassport.hireacoder.in'));
export const API_URL = httpsBase('LOAD_API_URL', 'https://skillpassportapi.hireacoder.in');

if (env('LOAD_TEST_APPROVED') !== 'true' || env('HOSTED_TEST_ENV_APPROVED') !== 'true') {
  throw new Error(
    'Load testing is disabled. Set LOAD_TEST_APPROVED=true and HOSTED_TEST_ENV_APPROVED=true in .env only for a site you are authorized to load test.'
  );
}

// Hard ceiling on concurrent virtual users, whatever the profile asks for.
export const MAX_VUS = Math.max(1, Number(env('LOAD_MAX_VUS', 50)));
const VUS = Math.min(Number(env('LOAD_VUS', 10)), MAX_VUS);
const DURATION = env('LOAD_DURATION', '');
export const THINK_MIN = Number(env('LOAD_THINK_MIN', 1));
export const THINK_MAX = Number(env('LOAD_THINK_MAX', 3));

// Load profiles. Each returns k6 stages for a ramping-vus executor.
const PROFILES = {
  smoke: () => [
    { duration: '1s', target: 1 },
    { duration: DURATION || '30s', target: 1 }
  ],
  load: () => [
    { duration: '1m', target: VUS },
    { duration: DURATION || '5m', target: VUS },
    { duration: '30s', target: 0 }
  ],
  stress: () => [
    { duration: '1m', target: Math.ceil(MAX_VUS * 0.25) },
    { duration: '2m', target: Math.ceil(MAX_VUS * 0.5) },
    { duration: '2m', target: Math.ceil(MAX_VUS * 0.75) },
    { duration: '2m', target: MAX_VUS },
    { duration: DURATION || '3m', target: MAX_VUS },
    { duration: '1m', target: 0 }
  ],
  spike: () => [
    { duration: '30s', target: Math.max(1, Math.ceil(VUS / 5)) },
    { duration: '10s', target: MAX_VUS },
    { duration: DURATION || '1m', target: MAX_VUS },
    { duration: '10s', target: Math.max(1, Math.ceil(VUS / 5)) },
    { duration: '1m', target: Math.max(1, Math.ceil(VUS / 5)) },
    { duration: '10s', target: 0 }
  ],
  soak: () => [
    { duration: '2m', target: VUS },
    { duration: DURATION || '30m', target: VUS },
    { duration: '1m', target: 0 }
  ]
};

export const PROFILE = env('LOAD_PROFILE', 'smoke');
if (!PROFILES[PROFILE])
  throw new Error(`Unknown LOAD_PROFILE "${PROFILE}". Use one of: ${Object.keys(PROFILES).join(', ')}`);

export function stagesFor(cap = MAX_VUS) {
  return PROFILES[PROFILE]().map(s => ({ ...s, target: Math.min(s.target, cap) }));
}

// Pass/fail targets. The abort thresholds stop the test early if the site is
// clearly struggling, so a test never keeps hammering a failing server.
const P95 = Number(env('LOAD_P95_MS', 1500));
const MAX_ERR = Number(env('LOAD_MAX_ERROR_RATE', 0.02));
export const baseThresholds = {
  http_req_failed: [`rate<${MAX_ERR}`, { threshold: 'rate<0.25', abortOnFail: true, delayAbortEval: '30s' }],
  http_req_duration: [`p(95)<${P95}`, 'p(99)<5000'],
  checks: ['rate>0.95']
};

export function thinkTime() {
  return THINK_MIN + Math.random() * Math.max(0, THINK_MAX - THINK_MIN);
}

export function userAgent() {
  return `SkillPassport-QA-LoadTest/1.0 (k6; profile=${PROFILE})`;
}
