import 'dotenv/config';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { writeIndex } from '../prompt/report.js';
import { writeSuitesIndex } from '../site/report.js';

// ======================================================
// CLEAN UP GENERATED FILES (npm run clean)
// Every run leaves reports, screenshots and synthetic test files behind, and the folder
// syncs to OneDrive. This keeps the newest few of each and removes the rest.
//
//   npm run clean                 list what would be removed (nothing is deleted)
//   npm run clean -- --yes        remove it
//   npm run clean -- --keep 5     keep the newest 5 runs per folder (default CLEAN_KEEP, 10)
//
// Always kept: prompt runs filed in Jira, prompt runs saved as tests (tests/generated),
// prompt runs that belong to a kept site suite, the newest synthetic test-data set, and any
// test file named in TEST_*_FILE.
// ======================================================

const args = process.argv.slice(2);
// npm in PowerShell turns --yes / --keep into npm_config_* variables instead of passing them.
const apply = args.includes('--yes') || process.env.npm_config_yes === 'true';
const keepArg = args.indexOf('--keep');
const keep = Number(keepArg >= 0 ? args[keepArg + 1] : process.env.npm_config_keep || process.env.CLEAN_KEEP || 10);
if (!Number.isInteger(keep) || keep < 0)
  throw new Error(`--keep must be a whole number, got "${args[keepArg + 1] ?? process.env.npm_config_keep}".`);

const remove: string[] = [];
const list = async (dir: string) => (existsSync(dir) ? (await readdir(dir)).sort().reverse() : []);
const readJson = async (file: string) => (existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : undefined);

/** Run folders/files are named with a timestamp after the prefix, so name order is age order. */
function oldRuns(names: string[], prefix: RegExp, protect = new Set<string>()) {
  const runs = names.filter(n => prefix.test(n));
  return runs.slice(keep).filter(n => !protect.has(n));
}

// Site suites first: their prompt runs are protected while the suite is kept.
const suites = await list('artifacts/site-runs');
const oldSuites = new Set(oldRuns(suites, /^SITE-/));
const protectedRuns = new Set<string>();
for (const s of suites.filter(s => /^SITE-/.test(s) && !oldSuites.has(s))) {
  const suite = await readJson(path.join('artifacts/site-runs', s, 'suite.json'));
  for (const r of suite?.results ?? []) if (r.runId) protectedRuns.add(r.runId);
}
for (const s of oldSuites) remove.push(path.join('artifacts/site-runs', s));

// Prompt runs: keep Jira-filed ones and ones a saved test came from.
const savedTests = existsSync('tests/generated')
  ? (
      await Promise.all(
        (await readdir('tests/generated')).map(f => readFile(path.join('tests/generated', f), 'utf8').catch(() => ''))
      )
    ).join('\n')
  : '';
const runs = await list('artifacts/prompt-runs');
for (const r of runs.filter(r => r.startsWith('PROMPT-'))) {
  const report = await readJson(path.join('artifacts/prompt-runs', r, 'report.json'));
  if (report?.jira || savedTests.includes(r)) protectedRuns.add(r);
}
for (const r of oldRuns(runs, /^PROMPT-/, protectedRuns)) remove.push(path.join('artifacts/prompt-runs', r));

for (const r of oldRuns(await list('artifacts/ui-runs'), /^UI-/)) remove.push(path.join('artifacts/ui-runs', r));
for (const r of oldRuns(await list('artifacts/load'), /^LOAD-/)) remove.push(path.join('artifacts/load', r));

// Journey runs: a folder of screenshots plus a <run-id>.json history next to it.
const e2e = await list('artifacts/e2e');
const journeyIds = [...new Set(e2e.filter(n => /^QA-/.test(n)).map(n => n.replace(/\.json$/, '')))];
for (const id of journeyIds.slice(keep))
  for (const n of [id, `${id}.json`]) if (e2e.includes(n)) remove.push(path.join('artifacts/e2e', n));
// Left over from the removed JSON workflow runner (tests/e2e.spec.ts).
for (const n of e2e.filter(n => /^E2E-\d+-/.test(n))) remove.push(path.join('artifacts/e2e', n));

// Synthetic test data: only the newest set is used (unless TEST_*_FILE names another file).
const dataDir = process.env.TEST_DATA_DIR || 'fixtures/generated';
const pinned = new Set(
  Object.entries(process.env)
    .filter(([k, v]) => /^TEST_\w+_FILE$/.test(k) && v)
    .map(([, v]) => path.resolve(v!))
);
const dataFiles = await list(dataDir);
const sets = [...new Set(dataFiles.map(f => f.match(/^(QA-\d+-[a-z0-9]+)-/)?.[1]).filter(Boolean))] as string[];
for (const set of sets.slice(1)) {
  for (const f of dataFiles.filter(f => f.startsWith(`${set}-`))) {
    if (!pinned.has(path.resolve(dataDir, f))) remove.push(path.join(dataDir, f));
  }
}

async function size(p: string): Promise<number> {
  const s = await stat(p).catch(() => undefined);
  if (!s) return 0;
  if (!s.isDirectory()) return s.size;
  return (await Promise.all((await readdir(p)).map(n => size(path.join(p, n))))).reduce((a, b) => a + b, 0);
}

const bytes = (await Promise.all(remove.map(size))).reduce((a, b) => a + b, 0);
const mb = (bytes / 1024 / 1024).toFixed(1);
const byFolder = remove.reduce<Record<string, number>>(
  (m, p) => ({ ...m, [path.dirname(p)]: (m[path.dirname(p)] ?? 0) + 1 }),
  {}
);

if (!remove.length) {
  console.log(`Nothing to clean (keeping the newest ${keep} runs per folder).`);
} else if (!apply) {
  console.log(`Would remove ${remove.length} items (${mb} MB), keeping the newest ${keep} runs per folder:`);
  for (const [dir, n] of Object.entries(byFolder)) console.log(`  ${dir}: ${n}`);
  if (protectedRuns.size)
    console.log(
      `Kept regardless: ${protectedRuns.size} prompt runs (in Jira, saved as tests, or part of a kept site suite).`
    );
  console.log('\nNothing was deleted. Run "npm run clean -- --yes" to remove them.');
} else {
  for (const p of remove) await rm(p, { recursive: true, force: true });
  await writeIndex();
  if (existsSync('artifacts/site-runs')) await writeSuitesIndex();
  console.log(`Removed ${remove.length} items (${mb} MB):`);
  for (const [dir, n] of Object.entries(byFolder)) console.log(`  ${dir}: ${n}`);
}
