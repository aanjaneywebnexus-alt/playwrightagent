import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { jiraConfig, whoAmI } from '../jira/client.js';
import { fileRun, resolveRunDir } from '../jira/file-run.js';
import { writeHtmlReport } from '../prompt/report.js';

// Usage:
//   npm run jira check                    verify the Jira connection and project (read-only)
//   npm run jira latest                   file the most recent prompt/load run
//   npm run jira PROMPT-2026...-abcde     file a specific run (prompt or load)
//   npm run jira latest --force           file again even if the run already has a ticket

const args = process.argv.slice(2);
// npm in PowerShell turns --force into npm_config_force instead of passing it.
const force = args.includes('--force') || process.env.npm_config_force === 'true';
const ref = args.find(a => !a.startsWith('--')) || 'latest';

try {
  if (ref === 'check') {
    const cfg = jiraConfig();
    if (!cfg)
      throw new Error(
        'Jira is not configured: set JIRA_BASE_URL, JIRA_PROJECT_KEY and JIRA_API_TOKEN (plus JIRA_EMAIL for Jira Cloud) in .env.'
      );
    const info = await whoAmI(cfg);
    console.log(
      `Connected to ${cfg.baseUrl} (${cfg.cloud ? 'Jira Cloud' : 'Jira Server/Data Center'}) as ${info.user}`
    );
    console.log(`Project: ${info.project}`);
    if (info.issueTypes.length) {
      console.log(`Issue types: ${info.issueTypes.join(', ')}`);
      if (!info.issueTypes.includes(cfg.issueType))
        console.log(`WARNING: JIRA_ISSUE_TYPE="${cfg.issueType}" is not one of these; set it to one that is.`);
    }
  } else {
    const dir = resolveRunDir(ref);
    const link = await fileRun(dir, { force });
    console.log(`${link.action === 'created' ? 'Created' : 'Commented on'} ${link.key}: ${link.url}`);
    if (path.basename(dir).startsWith('PROMPT-')) {
      await writeHtmlReport(JSON.parse(await readFile(path.join(dir, 'report.json'), 'utf8')));
    }
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
