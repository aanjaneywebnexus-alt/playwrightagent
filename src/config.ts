import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
export const baseURL = process.env.BASE_URL || 'https://skillpassport.hireacoder.in';
export const loginPath = process.env.LOGIN_PATH || '/login';
const prodHosts = ['skillpassport.hireacoder.in', 'skillpassportapi.hireacoder.in'];
export function isProduction(input: string): boolean {
  try {
    const u = new URL(input);
    return prodHosts.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch {
    return true;
  }
}
export function authAllowed(): boolean {
  return (
    process.env.ENABLE_AUTH_TESTS === 'true' &&
    (process.env.HOSTED_TEST_ENV_APPROVED === 'true' ||
      !isProduction(baseURL) ||
      process.env.PRODUCTION_AUTH_APPROVED === 'true')
  );
}
export function mutationAllowed(): boolean {
  const v = process.env.WORKFLOW_BASE_URL || '';
  return (
    !!v &&
    /^https:\/\//.test(v) &&
    process.env.ENABLE_MUTATIONS === 'true' &&
    (process.env.HOSTED_TEST_ENV_APPROVED === 'true' || !isProduction(v)) &&
    !productionGuard(v, 'Data-changing tests')
  );
}

export function e2eMutationReason(target = process.env.WORKFLOW_BASE_URL || baseURL): string | null {
  if (process.env.HOSTED_TEST_ENV_APPROVED !== 'true') {
    return 'Set HOSTED_TEST_ENV_APPROVED=true for an authorized test environment.';
  }
  if (process.env.ENABLE_MUTATIONS !== 'true') {
    return 'Set ENABLE_MUTATIONS=true to permit data-changing tests.';
  }
  if (process.env.RUN_E2E !== 'true') {
    return 'Set RUN_E2E=true to enable recorded end-to-end journeys.';
  }
  return productionGuard(target, 'Data-changing journeys');
}

// Production guard: the .env flags alone (ENABLE_MUTATIONS, RUN_E2E, LOAD_TEST_APPROVED) are not
// enough to change data on, or load test, the live site. That also needs PRODUCTION_CONFIRM set to
// the live hostname, e.g. PRODUCTION_CONFIRM=skillpassport.hireacoder.in, in .env or for one run.
/** Why `what` is blocked against `target`, or null when it is allowed. */
export function productionGuard(target: string, what: string): string | null {
  if (!isProduction(target)) return null;
  let host = target;
  try {
    host = new URL(target).hostname;
  } catch {
    /* reported as-is below */
  }
  const confirmed = (process.env.PRODUCTION_CONFIRM || '').split(',').map(h => h.trim().toLowerCase());
  if (confirmed.includes(host.toLowerCase())) return null;
  return `${what} against the LIVE site ${host} are blocked by the production guard. If you really mean to, set PRODUCTION_CONFIRM=${host} in .env (or for this one run).`;
}

/** Interactive commands may confirm by typing the hostname instead of setting PRODUCTION_CONFIRM. */
export async function confirmProduction(target: string, what: string): Promise<boolean> {
  const blocked = productionGuard(target, what);
  if (!blocked) return true;
  console.error(`\n${blocked}`);
  if (!process.stdin.isTTY) return false;
  const host = new URL(target).hostname;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`Type ${host} to continue anyway, or press Enter to stop: `)).trim().toLowerCase();
  rl.close();
  if (typed !== host) return false;
  // Child processes (k6, Playwright) inherit the confirmation for this run only.
  process.env.PRODUCTION_CONFIRM = [process.env.PRODUCTION_CONFIRM, host].filter(Boolean).join(',');
  return true;
}
