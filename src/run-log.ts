import { mkdir, appendFile } from 'node:fs/promises';
const directory = 'artifacts/role-mapping';
export async function appendResult(record: Record<string, unknown>) {
  await mkdir(directory, { recursive: true });
  // JSONL results have no passwords, cookies, auth headers, tokens, or page content.
  await appendFile(`${directory}/navigation.jsonl`, JSON.stringify(record) + '\n', { encoding: 'utf8' });
}
