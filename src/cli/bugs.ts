import 'dotenv/config';
import { existsSync, readdirSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { stripVTControlCharacters } from 'node:util';
import path from 'node:path';

// Re-checks saved bug checks (tests/generated/<site>/failed/, saved from failed AI runs) without
// the AI, and says which bugs are still there and which are fixed.
//   npm run bugs                                   every site
//   npm run bugs -- dev.nosotrosonline.com         one site (any part of the folder name)
//   npm run bugs -- dev.nosotrosonline.com --promote   move fixed ones into passed/
//   --headed                                       watch it in a browser
// A bug check fails while its bug is there and passes once it's fixed. If it fails somewhere other
// than its known-bug checks, the test itself needs attention (e.g. the page changed).

const ROOT = 'tests/generated';
const INDEX = path.join(ROOT, 'index.json');
const args = process.argv.slice(2);
const promote = args.includes('--promote') || process.env.npm_config_promote === 'true';
const headed = args.includes('--headed') || process.env.npm_config_headed === 'true';
const filters = args.filter(a => !a.startsWith('--'));

const sites = existsSync(ROOT) ? readdirSync(ROOT).filter(d => existsSync(path.join(ROOT, d, 'failed'))) : [];
const files = sites
  .filter(site => !filters.length || filters.some(f => site.includes(f)))
  .flatMap(site =>
    readdirSync(path.join(ROOT, site, 'failed'))
      .filter(f => f.endsWith('.spec.ts'))
      .map(f => path.join(ROOT, site, 'failed', f).replace(/\\/g, '/'))
  );
if (!files.length) {
  console.log(
    `No saved bug checks${filters.length ? ` for ${filters.join(', ')}` : ''} (they live in ${ROOT}/<site>/failed/).`
  );
  process.exit(0);
}

console.log(`Re-checking ${files.length} saved bug check(s) (no AI, no cost)...\n`);
const jsonFile = path.resolve('artifacts', 'bugs-check.json');
const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
await new Promise<void>(resolve => {
  spawn(
    process.execPath,
    [cli, 'test', ...files, '--project=desktop-chromium', '--reporter=json', ...(headed ? ['--headed'] : [])],
    {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, KNOWN_FAILURES: 'true', UI_AI_REVIEW: 'off', PLAYWRIGHT_JSON_OUTPUT_NAME: jsonFile }
    }
  ).on('exit', () => resolve());
});
const report = existsSync(jsonFile) ? JSON.parse(await readFile(jsonFile, 'utf8')) : null;
await rm(jsonFile, { force: true });

// Playwright reports spec files relative to testDir (tests/); key results by the full path.
const results = new Map<string, any>();
(function walk(s: any) {
  for (const spec of s.specs ?? [])
    for (const t of spec.tests ?? []) results.set(`tests/${spec.file}`.replace(/\\/g, '/'), t);
  for (const child of s.suites ?? []) walk(child);
})({ suites: report?.suites ?? [] });

type Verdict = 'still broken' | 'FIXED' | 'test needs attention' | 'skipped' | 'no result';
const rows: { file: string; site: string; verdict: Verdict; detail: string; shots: string[] }[] = [];
for (const file of files) {
  const t = results.get(file);
  const site = file.split('/')[2];
  const errors = ((t?.results?.[0]?.errors ?? []) as { message?: string }[]).map(e =>
    stripVTControlCharacters(e.message ?? '')
      .split('\n')
      .slice(0, 2)
      .join(' ')
  );
  const verdict: Verdict = !t
    ? 'no result'
    : t.status === 'skipped'
      ? 'skipped'
      : t.status === 'expected'
        ? 'FIXED'
        : errors.length && errors.every(e => e.includes('BUG:'))
          ? 'still broken'
          : 'test needs attention';
  const detail =
    verdict === 'skipped'
      ? (t.annotations?.find((a: any) => a.type === 'skip')?.description ?? '')
      : verdict === 'still broken'
        ? errors[0].replace(/^.*?BUG: /, '')
        : verdict === 'test needs attention'
          ? (errors.find(e => !e.includes('BUG:')) ?? '')
          : '';
  // The highlighted failure screenshots the test attached; Playwright clears test-results/ on the
  // next run, so keep copies in artifacts/bugs/<site>/.
  const shots: string[] = [];
  // Attached in memory, they arrive base64-encoded in the JSON report; otherwise as a file.
  const attached = ((t?.results?.[0]?.attachments ?? []) as { name: string; path?: string; body?: string }[]).filter(
    a => a.name.startsWith('FAILED') && (a.body || (a.path && existsSync(a.path)))
  );
  for (const [n, a] of attached.entries()) {
    const to = path.join('artifacts', 'bugs', site, `${path.basename(file, '.spec.ts')}-${n + 1}.png`);
    await mkdir(path.dirname(to), { recursive: true });
    if (a.body) await writeFile(to, Buffer.from(a.body, 'base64'));
    else await copyFile(a.path!, to);
    shots.push(to);
  }
  rows.push({ file, site, verdict, detail: detail.slice(0, 160), shots });
}

for (const site of [...new Set(rows.map(r => r.site))]) {
  console.log(`== ${site}`);
  for (const r of rows.filter(x => x.site === site))
    console.log(
      `  ${r.verdict.toUpperCase().padEnd(20)} ${path.basename(r.file, '.spec.ts')}${r.detail ? `\n${' '.repeat(23)}${r.detail}` : ''}${r.shots.map(s => `\n${' '.repeat(23)}screenshot: ${s}`).join('')}`
    );
  console.log('');
}

const fixed = rows.filter(r => r.verdict === 'FIXED');
if (fixed.length && !promote)
  console.log(
    `${fixed.length} fixed. Move them into passed/ with: npm run bugs -- ${filters.join(' ')} --promote`.replace(
      '  ',
      ' '
    )
  );
if (promote && fixed.length) {
  const index: any[] = existsSync(INDEX) ? JSON.parse(await readFile(INDEX, 'utf8')) : [];
  const today = new Date().toISOString().slice(0, 10);
  for (const r of fixed) {
    const to = r.file.replace('/failed/', '/passed/');
    const spec = (await readFile(r.file, 'utf8'))
      .replace(
        '// KNOWN BUG(S): this test fails until they are fixed',
        `// FIXED BUG(S) (fixed ${today}; kept as a working test)`
      )
      .replace(/test\((['"])bug: /, 'test($1');
    await writeFile(to, spec);
    await rm(r.file, { force: true });
    const md = r.file.replace(/\.spec\.ts$/, '.md');
    if (existsSync(md)) {
      const text = (await readFile(md, 'utf8'))
        .replace(/^# Bug: /m, '# ')
        .replace(/^- \*\*Status:\*\*.*$/m, `- **Status:** working test (should always pass); bug fixed ${today}`);
      await writeFile(md.replace('/failed/', '/passed/'), text);
      await rm(md, { force: true });
    }
    for (const e of index) if (e.file === r.file) Object.assign(e, { file: to, outcome: 'passed' });
    console.log(`Moved to passed/: ${to}`);
  }
  await writeFile(INDEX, JSON.stringify(index, null, 2) + '\n');
}
process.exitCode = rows.some(r => r.verdict === 'test needs attention' || r.verdict === 'no result') ? 1 : 0;
