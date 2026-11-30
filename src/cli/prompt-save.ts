import 'dotenv/config';
import { npmOff } from './npm-flags.js';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { stripVTControlCharacters } from 'node:util';
import path from 'node:path';
import * as prettier from 'prettier';
import { MUTATING } from '../replay.js';
import { accountKey } from '../site/login.js';
import { RUNS_DIR } from '../prompt/report.js';
import type { PromptRunResult } from '../prompt/agent.js';
import type { VerifyInput } from '../prompt/verify.js';

// Saves an AI prompt run as a normal Playwright test, so it can be re-run for free without the AI.
//   npm run prompt:save -- latest
//   npm run prompt:save -- PROMPT-20261028101500-desktop-abcde --name candidate-find-jobs
//   npm run prompt:save -- latest --replace      (replace the saved test for the same prompt)
// npm run prompt and npm run site also call this after every passed or failed run
// (src/cli/auto-save.ts; --no-save or AUTO_SAVE_TESTS=false turns that off).
// Output, one folder per site: tests/generated/<site>/passed/ or .../failed/<name>.spec.ts, and
// <name>.md, the same test written out as a test case (steps and expected results) for people.
//   - A passed run becomes a working test: it must pass on replay.
//   - A failed run becomes a bug check: the checks code measured as failed are replayed expecting
//     the right result, so it fails while the bug is there and passes once it's fixed. It must
//     fail on replay, and only at those checks. npm run bugs re-checks them; normal runs skip them.
// Each passed verify check becomes an assertion that runs the same code (src/prompt/verify.ts).
// Detours the AI took are left out, and exact counts of live data are replayed as "at least 1"
// (see withoutDetours and loosened below). To keep the folders free of duplicates and bad tests
// it refuses:
//   - blocked/incomplete/unverified runs, bug hunts, and runs with load tests or file uploads
//   - runs with no check a test can replay (no verify, no "text is visible" check); ending on the
//     right page alone isn't enough. The AI's own judgments are listed as "not checked".
//   - a failed run whose failure no code measured (only the AI's judgment, or a step it couldn't do)
//   - a run whose actions are identical to a test already saved (tests/generated/index.json)
//   - a second test for the same prompt, site and device, unless --replace
//   - a test that doesn't behave as saved when replayed once right away (it's deleted again);
//     --no-verify skips that replay, e.g. for a test that can't run here.

const OUT_DIR = 'tests/generated';
const INDEX = path.join(OUT_DIR, 'index.json');

type Entry = {
  file: string;
  fingerprint: string;
  promptKey: string;
  runId: string;
  prompt: string;
  savedAt: string;
  site?: string;
  outcome?: 'passed' | 'failed';
  /** The named .env account the test logs in with (--account); unset for the default account. */
  account?: string;
};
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
if (run.status !== 'passed' && run.status !== 'failed')
  fail(
    `run ${runId} is ${run.status}. Only passed runs (saved as working tests) and failed runs (saved as bug checks) can be saved.`
  );
const outcome: 'passed' | 'failed' = run.status;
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
// A failed run is saved as a bug check: each check code measured as failed (its last attempt) is
// replayed expecting the result the AI asked for.
const failedNames = new Set(run.checks.filter(c => !c.passed && c.source === 'code').map(c => c.name));
const lastVerify = new Map<string, Step>();
for (const s of actions) if (s.tool === 'verify') lastVerify.set((s.input as VerifyInput).check, s);
const isBugCheck = (s: Step) =>
  outcome === 'failed' &&
  s.tool === 'verify' &&
  s.result.startsWith('FAILED') &&
  failedNames.has((s.input as VerifyInput).check) &&
  lastVerify.get((s.input as VerifyInput).check) === s;
