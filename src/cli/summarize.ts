import { readFile } from 'node:fs/promises';
const p = 'artifacts/role-mapping/navigation.jsonl';
try {
  const rows = (await readFile(p, 'utf8'))
    .split(/\r?\n/)
    .filter(Boolean)
    .map(x => JSON.parse(x));
  console.log('SkillPassport authenticated navigation inventory');
  for (const r of rows) {
    console.log(`\nRole: ${r.role}; links: ${r.discovered.length}; pages visited: ${r.results.length}`);
    for (const v of r.results)
      console.log(
        `  ${v.visible && (v.status === null || v.status < 400) ? 'OK' : 'CHECK'} ${v.name}: ${v.path} (${v.status ?? 'unknown'})`
      );
  }
} catch {
  console.error('No role inventory yet. Run npm run test:roles');
  process.exitCode = 1;
}
