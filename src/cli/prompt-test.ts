import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { runPromptTest, type PromptRunResult } from '../prompt/agent.js';
import { autoFile } from '../jira/file-run.js';
import { writeHtmlReport, sourceMark } from '../prompt/report.js';
import { resolveDevices } from '../devices.js';
import { roles, type Role } from '../roles.js';
import { looksLike, npmOff, recoverFlag } from './npm-flags.js';
import { formatCost } from '../prompt/models.js';
import { autoSave, autoSaveOn } from './auto-save.js';

// Usage:
//   npm run prompt -- "Open the login page and check the form has email, password and Log In"
//   npm run prompt prompts/candidate-find-jobs.txt     (a .txt/.md path is read as the prompt)
//   npm run prompt -- --file prompts/candidate-find-jobs.txt
//   npm run prompt -- --headed "..."          (watch the browser)
//   npm run prompt                           (interactive: type prompts one by one)
//   --no-open                                (don't open the HTML report afterwards)
//   --device phone|tablet|laptop|desktop|iphone|ipad|all|"Galaxy S24"   (comma-separate several)
//   npm run prompt:all-devices prompts/x.txt (same prompt on phone, tablet, laptop and desktop)
//   --model claude-haiku-5-5                 (model for this run instead of CLAUDE_MODEL; Haiku is far cheaper for simple checks)
//   --role candidate                         (start already logged in as this role)
//   --no-save                                (don't save a passed run as a test; see src/cli/auto-save.ts)

const args = process.argv.slice(2);
// npm in PowerShell turns --headed / --no-open / --device / --model / --role into npm_config_* variables instead of passing them.
const headed = args.includes('--headed') || process.env.npm_config_headed === 'true';
const autoOpen = !npmOff('open', args);
const save = autoSaveOn(args);
let deviceSpec = process.env.npm_config_device;
let model = process.env.npm_config_model;
let role = process.env.npm_config_role;
const files: string[] = [];
const rest: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--headed' || args[i] === '--no-open' || args[i] === '--no-save') continue;
  if (args[i] === '--file') {
    files.push(args[++i]);
    continue;
  }
  if (args[i] === '--device' || args[i] === '--devices') {
    deviceSpec = args[++i];
    continue;
  }
  if (args[i] === '--model') {
    model = args[++i];
    continue;
  }
  if (args[i] === '--role') {
    role = args[++i];
    continue;
  }
  rest.push(args[i]);
}
// PowerShell: npm may have left these as "true" with the value among the loose words.
role = recoverFlag(role, 'role', rest, looksLike.role);
model = recoverFlag(model, 'model', rest, looksLike.model);
deviceSpec = recoverFlag(deviceSpec, 'device', rest, looksLike.device);
if (role && !(role in roles)) {
  console.error(`Unknown role "${role}". Use one of: ${Object.keys(roles).join(', ')}`);
  process.exit(1);
}

const devices = resolveDevices(deviceSpec || process.env.PROMPT_DEVICES || 'desktop');
// With several devices, open only the run index at the end instead of one tab per device.
const openEach = autoOpen && devices.length === 1;

async function finishRun(r: PromptRunResult) {
  const link = await autoFile(r);
  if (link) {
    r.jira = link;
    await writeHtmlReport(r);
  }
  console.log(`\n=== ${r.status.toUpperCase()} [${r.device.id}] === ${r.summary}`);
  for (const c of r.checks)
    console.log(`  ${c.passed ? 'PASS' : 'FAIL'} ${sourceMark(c.source).icon} ${c.name} - ${c.evidence}`);
  if (r.checks.length) console.log('  (✅ measured by code · 👁 AI judged a screenshot · 💬 AI judged the page)');
  console.log(`Report: ${path.resolve(r.outputDir, 'report.html')}`);
  console.log(
    `All runs: ${path.resolve('artifacts/prompt-runs/index.html')}  (tokens in/out ${r.usage.input}/${r.usage.output}, est. cost ${formatCost(r.cost)} on ${r.model}${r.snapshots?.unchanged ? `; ${r.snapshots.unchanged} of ${r.snapshots.taken} snapshots unchanged, not re-sent` : ''})\n`
  );
  if (openEach) openInBrowser(path.resolve(r.outputDir, 'report.html'));
}

function openInBrowser(file: string) {
  const [cmd, cmdArgs] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', file]]
      : process.platform === 'darwin'
        ? ['open', [file]]
        : ['xdg-open', [file]];
  spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' })
    .on('error', () => {})
    .unref();
}

// In Windows PowerShell, npm.ps1 swallows the `--`, so npm takes `--file` as its own
// config and only the path reaches us (or it lands in npm_config_file). Treat an
// argument that is an existing file as a prompt file, so every form works.
if (process.env.npm_config_file && existsSync(process.env.npm_config_file)) files.push(process.env.npm_config_file);
const text: string[] = [];
for (const a of rest) {
  if (/\.(txt|md)$/i.test(a) && existsSync(a)) files.push(a);
  else text.push(a);
}

const prompts: string[] = [];
for (const f of [...new Set(files)]) prompts.push((await readFile(f, 'utf8')).trim());
if (text.length) prompts.push(text.join(' '));

let failed = 0;
const table: string[] = [];

async function runOnDevices(p: string) {
  for (const d of devices) {
    console.log(`\n>>> [${d.label}] ${p}\n`);
    const r = await runPromptTest(p, { headed, device: d.id, model, role: role as Role | undefined });
    await finishRun(r);
    if (save) await autoSave(r);
    if (r.status !== 'passed') failed++;
    table.push(
      `${r.status.toUpperCase().padEnd(10)} ${d.id.padEnd(8)} ${String(r.checks.filter(c => c.passed).length + '/' + r.checks.length + ' checks').padEnd(12)} ${p.replace(/\s+/g, ' ').slice(0, 60)}`
    );
  }
}

if (prompts.length) {
  for (const p of prompts) await runOnDevices(p);
} else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log(
    `Devices: ${devices.map(d => d.id).join(', ')}. Type a test prompt and press Enter (empty line or "exit" to quit).`
  );
  while (true) {
    const p = (await rl.question('\ntest> ')).trim();
    if (!p || p === 'exit') break;
    await runOnDevices(p);
  }
  rl.close();
}

if (table.length > 1) {
  const index = path.resolve('artifacts/prompt-runs/index.html');
  console.log(`\n=== Summary ===\n${table.join('\n')}\nAll runs: ${index}`);
  if (autoOpen && !openEach) openInBrowser(index);
}
process.exitCode = failed ? 1 : 0;
