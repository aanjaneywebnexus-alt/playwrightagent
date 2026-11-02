import 'dotenv/config';
import { npmOff } from './npm-flags.js';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { MUTATING } from '../replay.js';
import { RUNS_DIR } from '../prompt/report.js';
import type { PromptRunResult } from '../prompt/agent.js';

// Saves a PASSED AI prompt run as a normal Playwright test, so it can be re-run for free without the AI.
//   npm run prompt:save -- latest
//   npm run prompt:save -- PROMPT-20261028101500-desktop-abcde --name candidate-find-jobs
//   npm run prompt:save -- latest --replace      (replace the saved test for the same prompt)
// Only this command saves tests; runs never save themselves. To keep tests/generated/ free of
// duplicates and bad tests it refuses:
//   - runs that didn't pass, bug hunts, and runs with load tests or file uploads
//   - runs with nothing a test can check (no passed verify, no "text is visible" check, no page change)
// Each passed verify check becomes an assertion that runs the same code (src/prompt/verify.ts).
//   - a run whose actions are identical to a test already saved (tests/generated/index.json)
//   - a second test for the same prompt, site and device, unless --replace
//   - a test that doesn't pass when replayed once right away (it's deleted again); --no-verify
//     skips that replay, e.g. for a test that can't run here.
// Output: tests/generated/<name>.spec.ts. Run them with npm run test:generated.

const OUT_DIR = 'tests/generated';
const INDEX = path.join(OUT_DIR, 'index.json');

type Entry = { file: string; fingerprint: string; promptKey: string; runId: string; prompt: string; savedAt: string };
type Step = PromptRunResult['steps'][number];

const args = process.argv.slice(2);
const env = (k: string) => process.env[`npm_config_${k}`];
const replace = args.includes('--replace') || env('replace') === 'true';
const verify = !npmOff('verify', args);
let name = env('name');
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--name') {
    name = args[++i];
    continue;
  }
  if (args[i].startsWith('--')) continue;
  words.push(args[i]);
}

function fail(message: string): never {
  console.error(`\nNot saved: ${message}`);
  process.exit(1);
}

// ---- Load the run -------------------------------------------------------------------------
const ref = words[0] || 'latest';
const runs = existsSync(RUNS_DIR)
  ? readdirSync(RUNS_DIR)
      .filter(d => existsSync(path.join(RUNS_DIR, d, 'report.json')))
      .sort()
  : [];
const runId = ref === 'latest' ? runs[runs.length - 1] : ref;
if (!runId || !runs.includes(runId))
  fail(ref === 'latest' ? `no prompt runs found in ${RUNS_DIR}.` : `run ${ref} not found in ${RUNS_DIR}.`);
const run = JSON.parse(await readFile(path.join(RUNS_DIR, runId, 'report.json'), 'utf8')) as PromptRunResult;

// ---- Is it a good test? ---------------------------------------------------------------------
if (run.status !== 'passed')
  fail(
    `run ${runId} ${run.status === 'failed' ? 'failed' : `is ${run.status}`}. Only passed runs can be saved; a saved test must pass to be useful.`
  );
if (run.mode === 'hunt')
  fail('bug hunts are exploratory, not repeatable tests. Turn a finding into a prompt test, run it, and save that.');
const okSteps = run.steps.filter(s => s.ok);
const unsupported = okSteps.find(s => s.tool === 'run_load_test' || s.tool === 'upload_file');
if (unsupported) fail(`the run uses ${unsupported.tool}, which saved tests don't support.`);
const ACTIONS = new Set([
  'navigate',
  'click',
  'fill',
  'select_option',
  'press_key',
  'hover',
  'wait_for_text',
  'verify',
  'login',
  'site_login'
]);
const CHECKS = new Set(['wait_for_text', 'verify']);
const actions = okSteps.filter(s => ACTIONS.has(s.tool));
// Only checks that held become assertions: text that really appeared, and verify checks that
// passed (a failed verify the agent later corrected proves nothing here).
const isAssertion = (s: Step) =>
  (s.tool === 'wait_for_text' && / is visible\.$/.test(s.result)) ||
  (s.tool === 'verify' && s.result.startsWith('PASSED'));
if (!actions.some(s => !CHECKS.has(s.tool))) fail('the run has no actions to replay (it only looked at the page).');

