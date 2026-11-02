import 'dotenv/config';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { REGISTER_DIR, rebuildRegister } from '../prompt/request-register.js';
import { npmOff } from './npm-flags.js';

// npm run issues: rebuild the running list of request problems from every saved prompt run
// (prompt, site and hunt runs) and open it. It also updates itself after every run.
const runs = await rebuildRegister();
const page = path.resolve(REGISTER_DIR, 'index.html');
console.log(`Request problems from ${runs} run(s): ${page}`);
if (!npmOff('open', process.argv.slice(2))) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', page]]
      : process.platform === 'darwin'
        ? ['open', [page]]
        : ['xdg-open', [page]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' })
    .on('error', () => {})
    .unref();
}
