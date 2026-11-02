
import { expect, type Page } from '@playwright/test';

// =====================================================
// SKILLPASSPORT QA AGENT V3.1
// TEST DATA DISCOVERY
// =====================================================

// -----------------------------------------------------
// DISCOVER CANDIDATE DISPLAY NAME
// -----------------------------------------------------

export async function discoverCandidateLabel(
  page: Page
): Promise<string> {
  // 1. Prefer the Candidate name configured in .env.
  const configuredName =
    process.env.TEST_CANDIDATE_MATCH?.trim();

  if (configuredName) {
    console.log('Using configured Candidate display name');
    return configuredName;
  }

  // 2. Read it from the account button every logged-in page shows,
  //    named "<initials> <display name> Candidate", e.g. "JJ jack jackson Candidate".
  //    (The profile page shows the name as plain text; its fields only exist in edit mode.)
  const accountButtons = page.getByRole('button', {
    name: /^\S{1,3} .+ Candidate$/
  });
  await accountButtons.first().waitFor({ timeout: 10000 }).catch(() => {});

  for (const text of await accountButtons.allInnerTexts().catch(() => [])) {
    const name = nameFromAccountButton(text);
    if (name) {
      process.env.TEST_CANDIDATE_MATCH = name;
      console.log('Candidate display name discovered');
      return name;
    }
  }

  throw new Error(
    'DISCOVERY_REQUIRED: Candidate display name could not ' +
    'be identified automatically. Set TEST_CANDIDATE_MATCH ' +
    'in .env to the exact name displayed in the ' +
    'Verifier verification queue.'
  );
}

/**
 * "JJ jack jackson Candidate" -> "jack jackson". Only when the initials match the
 * name's words, so another button that happens to end in "Candidate" is ignored.
 */
export function nameFromAccountButton(text: string): string | undefined {
  const match = /^(\S{1,3}) (.+) Candidate$/.exec(
    text.replace(/\s+/g, ' ').trim()
  );
  if (!match) return undefined;

  const [, initials, name] = match;
  const firstLetters = name
    .split(' ')
    .map(word => word[0])
    .join('');

  return firstLetters.toUpperCase().startsWith(initials.toUpperCase())
    ? name
    : undefined;
}

// -----------------------------------------------------
// DISCOVER QA TEST JOB
// -----------------------------------------------------

export async function discoverTestJob(
  page: Page
): Promise<string> {
  // Use a specific job if configured.
  const configuredJob =
    process.env.TEST_JOB_TITLE?.trim();

  if (configuredJob) {
    return configuredJob;
  }

  // Restrict discovery to designated QA test jobs.
  const prefix =
    process.env.TEST_JOB_PREFIX?.trim() || 'QA-TEST-';

  const matchingJobs = page
    .getByRole('heading')
    .filter({ hasText: prefix });

  const count = await matchingJobs.count();

  if (count !== 1) {
    throw new Error(
      'DISCOVERY_REQUIRED: Expected exactly one QA test job ' +
      `with prefix "${prefix}", found ${count}. ` +
      'Set TEST_JOB_TITLE to the exact authorized QA job title.'
    );
  }

  const jobTitle =
    (await matchingJobs.innerText()).trim();

  process.env.TEST_JOB_TITLE = jobTitle;

  return jobTitle;
}
