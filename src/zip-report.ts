import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Reporter } from '@playwright/test/reporter';

// After every test run, zip the HTML report (playwright-report/: index.html plus the data/ folder
// with screenshots and other attachments) into one file you can download or share:
//   artifacts/reports/test-report-<date>_<time>.zip
// Whoever receives it unzips it and opens index.html. Listed after the 'html' reporter in
// playwright.config.ts, so the report is complete when this runs. ZIP_REPORT=false turns it off.

const REPORT_DIR = 'playwright-report';
const OUT_DIR = path.join('artifacts', 'reports');

function zip(folder: string, file: string): boolean {
  const abs = path.resolve(file);
  // Windows 10+ has bsdtar, which writes .zip files; macOS tar does too. Fall back to PowerShell
  // or the zip command.
  const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  const attempts: [string, string[]][] = [
    ...(process.platform === 'win32' && existsSync(winTar)
      ? [[winTar, ['-a', '-c', '-f', abs, '-C', folder, '.']] as [string, string[]]]
      : []),
    ...(process.platform === 'darwin'
      ? [['tar', ['-a', '-c', '-f', abs, '-C', folder, '.']] as [string, string[]]]
      : []),
    ...(process.platform === 'win32'
      ? [
          [
            'powershell',
            [
              '-NoProfile',
              '-Command',
              `Compress-Archive -Path '${path.resolve(folder)}\\*' -DestinationPath '${abs}' -Force`
            ]
          ] as [string, string[]]
        ]
      : [['zip', ['-qr', abs, '.']] as [string, string[]]])
  ];
  for (const [cmd, args] of attempts) {
    const cwd = cmd === 'zip' ? folder : undefined;
    const r = spawnSync(cmd, args, { cwd, stdio: 'ignore' });
    if (r.status === 0 && existsSync(abs)) return true;
    rmSync(abs, { force: true });
  }
  return false;
}

export default class ZipReport implements Reporter {
  printsToStdio() {
    return false;
  }

  onEnd() {
    if (process.env.ZIP_REPORT === 'false') return;
    if (!existsSync(path.join(REPORT_DIR, 'index.html'))) return;
    mkdirSync(OUT_DIR, { recursive: true });
    // Local date and time, e.g. 2026-11-20_11-23.
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
    const file = path.join(OUT_DIR, `test-report-${stamp}.zip`);
    if (zip(REPORT_DIR, file))
      console.log(`\nDownloadable report: ${path.resolve(file)}\n(unzip it and open index.html)`);
    else console.log('\nCould not zip the HTML report (no zip tool found); it is in playwright-report/.');
  }
}
