import { spawn } from 'node:child_process';
import { npmOff } from './npm-flags.js';
import type { PromptRunResult } from '../prompt/agent.js';

// After a passed run, npm run prompt and npm run site save it as a reusable test through
// npm run prompt:save, with all its rules: the new test is replayed once and kept only if
// that passes, and a test already saved for the same prompt is kept (never replaced).
// Turn it off with --no-save, or AUTO_SAVE_TESTS=false in .env.

/** True unless --no-save was given or AUTO_SAVE_TESTS=false. */
export function autoSaveOn(args: string[]): boolean {
  return !npmOff('save', args) && process.env.AUTO_SAVE_TESTS !== 'false';
}

/** Save a passed run as tests/generated/<name>.spec.ts plus a readable <name>.md. Never throws. */
export async function autoSave(run: Pick<PromptRunResult, 'runId' | 'status'>, name?: string): Promise<void> {
  if (run.status !== 'passed') return;
  console.log(`\nSaving ${run.runId} as a reusable test...`);
  // The parent's npm settings must not reach prompt:save as its own --name/--replace/--no-verify.
  const env = { ...process.env };
  for (const k of ['npm_config_name', 'npm_config_replace', 'npm_config_verify']) delete env[k];
  await new Promise<void>(resolve => {
    spawn(
      process.execPath,
      ['--import', 'tsx', 'src/cli/prompt-save.ts', run.runId, ...(name ? ['--name', name] : [])],
      {
        stdio: 'inherit',
        env
      }
    )
      .on('error', e => {
        console.error(`Not saved: couldn't start prompt:save (${e.message}).`);
        resolve();
      })
      .on('exit', () => resolve());
  });
}
