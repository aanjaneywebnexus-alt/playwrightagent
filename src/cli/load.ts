import { npmOff } from './npm-flags.js';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { autoFile } from '../jira/file-run.js';
import {
  formatLoadResult,
  loadTargets,
  PROFILES,
  runLoadTest,
  SCENARIOS,
  type Profile,
  type Scenario
} from '../load/run.js';
import { confirmProduction } from '../config.js';

// Usage:
//   npm run load -- <scenario> [profile] [--vus N] [--duration 5m] [--no-open]
//   npm run load -- api load --vus 20 --duration 5m
//   npm run load -- mixed stress
//   npm run load -- list

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
// npm in PowerShell turns --vus 20 etc. into npm_config_* variables instead of passing them.
const vus = flag('--vus') ?? process.env.npm_config_vus;
const duration = flag('--duration') ?? process.env.npm_config_duration;
const noOpen = npmOff('open', args);
const [scenario, profile = 'smoke'] = args.filter(a => !a.startsWith('--'));

if (!scenario || scenario === 'list' || !(scenario in SCENARIOS)) {
  console.log('Scenarios:');
  for (const [k, v] of Object.entries(SCENARIOS)) console.log(`  ${k.padEnd(9)} ${v}`);
  console.log(`Profiles: ${PROFILES.join(', ')} (default smoke)`);
  console.log('Example: npm run load -- api load --vus 20 --duration 5m');
  process.exit(scenario && scenario !== 'list' ? 1 : 0);
}

// On the live site, ask for the hostname to be typed (or PRODUCTION_CONFIRM) before any load.
for (const target of loadTargets()) {
  if (!(await confirmProduction(target, 'Load tests'))) process.exit(1);
}

try {
  const r = await runLoadTest({
    scenario: scenario as Scenario,
    profile: profile as Profile,
    vus: vus ? Number(vus) : undefined,
    duration
  });
  console.log('\n' + formatLoadResult(r));
  await autoFile(r);
  const dashboard = path.resolve(r.outputDir, 'dashboard.html');
  console.log(`\nReport: ${path.resolve(r.outputDir, 'report.md')}`);
  if (existsSync(dashboard)) {
    console.log(`Charts: ${dashboard}`);
    if (!noOpen) {
      const [cmd, a] =
        process.platform === 'win32'
          ? ['cmd', ['/c', 'start', '""', dashboard]]
          : process.platform === 'darwin'
            ? ['open', [dashboard]]
            : ['xdg-open', [dashboard]];
      spawn(cmd, a, { detached: true, stdio: 'ignore' })
        .on('error', () => {})
        .unref();
    }
  }
  process.exitCode = r.status === 'passed' ? 0 : 1;
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