const bugChecks = actions.filter(isBugCheck);
const measuredOf = (s: Step) =>
  s.result
    .replace(/^FAILED "[^"]*": /, '')
    .replace(/\s+/g, ' ')
    .slice(0, 200);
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
// After a failure the AI often looks around elsewhere, so a bug check doesn't pin the last page.
if (outcome === 'failed') finalUrl = undefined;
// Ending on the right page alone proves too little: a test must replay at least one real check.
const checksReplayed = actions.filter(isAssertion).length;
if (outcome === 'failed' && !bugChecks.length)
  fail(
    'no code-measured failure to re-check: the run failed only on checks the AI judged itself (from a screenshot or the page) or on steps it couldn\'t do. Write the failing part as "check that ..." so verify measures it.'
  );
if (!checksReplayed && !bugChecks.length)
  fail(
    'nothing to check: none of the run\'s checks can be replayed by code (no passed verify check and no confirmed visible text). Write the prompt as "check that ..." so the AI measures each result with verify, and run it again.'
  );
const assertions = checksReplayed + bugChecks.length + (finalUrl ? 1 : 0);
// The AI's own judgments (from a screenshot or the page) have no code to replay; say so instead of
// letting their verdict suggest the saved test covers them.
const notReplayed = run.checks.filter(c => c.source !== 'code');

// ---- Duplicates -----------------------------------------------------------------------------
const siteKey = run.site ?? 'skillpassport';
const fingerprint = createHash('sha1')
  .update(
    JSON.stringify([
      siteKey,
      run.device.id,
      run.startPath ?? '',
      run.loggedInAtStart ?? false,
      actions.map(s => [s.tool, s.input]),
      // Only when set, so tests saved before named accounts existed keep their fingerprint.
      ...(run.account ? [run.account] : [])
    ])
  )
  .digest('hex')
  .slice(0, 12);
const promptKey = createHash('sha1')
  .update(
    JSON.stringify([
      siteKey,
      run.device.id,
      run.prompt.trim().replace(/\s+/g, ' ').toLowerCase(),
      // The same prompt as another account is a different test.
      ...(run.account ? [run.account] : [])
    ])
  )
  .digest('hex')
  .slice(0, 12);