// The page the run ended on, from the tools' own results.
let finalUrl: string | undefined;
for (const s of actions) {
  const m =
    /^Loaded (\S+) \(HTTP/.exec(s.result) ??
    /URL now (\S+?)\.$/.exec(s.result) ??
    /Now at (\S+?)\.$/.exec(s.result) ??
    /now on (\S+) \(/.exec(s.result);
  if (m) finalUrl = m[1];
}
const assertions = actions.filter(isAssertion).length + (finalUrl ? 1 : 0);
if (!assertions)
  fail(
    'nothing to check: the run has no passed verify check, never confirmed visible text (wait_for_text) and never changed page. Add "check that ..." to the prompt and run it again.'
  );

// ---- Duplicates -----------------------------------------------------------------------------
const siteKey = run.site ?? 'skillpassport';
const fingerprint = createHash('sha1')
  .update(
    JSON.stringify([
      siteKey,
      run.device.id,
      run.startPath ?? '',
      run.loggedInAtStart ?? false,
      actions.map(s => [s.tool, s.input])
    ])
  )
  .digest('hex')
  .slice(0, 12);
const promptKey = createHash('sha1')
  .update(JSON.stringify([siteKey, run.device.id, run.prompt.trim().replace(/\s+/g, ' ').toLowerCase()]))
  .digest('hex')
  .slice(0, 12);
await mkdir(OUT_DIR, { recursive: true });
const index: Entry[] = existsSync(INDEX) ? JSON.parse(await readFile(INDEX, 'utf8')) : [];
const live = index.filter(e => existsSync(e.file));
const same = live.find(e => e.fingerprint === fingerprint);
if (same) fail(`an identical test is already saved as ${same.file} (from run ${same.runId}).`);
const samePrompt = live.find(e => e.promptKey === promptKey);
if (samePrompt && !replace)
  fail(
    `a test for this prompt on ${run.device.id} is already saved as ${samePrompt.file} (run ${samePrompt.runId}). Use --replace to swap it for this run.`
  );

// ---- Write the test -------------------------------------------------------------------------
const slug =
  (name || run.prompt)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .split('-')
    .slice(0, 8)
    .join('-') || 'saved-test';
let file =
  samePrompt && replace
    ? samePrompt.file
    : path
        .join(OUT_DIR, `${slug}${run.device.id === 'desktop' ? '' : `-${run.device.id}`}.spec.ts`)
        .replace(/\\/g, '/');
for (let n = 2; !(samePrompt && replace) && existsSync(file); n++)
  file = path.join(OUT_DIR, `${slug}-${n}.spec.ts`).replace(/\\/g, '/');

const q = (v: unknown) => JSON.stringify(v);
const roles = [...new Set(actions.filter(s => s.tool === 'login').map(s => (s.input as { role: string }).role))];
const needsAccount =
  !!run.site &&
  (!!run.loggedInAtStart ||
    actions.some(s => s.tool === 'site_login' || /\{\{(USERNAME|PASSWORD)\}\}/.test(JSON.stringify(s.input))));
const mutating = actions.some(
  s =>
    (s.tool === 'click' && MUTATING.test((s.input as { name: string }).name)) ||
    (s.tool === 'press_key' && (s.input as { key: string }).key === 'Enter' && run.mutationsAllowed)
);
const what = (i: { role: string; name: string; within?: string | null }) =>
  q(`${i.role} "${i.name}"${i.within ? ` within "${i.within}"` : ''}`);

const body: string[] = [];
for (const s of actions) {
  const i = s.input as any;
  body.push(`  // step ${s.step}: ${s.tool}`);
  switch (s.tool) {
    case 'navigate':
      body.push(
        `  await page.goto(new URL(${q(i.path)}, BASE + '/').href, { waitUntil: 'domcontentloaded' });`,
        '  await settle(page);'
      );
      break;
    case 'click':
      body.push(
        `  await (await single(locatorFor(page, ${q(i.role)}, ${q(i.name)}, ${q(i.exact)}, ${q(i.within ?? null)}), ${what(i)})).click();`,
        '  await settle(page);'
      );
      break;
    case 'hover':
      body.push(
        `  await (await single(locatorFor(page, ${q(i.role)}, ${q(i.name)}, ${q(i.exact)}, ${q(i.within ?? null)}), ${what(i)})).hover();`
      );
      break;
    case 'fill':
      if (i.value === '{{PASSWORD}}')
        body.push(
          `  await (await single(page.locator('input[type=password]'), 'password field')).fill(account!.password);`
        );
      else
        body.push(
          `  await (await single(page.getByRole(${q(i.role)}, { name: ${q(i.name)} }), ${q(`${i.role} "${i.name}"`)})).fill(${/\{\{USERNAME\}\}/.test(i.value) ? `${q(i.value)}.split('{{USERNAME}}').join(account!.username)` : q(i.value)});`
        );
      break;
    case 'select_option':
      body.push(
        `  await (await single(page.getByLabel(${q(i.name)}), ${q(`select "${i.name}"`)})).selectOption({ label: ${q(i.option)} });`
      );
      break;
    case 'press_key':
      body.push(`  await page.keyboard.press(${q(i.key)});`, '  await settle(page);');
      break;
    case 'wait_for_text':
      if (isAssertion(s))
        body.push(
          `  await expect(page.getByText(${q(i.text)}).first()).toBeVisible({ timeout: ${Math.max(10, Math.min(60, i.timeout_seconds ?? 10)) * 1000} });`
        );
      else body.pop();
      break;
    case 'verify':
      // The same code that measured it during the AI run, so the saved test checks it identically.
      if (isAssertion(s))
        body.push(
          `  { const r = await runVerify(page, ${q(i)}); expect(r.passed, ${q(i.check)} + ': ' + r.measured).toBe(true); }`
        );
      else body.pop();
      break;
    case 'login':
      body.push(`  await login(page, credentialsFor(${q(i.role)})!.email, credentialsFor(${q(i.role)})!.password);`);
      break;
    case 'site_login':
      body.push(
        `  { const r = await siteLogin(page, BASE, account!, ${q(i.login_path ?? undefined)}); expect(r.ok, r.message).toBe(true); }`
      );
      break;
  }
}
if (finalUrl)
  body.push(
    '  // The run ended on this page.',
    `  expect(new URL(page.url()).pathname).toBe(${q(new URL(finalUrl).pathname)});`
  );

const startUrl = run.startPath ? `new URL(${q(run.startPath)}, BASE + '/').href` : 'BASE';
const imports = [
  `import { test, expect, type Page } from '@playwright/test';`,
  `import { locatorFor, single } from '../../src/replay.js';`,
  ...(actions.some(s => s.tool === 'verify' && isAssertion(s))
    ? [`import { runVerify } from '../../src/prompt/verify.js';`]
    : []),
  `import { resolveDevices } from '../../src/devices.js';`,
  ...(roles.length
    ? [`import { login } from '../../src/login.js';`, `import { credentialsFor } from '../../src/roles.js';`]
    : []),
  ...(roles.length || (mutating && !run.site)
    ? [
        `import { ${[roles.length ? 'authAllowed' : '', mutating && !run.site ? 'mutationAllowed' : ''].filter(Boolean).join(', ')} } from '../../src/config.js';`
      ]
    : []),
  ...(needsAccount
    ? [
        `import { ${[run.loggedInAtStart || actions.some(s => s.tool === 'site_login') ? 'siteLogin' : '', 'resolveCredentials'].filter(Boolean).join(', ')} } from '../../src/site/login.js';`
      ]
    : [])
];
const guards = [
  `  test.skip(testInfo.project.name !== 'desktop-chromium', 'Saved tests run once, in desktop-chromium; the device is set by test.use above.');`,
  ...roles.map(
    r =>
      `  test.skip(!authAllowed() || !credentialsFor(${q(r)}), 'Needs ENABLE_AUTH_TESTS, HOSTED_TEST_ENV_APPROVED and the ${r} account in .env.');`
  ),
  ...(needsAccount
    ? [
        `  const account = resolveCredentials(BASE, {});`,
        `  test.skip(!account, 'Needs the test account for this site in .env (SITE_URL, SITE_USERNAME, SITE_PASSWORD).');`
      ]
    : []),
  ...(mutating
    ? [
        run.site
          ? `  test.skip(process.env.SITE_ALLOW_SUBMIT !== 'true', 'This test changes data on the site; set SITE_ALLOW_SUBMIT=true to run it (only on a site you own).');`
          : `  test.skip(!mutationAllowed(), 'This test changes data; it needs ENABLE_MUTATIONS, HOSTED_TEST_ENV_APPROVED, and PRODUCTION_CONFIRM on the live site.');`
      ]
    : [])
];

const source = `// Saved by npm run prompt:save from prompt run ${runId} on ${new Date().toISOString().slice(0, 10)}.
// Fingerprint ${fingerprint}: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
${run.prompt
  .split('\n')
  .map(l => `//   ${l}`)
  .join('\n')}
//
// What the AI checked when the run passed (kept as documentation; the assertions below replay them):
${run.checks.map(c => `//   ${c.passed ? 'PASS' : 'FAIL'} [${c.source ?? 'older run'}] ${c.name}: ${c.evidence}`.replace(/\n/g, ' ').slice(0, 200)).join('\n')}
${imports.join('\n')}

const BASE = ${run.site ? q(run.site) : `(process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in').replace(/\\/$/, '')`};
const device = resolveDevices(${q(run.device.id)})[0];
test.use({ ...device.context, browserName: device.browser });

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
}

