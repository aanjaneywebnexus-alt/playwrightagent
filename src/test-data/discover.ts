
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

  // 2. Look for a Full Name field.
  const fullName = page.getByRole('textbox', {
    name: /^full name$/i
  });

  if (await fullName.count() === 1) {
    const value = (await fullName.inputValue()).trim();

    if (value) {
      process.env.TEST_CANDIDATE_MATCH = value;
      console.log('Candidate display name discovered');
      return value;
    }
  }

  // 3. Look for separate First Name and Last Name fields.
  const firstName = page.getByRole('textbox', {
    name: /^first name$/i
  });

  const lastName = page.getByRole('textbox', {
    name: /^last name$/i
  });

  if (
    (await firstName.count()) === 1 &&
    (await lastName.count()) === 1
  ) {
    const first = (await firstName.inputValue()).trim();
    const last = (await lastName.inputValue()).trim();

    if (first && last) {
      const displayName = `${first} ${last}`;

      process.env.TEST_CANDIDATE_MATCH = displayName;
      console.log('Candidate display name discovered');
      return displayName;
    }
  }

  throw new Error(
    'DISCOVERY_REQUIRED: Candidate display name could not ' +
    'be identified automatically. Set TEST_CANDIDATE_MATCH ' +
    'in .env to the exact name displayed in the ' +
    'Verifier verification queue.'
  );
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
