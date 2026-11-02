import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { RUNS_DIR, writeHtmlReport, writeIndex } from '../prompt/report.js';
import type { PromptRunResult } from '../prompt/agent.js';

// Rebuilds report.html for every prompt run (including older runs that only
// have report.json) and opens the index of all runs.
for (const dir of existsSync(RUNS_DIR) ? await readdir(RUNS_DIR) : []) {
  const file = path.join(RUNS_DIR, dir, 'report.json');
  if (existsSync(file)) await writeHtmlReport(JSON.parse(await readFile(file, 'utf8')) as PromptRunResult);
}
await writeIndex();
const index = path.resolve(RUNS_DIR, 'index.html');
console.log(`Prompt run index: ${index}`);
if (!process.argv.includes('--no-open')) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', index]]
      : process.platform === 'darwin'
        ? ['open', [index]]
        : ['xdg-open', [index]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' })
    .on('error', () => {})
    .unref();
}