test(${q(`${slug} [${run.device.id}]`)}, async ({ page }, testInfo) => {
${guards.join('\n')}
  await page.goto(${startUrl}, { waitUntil: 'domcontentloaded' });
${run.loggedInAtStart ? `  { const r = await siteLogin(page, BASE, account!); expect(r.ok, r.message).toBe(true); }\n  await page.goto(${startUrl}, { waitUntil: 'domcontentloaded' });\n` : ''}  await settle(page);
${body.join('\n')}
});
`;
await writeFile(file, source);
console.log(
  `Wrote ${file}: ${actions.length} steps, ${assertions} assertion(s)${mutating ? ', changes data (guarded)' : ''}.`
);

// ---- Replay once; keep it only if it passes ------------------------------------------------
if (verify) {
  console.log('Replaying it once to make sure it passes...');
  const outcome = await replayOnce(file);
  if (outcome.status !== 'passed') {
    if (samePrompt && replace)
      console.error(
        '(The previous test for this prompt was already overwritten; restore it from version control if you need it.)'
      );
    await rm(file, { force: true });
    fail(
      outcome.status === 'skipped'
        ? `the test couldn't be checked here because it was skipped (${outcome.message}). Fix that, or save with --no-verify to keep it unchecked.`
        : `the saved test failed when replayed, so it was deleted: ${outcome.message}`
    );
  }
  console.log('Replay passed.');
}

