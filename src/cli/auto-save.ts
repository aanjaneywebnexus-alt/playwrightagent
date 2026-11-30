import { spawn } from 'node:child_process';
import { npmOff } from './npm-flags.js';
import type { PromptRunResult } from '../prompt/agent.js';

// After a passed or failed run, npm run prompt and npm run site save it through npm run
// prompt:save, with all its rules: a passed run becomes a working test in
// tests/generated/<site>/passed/, a failed run a bug check in .../failed/; each is replayed once
// and kept only if it behaves as saved, and a test already saved for the same prompt is kept
// (never replaced). Turn it off with --no-save, or AUTO_SAVE_TESTS=false in .env.

/** True unless --no-save was given or AUTO_SAVE_TESTS=false. */
export function autoSaveOn(args: string[]): boolean {
  return !npmOff('save', args) && process.env.AUTO_SAVE_TESTS !== 'false';
}

/** Save a passed or failed run as <name>.spec.ts plus a readable <name>.md. Never throws. */
export async function autoSave(run: Pick<PromptRunResult, 'runId' | 'status'>, name?: string): Promise<void> {
  if (run.status !== 'passed' && run.status !== 'failed') return;
  console.log(`\nSaving ${run.runId} as ${run.status === 'passed' ? 'a reusable test' : 'a bug check'}...`);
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