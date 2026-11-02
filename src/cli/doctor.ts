import 'dotenv/config';
import { baseURL, isProduction, authAllowed, mutationAllowed, productionGuard } from '../config.js';
import { loadAllowed } from '../load/run.js';
import { roles, credentialsFor, type Role } from '../roles.js';
console.log('SkillPassport QA — configuration check (never prints secrets)');
console.log('Target:', new URL(baseURL).origin, 'Production:', isProduction(baseURL));
console.log('Authentication read-only enabled:', authAllowed());
console.log('State-changing tests enabled:', mutationAllowed());
const guard = productionGuard(process.env.WORKFLOW_BASE_URL || baseURL, 'Data-changing tests');
console.log(
  'Production guard:',
  guard
    ? 'ON - data-changing tests are blocked on the live site (PRODUCTION_CONFIRM not set)'
    : isProduction(baseURL)
      ? 'confirmed via PRODUCTION_CONFIRM - data-changing tests may run on the live site'
      : 'not needed (not the live site)'
);
const load = loadAllowed();
console.log('Load tests:', load ? 'blocked - ' + load.split(' If you')[0] : 'allowed');
for (const r of Object.keys(roles) as Role[]) console.log(r, credentialsFor(r) ? 'configured' : 'missing');
// The AI features use Anthropic; listing models is free and proves the key works.
if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN)
  console.log('AI key: not configured (ANTHROPIC_API_KEY)');
else {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  try {
    await new Anthropic().models.list({ limit: 1 });
    console.log('AI key: configured and working');
  } catch (e) {
    console.log(
      'AI key: configured but NOT working -',
      e instanceof Anthropic.AuthenticationError
        ? 'the API rejected it (401); put a valid key in .env'
        : (e as Error).message.split('\n')[0]
    );
  }
}
