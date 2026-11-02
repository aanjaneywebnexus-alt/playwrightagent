import http from 'k6/http';
import { API_URL, userAgent } from './config.js';

// Role -> env prefix, same as src/roles.ts.
export const ROLE_PREFIX = {
  candidate: 'CANDIDATE',
  superAdmin: 'SUPER_ADMIN',
  jobCompanyAdmin: 'JOB_COMPANY_ADMIN',
  jobCompanyRecruiter: 'JOB_COMPANY_RECRUITER',
  jobCompanyReviewer: 'JOB_COMPANY_REVIEWER',
  verifierCompany: 'VERIFIER_COMPANY',
  reviewerCompany: 'REVIEWER_COMPANY'
};

// The API requires a UUID deviceId (the web app keeps one in localStorage as
// sp_device_id). Use one fixed id per role so a load run doesn't register
// hundreds of new devices on the test accounts.
const DEVICE_IDS = {
  candidate: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e01',
  superAdmin: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e02',
  jobCompanyAdmin: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e03',
  jobCompanyRecruiter: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e04',
  jobCompanyReviewer: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e05',
  verifierCompany: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e06',
  reviewerCompany: '6b1f0c2e-4a51-4c8e-9a0d-1f3b5c7d9e07'
};

export function credentials(role) {
  const p = ROLE_PREFIX[role];
  const email = (__ENV[`${p}_EMAIL`] || '').trim();
  const password = __ENV[`${p}_PASSWORD`] || '';
  return email && password ? { email, password } : null;
}

// Logs in through the API exactly like the web app (POST /auth/login) and
// returns the bearer token, or null. Credentials and tokens are never logged.
export function apiLogin(role, tags = {}) {
  const c = credentials(role);
  if (!c) return null;
  const res = http.post(
    `${API_URL}/api/v1/auth/login`,
    JSON.stringify({ email: c.email, password: c.password, deviceId: DEVICE_IDS[role] }),
    {
      headers: { 'Content-Type': 'application/json', 'User-Agent': userAgent() },
      tags: { name: 'POST /auth/login', ...tags },
      timeout: '20s'
    }
  );
  if (res.status !== 200) return null;
  try {
    return res.json('accessToken') || null;
  } catch {
    return null;
  }
}

export function authHeaders(token) {
  return { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': userAgent() };
}