const entry: Entry = { file, fingerprint, promptKey, runId, prompt: run.prompt, savedAt: new Date().toISOString() };
await writeFile(INDEX, JSON.stringify([...live.filter(e => e.file !== file), entry], null, 2) + '\n');
console.log(
  `\nSaved: ${file}\nRun it (no AI, no cost): npm run test:generated${verify ? '' : '\n(Not replayed: --no-verify.)'}`
);

async function replayOnce(specFile: string): Promise<{ status: 'passed' | 'failed' | 'skipped'; message: string }> {
  const jsonFile = path.resolve('artifacts', 'prompt-save-verify.json');
  const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
  const code = await new Promise<number>(resolve => {
    const child = spawn(
      process.execPath,
      [cli, 'test', specFile, '--project=desktop-chromium', '--reporter=json', '--workers=1'],
      {
        stdio: ['ignore', 'ignore', 'inherit'],
        // No AI review cost while checking, and the JSON goes to a file, not the console.
        env: { ...process.env, UI_AI_REVIEW: 'off', PLAYWRIGHT_JSON_OUTPUT_NAME: jsonFile }
      }
    );
    child.on('exit', c => resolve(c ?? 1));
  });
  const report = existsSync(jsonFile) ? JSON.parse(await readFile(jsonFile, 'utf8')) : null;
  await rm(jsonFile, { force: true });
  const results = (report?.suites ?? []).flatMap(function walk(s: any): any[] {
    return [...(s.specs ?? []).flatMap((sp: any) => sp.tests ?? []), ...(s.suites ?? []).flatMap(walk)];
  });
  const t = results[0];
  if (!t) return { status: 'failed', message: `no test result (Playwright exit code ${code})` };
  if (t.status === 'skipped')
    return { status: 'skipped', message: t.annotations?.find((a: any) => a.type === 'skip')?.description ?? 'skipped' };
  const err = t.results?.[0]?.error?.message as string | undefined;
  return code === 0 && t.status === 'expected'
    ? { status: 'passed', message: '' }
    : {
        status: 'failed',
        message: (err ?? 'failed')
          .replace(/\x1b\[[0-9;]*m/g, '')
          .split('\n')
          .slice(0, 3)
          .join(' ')
      };
}
