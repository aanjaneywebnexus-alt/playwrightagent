import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const playwrightCli = require.resolve('@playwright/test/cli');
const host = '127.0.0.1';

async function availablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
    throw new Error('Could not determine an available report port.');
  }
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
  return address.port;
}

async function run(): Promise<void> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const port = await availablePort();
    console.log(`Starting Playwright report on http://${host}:${port}`);

    const child = spawn(
      process.execPath,
      [playwrightCli, 'show-report', '--host', host, '--port', String(port), ...process.argv.slice(2)],
      { stdio: ['inherit', 'pipe', 'pipe'] }
    );
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      output += text;
      process.stdout.write(text);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      output += text;
      process.stderr.write(text);
    });

    const result = await new Promise<{ code: number; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code: code ?? 1, signal }));
    });
    if (result.code === 0) return;
    if (result.signal) {
      process.kill(process.pid, result.signal);
      return;
    }
    if (!/EADDRINUSE|address already in use/i.test(output) || attempt === 5) {
      process.exitCode = result.code;
      return;
    }
    console.warn(`Port ${port} was taken before the report server could start; trying another port.`);
  }
}

run().catch(error => {
  console.error('Could not start the Playwright report:', error);
  process.exitCode = 1;
});
