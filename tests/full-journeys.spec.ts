
import {
  test,
  type Browser,
  type TestInfo
} from '@playwright/test';
import { generateFixtures } from '../src/test-data/generate.js';
import {
  discoverCandidateLabel,
  discoverTestJob
} from '../src/test-data/discover.js';
import {
  approved,
  Journey
} from '../src/e2e/recorded-engine.js';
import {
  documentJourney,
  mediaJourney,
  recruitmentJourney,
  assessmentJourney
} from '../src/e2e/journeys.js';
import { watching } from '../src/watch.js';
import { productionGuard } from '../src/config.js';

type JourneyRunner =
  typeof documentJourney;

async function runJourney(
  browser: Browser,
  testInfo: TestInfo,
  run: JourneyRunner,
  discoverCandidate: boolean,
  discoverJob = false
): Promise<void> {
  // Watch mode deliberately slows every action, so give it far more time.
  test.setTimeout(watching ? 1_200_000 : 180_000);
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Mutating E2E journeys run only in the desktop project.'
  );
  test.skip(
    process.env.HOSTED_TEST_ENV_APPROVED !== 'true' ||
      process.env.ENABLE_MUTATIONS !== 'true' ||
      process.env.RUN_E2E !== 'true',
    'Set HOSTED_TEST_ENV_APPROVED, ENABLE_MUTATIONS, and RUN_E2E to true for an authorized test environment.'
  );
  const guard = productionGuard(process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in', 'Data-changing journeys');
  test.skip(!!guard, guard ?? '');

  approved();
  generateFixtures();
  const journey = new Journey(browser, testInfo);
  let journeyError: unknown;

  try {
    if (discoverCandidate) {
      const candidate = await journey.as('candidate');
      await discoverCandidateLabel(candidate);
    }

    if (discoverJob) {
      const candidate = await journey.as('candidate');
      await discoverTestJob(candidate);
    }

    await run(journey);
  } catch (error) {
    journeyError = error;
    throw error;
  } finally {
    try {
      await journey.close();
    } catch (closeError) {
      if (!journeyError) {
        throw closeError;
      }
      console.error(
        'Journey cleanup failed after the workflow error:',
        closeError
      );
    }
  }
}

test.describe(
  'SkillPassport recorded end-to-end workflows',
  () => {
    test.describe.configure({ mode: 'serial' });

    test(
      'Document verification: Candidate → Verifier → Admin → Verifier → Admin → Candidate',
      async ({ browser }, testInfo) => {
        await runJourney(
          browser,
          testInfo,
          documentJourney,
          // Queues are matched by this run's document, not the candidate's name.
          false
        );
      }
    );

    test(
      'Media review: Candidate → Admin → Reviewer → Admin → Candidate',
      async ({ browser }, testInfo) => {
        await runJourney(
          browser,
          testInfo,
          mediaJourney,
          false
        );
      }
    );

    test(
      'Recruitment: Candidate applies → Job Admin assigns assessment → Candidate completes assessment',
      async ({ browser }, testInfo) => {
        await runJourney(
          browser,
          testInfo,
          recruitmentJourney,
          true,
          true
        );
      }
    );

    test(
      'Assessment review: Candidate assessment workflow',
      async ({ browser }, testInfo) => {
        test.skip(
          true,
          'Candidate assessment submission controls are not mapped.'
        );
        await runJourney(
          browser,
          testInfo,
          assessmentJourney,
          false
        );
      }
    );
  }
);
