import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

// Runs scripted (non-AI) Playwright tests in watch mode: a visible browser at human pace
// (see src/watch.ts). Arguments are passed to `playwright test`.
//   npm run watch:media
//   npm run watch -- tests/role-navigation.spec.ts
// Sets WATCH=true for the run, so it works the same in PowerShell, cmd and bash.
// --slowmo=N sets the pause after each browser action (default 150 ms, WATCH_SLOWMO_MS).
const slow = process.argv.find(a => a.startsWith('--slowmo='));
const args = process.argv.slice(2).filter(a => a !== slow);
if (!args.some(a => a.startsWith('--project'))) args.push('--project=desktop-chromium');
const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
const child = spawn(process.execPath, [cli, 'test', ...args, '--workers=1'], {
  stdio: 'inherit',
  env: { ...process.env, WATCH: 'true', ...(slow ? { WATCH_SLOWMO_MS: slow.split('=')[1] } : {}) }
});
child.on('exit', code => {
  process.exitCode = code ?? 1;
});
