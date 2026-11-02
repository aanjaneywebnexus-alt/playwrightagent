// Load on the login endpoint itself: many users signing in at once (e.g. a
// morning rush). Uses a fixed arrival rate, capped low by default, because each
// login creates a session and may trip rate limiting or account lockout.
import { check, sleep } from 'k6';
import { baseThresholds, PROFILE } from './lib/config.js';
import { apiLogin, credentials, ROLE_PREFIX } from './lib/auth.js';

// Logins per second. Smoke is 1/s for 20s; other profiles use LOAD_LOGIN_RATE (default 2),
// never above LOAD_LOGIN_MAX_RATE (default 10).
const RATE =
  PROFILE === 'smoke' ? 1 : Math.min(Number(__ENV.LOAD_LOGIN_RATE || 2), Number(__ENV.LOAD_LOGIN_MAX_RATE || 10));
const DURATION = __ENV.LOAD_DURATION || (PROFILE === 'smoke' ? '20s' : '1m');
const ROLES = Object.keys(ROLE_PREFIX).filter(r => credentials(r));

export const options = {
  scenarios: {
    logins: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: Math.max(2, RATE * 2),
      maxVUs: Math.max(4, RATE * 5),
      exec: 'logins'
    }
  },
  thresholds: {
    ...baseThresholds,
    // Setup's credential checks are excluded from the error rate; the overall
    // metric keeps only the safety abort.
    http_req_failed: [{ threshold: 'rate<0.25', abortOnFail: true, delayAbortEval: '30s' }],
    'http_req_failed{phase:load}': [`rate<${Number(__ENV.LOAD_MAX_ERROR_RATE || 0.02)}`],
    'http_req_duration{name:POST /auth/login}': ['p(95)<2000']
  }
};

export function setup() {
  // Only load-test accounts whose credentials actually work, so bad .env entries
  // don't show up as server errors.
  const roles = ROLES.filter(r => {
    const ok = !!apiLogin(r, { phase: 'setup' });
    if (!ok) console.warn(`Skipping role ${r}: login failed (check its .env credentials).`);
    return ok;
  });
  if (!roles.length) throw new Error('No role could log in; check credentials in .env.');
  return { roles };
}

export function logins(data) {
  const role = data.roles[Math.floor(Math.random() * data.roles.length)];
  const token = apiLogin(role, { phase: 'load' });
  check(token, { 'login returns access token': t => !!t });
  sleep(0.1);
}
