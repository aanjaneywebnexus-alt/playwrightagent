import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FullConfig, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

type FailureCategory = 'configuration' | 'authentication' | 'application' | 'other';

function category(test: TestCase, result: TestResult): FailureCategory {
  const message = [test.titlePath().join(' '), result.error?.message ?? '', result.error?.stack ?? ''].join('\n');
  if (
    /\b(missing (credentials|account)|no credentials|credentials.*missing|ENABLE_[A-Z_]+|HOSTED_TEST_ENV_APPROVED|RUN_E2E)\b/i.test(
      message
    )
  ) return 'configuration';
  if (/\b(login|invalid email|password|authentication|role configuration)\b/i.test(message)) return 'authentication';
  return result.status === 'failed' ? 'application' : 'other';
}

export default class TestSummary implements Reporter {
  private file = path.resolve('artifacts', 'test-summary.json');

  printsToStdio() {
    return false;
  }

  onBegin(_config: FullConfig) {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, '[]');
  }

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status !== 'failed') return;
    let entries: Array<{ title: string; project: string; category: FailureCategory; error: string }> = [];
    try {
      entries = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {}
    entries.push({
      title: test.title,
      project: test.location.file,
      category: category(test, result),
      error: result.error?.message?.split('\n')[0] ?? 'Unknown failure'
    });
    writeFileSync(this.file, JSON.stringify(entries, null, 2));
  }
}