// One folder per site, then passed/ or failed/.
const siteHost = new URL(
  run.site ?? (process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in')
).hostname.replace(/^www\./, '');
const OUT = path.join(OUT_DIR, siteHost, outcome).replace(/\\/g, '/');
const SRC = path.relative(OUT, 'src').replace(/\\/g, '/');
await mkdir(OUT, { recursive: true });
const index: Entry[] = existsSync(INDEX) ? JSON.parse(await readFile(INDEX, 'utf8')) : [];
const live = index.filter(e => existsSync(e.file));
const same = live.find(e => e.fingerprint === fingerprint);
// --replace may regenerate a test from the same run (e.g. after the saved-test code changed).
if (same && !replace) fail(`an identical test is already saved as ${same.file} (from run ${same.runId}).`);
const samePrompt = live.find(e => e.promptKey === promptKey);
if (samePrompt && !replace)
  fail(
    `a test for this prompt on ${run.device.id} is already saved as ${samePrompt.file} (run ${samePrompt.runId}). Use --replace to swap it for this run.`
  );

// ---- Write the test -------------------------------------------------------------------------
// Named after the prompt's first sentence (or --name), not words cut off mid-sentence.
const title = name || run.prompt.trim().split(/\n|(?<=[.!?])\s+/)[0];
const slug =
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .split('-')
    .slice(0, 8)
    .join('-') || 'saved-test';
// --replace keeps the old file name, in this run's folder (a bug check can replace a working test
// or the other way round; the old file is removed once the new one is saved).
let file = path
  .join(
    OUT,
    samePrompt && replace
      ? path.basename(samePrompt.file)
      : `${slug}${run.device.id === 'desktop' ? '' : `-${run.device.id}`}.spec.ts`
  )
  .replace(/\\/g, '/');
for (let n = 2; !(samePrompt && replace) && existsSync(file); n++)
  file = path.join(OUT, `${slug}-${n}.spec.ts`).replace(/\\/g, '/');

const q = (v: unknown) => JSON.stringify(v);
const roles = [...new Set(actions.filter(s => s.tool === 'login').map(s => (s.input as { role: string }).role))];
const needsAccount =
  !!run.site &&
  (!!run.loggedInAtStart ||
    actions.some(s => s.tool === 'site_login' || /\{\{(USERNAME|PASSWORD)\}\}/.test(JSON.stringify(s.input))));
// Typing into a form and then clicking or pressing a key, in a run that was allowed to change data,
// may well have created or edited something ("Add", "Next", "Done" aren't in MUTATING), so such a
// site test is guarded too. Login fields don't count.
const typedThenActed = actions.some(
  (s, i) =>
    (s.tool === 'fill' || s.tool === 'select_option') &&
    !/\{\{(USERNAME|PASSWORD)\}\}/.test(String((s.input as { value?: string }).value ?? '')) &&
    actions.slice(i + 1).some(a => a.tool === 'click' || a.tool === 'press_key')
);
const mutating = actions.some(
  s =>
    (s.tool === 'click' && MUTATING.test((s.input as { name: string }).name)) ||
    (s.tool === 'press_key' && (s.input as { key: string }).key === 'Enter' && run.mutationsAllowed) ||
    (!!run.site && run.mutationsAllowed && typedThenActed)
);
const what = (i: { role: string; name: string; within?: string | null }) =>
  q(`${i.role} "${i.name}"${i.within ? ` within "${i.within}"` : ''}`);

// The AI sometimes wanders before it finds the right page: it opens a page, clicks around, then
// navigates straight to the one it wanted. A navigate starts the page afresh, so plain navigation
// just before it (other navigates, hovers, clicks that don't change data) is a detour the test
// needn't repeat. Logins, typing, choices, key presses and checks are always kept. If the test
// fails without the detour, it is saved with every step instead (see the replay below).
const isDetour = (s: Step) =>
  s.tool === 'navigate' ||
  s.tool === 'hover' ||
  (s.tool === 'click' && !MUTATING.test((s.input as { name: string }).name)) ||
  (CHECKS.has(s.tool) && !isAssertion(s) && !isBugCheck(s));
function withoutDetours(list: Step[]): Step[] {
  const out: Step[] = [];
  for (const s of list) {
    if (s.tool === 'navigate') while (out.length && isDetour(out[out.length - 1])) out.pop();
    out.push(s);
  }
  return out;
}

// A count of live data ("Result count is 2") breaks as soon as someone adds a record, even though
// the feature still works. Unless the prompt itself asks for that number, replay it as "at least 1".
// The same goes for a number inside expected text ("2 jobs found"): unless the prompt mentions it,
// any number matches there. Only standalone numbers; ones inside names like "QA-TEST-12" stay.
const LIVE_NUMBER = /(?<![\w.-])\d[\d,]*(?!\w|[.-]\d)/g;
const inPrompt = (n: string) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(run.prompt);
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function livePattern(text: string): string | undefined {
  const numbers = text.match(LIVE_NUMBER) ?? [];
  if (numbers.every(inPrompt)) return undefined;
  return text
    .split(LIVE_NUMBER)
    .map(
      (part, k) =>
        (k ? (inPrompt(numbers[k - 1]) ? escapeRegExp(numbers[k - 1]) : '\\d[\\d,]*') : '') + escapeRegExp(part)
    )
    .join('');
}
const anyNumberNote = 'replayed with any number in place of the live-data number';

function loosened(i: VerifyInput): { input: VerifyInput; note?: string } {
  if (i.kind === 'text_visible' && i.text) {
    const pattern = livePattern(i.text);
    return pattern ? { input: { ...i, pattern }, note: anyNumberNote } : { input: i };
  }
  if (i.kind !== 'count' || i.compare === 'at_most' || !i.number || (i.compare === 'at_least' && i.number <= 1))
    return { input: i };
  if (new RegExp(`(^|\\D)${i.number}(\\D|$)`).test(run.prompt)) return { input: i };
  return {
    input: { ...i, compare: 'at_least', number: 1 },
    note: `replayed as "at least 1": the exact count (${i.compare === 'equals' ? '' : 'at least '}${i.number}) depends on live data`
  };
}
const checkText = (i: VerifyInput) => {
  const { note } = loosened(i);
  return `${i.check}${note ? ` (${note})` : ''}`;
};

function bodyFor(list: Step[]): string[] {
  const body: string[] = [];
  for (const s of list) {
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
          `  await (await single(locatorFor(page, ${q(i.role)}, ${q(i.name)}, ${q(i.exact)}, ${q(i.within ?? null)}), ${what(i)}, ${q(i.within ?? null)})).click();`,
          '  await settle(page);'
        );
        break;
      case 'hover':
        body.push(
          `  await (await single(locatorFor(page, ${q(i.role)}, ${q(i.name)}, ${q(i.exact)}, ${q(i.within ?? null)}), ${what(i)}, ${q(i.within ?? null)})).hover();`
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
        if (isAssertion(s)) {
          const seen = {
            check: `"${i.text}" is visible`,
            kind: 'text_visible',
            text: i.text,
            role: null,
            name: null,
            within: null,
            compare: null,
            number: null,
            ...(livePattern(i.text) ? { pattern: livePattern(i.text) } : {})
          };
          body.push(
            `  try { await expect(page.getByText(${livePattern(i.text) ? `new RegExp(${q(livePattern(i.text))}, 'i')` : q(i.text)}).first()).toBeVisible({ timeout: ${Math.max(10, Math.min(60, i.timeout_seconds ?? 10)) * 1000} }); }`,
            `  catch (e) { await attachFailure(page, testInfo, ${q(seen)}, { passed: false, measured: 'not visible' }); throw e; }`
          );
        } else body.pop();
        break;
      case 'verify':
        // The same code that measured it during the AI run, so the saved test checks it identically.
        // A live-data count is loosened (see loosened above).
        if (isAssertion(s))
          body.push(
            `  { const v = ${q(loosened(i).input)} as const; const r = await runVerify(page, v); await attachFailure(page, testInfo, v, r); expect(r.passed, ${q(checkText(i))} + ': ' + r.measured).toBe(true); }`
          );
        // A known bug: expect the right result, exactly as asked (no loosening), and keep going so
        // every bug in the test is reported.
        else if (isBugCheck(s))
          body.push(
            `  // Known bug: when saved, this measured ${measuredOf(s)}`,
            `  { const v = ${q(i)} as const; const r = await runVerify(page, v); await attachFailure(page, testInfo, v, r); expect.soft(r.passed, ${q(`BUG: ${i.check}`)} + ': ' + r.measured).toBe(true); }`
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
  return body;
}

const startUrl = run.startPath ? `new URL(${q(run.startPath)}, BASE + '/').href` : 'BASE';
const imports = [
  `import { test, expect, type Page } from '@playwright/test';`,
  `import { locatorFor, single } from '${SRC}/replay.js';`,
  // attachFailure puts a highlighted screenshot of a failed check in the Playwright report.
  ...(actions.some(s => s.tool === 'verify' && (isAssertion(s) || isBugCheck(s)))
    ? [`import { attachFailure, runVerify } from '${SRC}/prompt/verify.js';`]
    : actions.some(isAssertion)
      ? [`import { attachFailure } from '${SRC}/prompt/verify.js';`]
      : []),
  `import { resolveDevices } from '${SRC}/devices.js';`,
  ...(roles.length
    ? [`import { login } from '${SRC}/login.js';`, `import { credentialsFor } from '${SRC}/roles.js';`]
    : []),
  ...(roles.length || (mutating && !run.site)
    ? [
        `import { ${[roles.length ? 'authAllowed' : '', mutating && !run.site ? 'mutationAllowed' : ''].filter(Boolean).join(', ')} } from '${SRC}/config.js';`
      ]
    : []),
  ...(needsAccount
    ? [
        `import { ${[run.loggedInAtStart || actions.some(s => s.tool === 'site_login') ? 'siteLogin' : '', 'resolveCredentials'].filter(Boolean).join(', ')} } from '${SRC}/site/login.js';`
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
        ...(run.account
          ? [
              `  const account = resolveCredentials(BASE, { account: ${q(run.account)} });`,
              `  test.skip(!account, ${q(`Needs the "${run.account}" account for this site in .env (SITE_URL, SITE_USERNAME_${accountKey(run.account)}, SITE_PASSWORD_${accountKey(run.account)}).`)});`
            ]
          : [
              `  const account = resolveCredentials(BASE, {});`,
              `  test.skip(!account, 'Needs the test account for this site in .env (SITE_URL, SITE_USERNAME, SITE_PASSWORD).');`
            ])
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

const sourceFor = (
  list: Step[]
) => `// Saved by npm run prompt:save from prompt run ${runId} on ${new Date().toISOString().slice(0, 10)}.
// Fingerprint ${fingerprint}: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
${run.prompt
  .split('\n')
  .map(l => `//   ${l}`)
  .join('\n')}
//
// Checked by this test: ${checksReplayed} check(s) from the run${finalUrl ? ', plus the page it ended on' : ''} (the assertions below).
${
  bugChecks.length
    ? `// KNOWN BUG(S): this test fails until they are fixed (npm run bugs -- ${siteHost} re-checks them):\n${bugChecks.map(s => `//   - ${(s.input as VerifyInput).check}: measured ${measuredOf(s)}`.slice(0, 220)).join('\n')}\n`
    : ''
}${
  notReplayed.length
    ? `// NOT checked by this test (the AI judged these during the run; there is no code to replay them):\n${notReplayed.map(c => `//   - ${c.name}`.replace(/\n/g, ' ').slice(0, 200)).join('\n')}\n`
    : ''
}${imports.join('\n')}

const BASE = ${run.site ? q(run.site) : `(process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in').replace(/\\/$/, '')`};
const device = resolveDevices(${q(run.device.id)})[0];
test.use({ ...device.context, browserName: device.browser });

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
}

test(${q(`${outcome === 'failed' ? 'bug: ' : ''}${slug} [${run.device.id}]`)}, async ({ page }, testInfo) => {
${guards.join('\n')}
  await page.goto(${startUrl}, { waitUntil: 'domcontentloaded' });
${run.loggedInAtStart ? `  { const r = await siteLogin(page, BASE, account!); expect(r.ok, r.message).toBe(true); }\n  await page.goto(${startUrl}, { waitUntil: 'domcontentloaded' });\n` : ''}  await settle(page);
${bodyFor(list).join('\n')}
});
`;
async function writeTest(list: Step[]) {
  // Same layout as the hand-written code, so npm run format:check stays clean.
  const source = sourceFor(list);
  await writeFile(file, await prettier.format(source, { ...(await prettier.resolveConfig(file)), filepath: file }));
  const skipped = actions.length - list.length;
  console.log(
    `Wrote ${file}: ${list.length} steps${skipped ? ` (${skipped} detour step(s) left out)` : ''}, ${assertions} assertion(s)${mutating ? ', changes data (guarded)' : ''}.`
  );
}
// The steps the saved test repeats; the readable test case lists the same ones.
let replayed = withoutDetours(actions);
await writeTest(replayed);

// ---- Replay once; keep it only if it behaves as saved ----------------------------------------
// A working test must pass. A bug check must fail, and only at its known-bug checks: failing
// anywhere else means the test itself broke, and passing means the bug didn't happen again.
type Replay = Awaited<ReturnType<typeof replayOnce>>;
const otherErrors = (r: Replay) => r.errors.filter(e => !e.includes('BUG:'));
const asSaved = (r: Replay) =>
  outcome === 'passed' ? r.status === 'passed' : r.status === 'failed' && r.errors.length > 0 && !otherErrors(r).length;
if (verify) {
  console.log(
    outcome === 'passed'
      ? 'Replaying it once to make sure it passes...'
      : 'Replaying it once to make sure the bug reproduces...'
  );
  let result = await replayOnce(file);
  if (!asSaved(result) && result.status === 'failed' && replayed.length < actions.length) {
    console.log(`Not as saved without the detour steps (${result.message}); trying again with every step...`);
    replayed = actions;
    await writeTest(replayed);
    result = await replayOnce(file);
  }
  if (!asSaved(result)) {
    if (samePrompt && replace)
      console.error(
        '(The previous test for this prompt was already overwritten; restore it from version control if you need it.)'
      );
    await rm(file, { force: true });
    fail(
      result.status === 'skipped'
        ? `the test couldn't be checked here because it was skipped (${result.message}). Fix that, or save with --no-verify to keep it unchecked.`
        : outcome === 'passed'
          ? `the saved test failed when replayed, so it was deleted: ${result.message}`
          : result.status === 'passed'
            ? 'the bug did not happen when replayed (every check passed), so there is nothing to re-check; deleted.'
            : `the test broke before reaching the bug when replayed, so it was deleted: ${otherErrors(result)[0] ?? result.message}`
    );
  }
  console.log(
    outcome === 'passed' ? 'Replay passed.' : `Replay reproduced the bug (${result.errors.length} check(s)).`
  );
}

const caseFile = file.replace(/\.spec\.ts$/, '.md');
await writeFile(caseFile, testCase());
console.log(`Test case: ${caseFile}`);

// A --replace that moved the test between passed/ and failed/ leaves the old files behind.
if (samePrompt && replace && samePrompt.file !== file)
  for (const old of [samePrompt.file, samePrompt.file.replace(/\.spec\.ts$/, '.md')]) await rm(old, { force: true });
const entry: Entry = {
  file,
  fingerprint,
  promptKey,
  runId,
  prompt: run.prompt,
  savedAt: new Date().toISOString(),
  site: siteHost,
  outcome,
  ...(run.account ? { account: run.account } : {})
};
await writeFile(
  INDEX,
  JSON.stringify([...live.filter(e => e.file !== file && e.file !== samePrompt?.file), entry], null, 2) + '\n'
);
console.log(
  `\nSaved: ${file}\n${
    outcome === 'passed'
      ? `Run it (no AI, no cost): npx playwright test ${OUT} --project=desktop-chromium`
      : `Re-check the bug (no AI, no cost): npm run bugs -- ${siteHost}`
  }${verify ? '' : '\n(Not replayed: --no-verify.)'}`
);

async function replayOnce(
  specFile: string
): Promise<{ status: 'passed' | 'failed' | 'skipped'; message: string; errors: string[] }> {
  const jsonFile = path.resolve('artifacts', 'prompt-save-verify.json');
  const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
  const code = await new Promise<number>(resolve => {
    const child = spawn(
      process.execPath,
      [cli, 'test', specFile, '--project=desktop-chromium', '--reporter=json', '--workers=1'],
      {
        stdio: ['ignore', 'ignore', 'inherit'],
        // No AI review cost while checking, and the JSON goes to a file, not the console.
        // KNOWN_FAILURES lets Playwright see failed/ folders, which normal runs skip.
        // A run that was allowed to change data on its site is replayed the same way (the saved
        // test itself still needs SITE_ALLOW_SUBMIT=true to change data later).
        env: {
          ...process.env,
          UI_AI_REVIEW: 'off',
          PLAYWRIGHT_JSON_OUTPUT_NAME: jsonFile,
          KNOWN_FAILURES: 'true',
          ...(run.site && run.mutationsAllowed ? { SITE_ALLOW_SUBMIT: 'true' } : {})
        }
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
  if (!t) return { status: 'failed', message: `no test result (Playwright exit code ${code})`, errors: [] };
  if (t.status === 'skipped')
    return {
      status: 'skipped',
      message: t.annotations?.find((a: any) => a.type === 'skip')?.description ?? 'skipped',
      errors: []
    };
  const oneLine = (m: string) => stripVTControlCharacters(m).split('\n').slice(0, 3).join(' ');
  const errors = ((t.results?.[0]?.errors ?? []) as { message?: string }[]).map(e => oneLine(e.message ?? ''));
  const err = t.results?.[0]?.error?.message as string | undefined;
  return code === 0 && t.status === 'expected'
    ? { status: 'passed', message: '', errors }
    : { status: 'failed', message: oneLine(err ?? errors[0] ?? 'failed'), errors };
}

/** The saved test as a readable test case: what to do and what should happen, from the run's own steps. */
function testCase(): string {
  const target = (i: { role: string; name: string; within?: string | null }) =>
    `${i.role} "${i.name}"${i.within ? ` in "${i.within}"` : ''}`;
  const steps: string[] = [];
  const expected: string[] = [];
  for (const s of replayed) {
    const i = s.input as any;
    switch (s.tool) {
      case 'navigate':
        steps.push(`Go to \`${i.path}\``);
        break;
      case 'click':
        steps.push(`Click ${target(i)}`);
        break;
      case 'hover':
        steps.push(`Hover over ${target(i)}`);
        break;
      case 'fill':
        steps.push(
          i.value === '{{PASSWORD}}'
            ? 'Enter the test account password'
            : `Type "${String(i.value).split('{{USERNAME}}').join('<test account username>')}" in ${i.role} "${i.name}"`
        );
        break;
      case 'select_option':
        steps.push(`Choose "${i.option}" in "${i.name}"`);
        break;
      case 'press_key':
        steps.push(`Press ${i.key}`);
        break;
      case 'login':
        steps.push(`Log in as ${i.role}`);
        break;
      case 'site_login':
        steps.push(
          run.account ? `Log in with the site's "${run.account}" account` : "Log in with the site's test account"
        );
        break;
      case 'wait_for_text':
      case 'verify':
        if (isAssertion(s)) {
          const check =
            s.tool === 'verify'
              ? checkText(i)
              : `"${i.text}" is visible${livePattern(i.text) ? ` (${anyNumberNote})` : ''}`;
          steps.push(`Check: ${check}`);
          expected.push(check);
        } else if (isBugCheck(s)) {
          steps.push(`Check: ${i.check} (known bug)`);
          expected.push(`${i.check} (known bug: fails until fixed)`);
        }
        break;
    }
  }
  if (finalUrl) expected.push(`The page ends on \`${new URL(finalUrl).pathname}\``);
  const md = (t: string) => t.replace(/\s+/g, ' ').trim();
  return [
    `# ${outcome === 'failed' ? 'Bug: ' : ''}${title}`,
    '',
    `- **Status:** ${outcome === 'passed' ? 'working test (should always pass)' : `known bug: fails until fixed (re-check with \`npm run bugs -- ${siteHost}\`)`}`,
    `- **Site:** ${run.site ?? 'SkillPassport'}${run.startPath ? ` (starts at \`${run.startPath}\`)` : ''}`,
    `- **Device:** ${run.device.label}`,
    `- **Starts logged in:** ${run.loggedInAtStart ? `yes, with the site ${run.account ? `"${run.account}" account` : 'test account'}` : 'no'}`,
    ...(run.account && !run.loggedInAtStart && needsAccount ? [`- **Account:** "${run.account}"`] : []),
    `- **Changes data:** ${mutating ? 'yes (skipped unless data changes are allowed)' : 'no'}`,
    `- **Automated test:** [${path.basename(file)}](${path.basename(file)})`,
    `- **Source run:** ${runId} (${path.join(RUNS_DIR, runId, 'report.html').replace(/\\/g, '/')}), saved ${new Date().toISOString().slice(0, 10)}`,
    '',
    '## Objective',
    '',
    ...run.prompt.split('\n').map(l => `> ${l}`),
    '',
    ...(bugChecks.length
      ? [
          '## Bug',
          '',
          `Found by run ${runId} on ${new Date().toISOString().slice(0, 10)}:`,
          '',
          ...bugChecks.map(
            s => `- **Expected:** ${md((s.input as VerifyInput).check)}  \n  **Measured:** ${md(measuredOf(s))}`
          ),
          ''
        ]
      : []),
    '## Steps',
    '',
    ...steps.map((t, n) => `${n + 1}. ${md(t)}`),
    '',
    '## Expected results',
    '',
    ...expected.map(t => `- ${md(t)}`),
    '',
    ...(notReplayed.length
      ? [
          '## Not checked by the automated test',
          '',
          'The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.',
          '',
          ...notReplayed.map(c => `- ${md(c.name)}${c.passed ? '' : ' (the AI judged this as failed)'}`),
          ''
        ]
      : [])
  ].join('\n');
}
