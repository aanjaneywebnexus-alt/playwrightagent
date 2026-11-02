import {
  expect,
  type Locator,
  type Page
} from '@playwright/test';
import path from 'node:path';
import {
  Journey,
  setting,
  fixture,
  chooseButton,
  chooseNamedRowAction,
  exactVisibleRecord,
  unique,
  clickOne
} from './recorded-engine.js';

const base = () =>
  process.env.WORKFLOW_BASE_URL ||
  process.env.BASE_URL ||
  'https://skillpassport.hireacoder.in';

const candidateKey = () => setting('TEST_CANDIDATE_MATCH');
const reviewName = () =>
  process.env.TEST_REVIEWER_BUTTON?.trim() ||
  'Select review mishra';
const mediaReviewFormName = () =>
  process.env.TEST_MEDIA_REVIEW_FORM?.trim() ||
  'nhdgkhgvckegvck';
const mediaScoreButton = () =>
  process.env.TEST_MEDIA_SCORE_BUTTON?.trim() ||
  'New Criteria score 6';
const tagged = (journey: Journey, kind: string) =>
  `${kind} ${journey.runId}`;

async function clickNamedControl(
  page: Page,
  name: string
): Promise<void> {
  const control = page.getByRole('button', {
    name,
    exact: true
  }).or(
    page.getByRole('link', {
      name,
      exact: true
    })
  );

  await expect(control).toHaveCount(1);
  await expect(control).toBeVisible();
  await control.click();
}

async function openCandidateDocuments(
  page: Page
): Promise<void> {
  await clickNamedControl(page, 'Documents');
  await clickNamedControl(page, 'Upload New Document');
}

async function selectDocumentDropdown(
  page: Page,
  fieldName: RegExp,
  optionName: string
): Promise<void> {
  const control = page.getByRole('combobox', {
    name: fieldName
  }).or(
    page.getByRole('button', {
      name: fieldName
    })
  );

  await expect(
    control,
    `Document dropdown ${String(fieldName)}`
  ).toHaveCount(1);
  await control.click();

  const option = page.getByRole('option', {
    name: optionName,
    exact: true
  });
  await expect(option).toBeVisible();
  await option.click();
}

async function selectEducationDocumentCategory(
  page: Page
): Promise<void> {
  await selectDocumentDropdown(
    page,
    /document category|category/i,
    'Education Documents'
  );
  await selectDocumentDropdown(
    page,
    /document type|sub.?category|type/i,
    '10th / Secondary'
  );
}

async function setDocumentTitleIfAvailable(
  page: Page,
  title: string
): Promise<boolean> {
  const input = page.getByRole('textbox', {
    name: /^(document name|document title|title)$/i
  });
  const count = await input.count();

  if (count === 0) {
    return false;
  }
  if (count !== 1) {
    throw new Error('Document title input is ambiguous.');
  }

  await input.fill(title);
  await expect(input).toHaveValue(title);
  return true;
}

function uploadedDocumentName(): string {
  return path.parse(fixture('TEST_DOCUMENT_FILE')).name;
}

// Queues list every request by the same test candidate, so later steps find this run's
// request by its document instead. The queues cut long names short
// ("QA-20261027095643-s26pj-..."), so match on the run tag without the "-document" suffix.
function documentQueueKey(identifier: string): string {
  return identifier.replace(/-document$/, '');
}

async function findSavedDocument(
  page: Page,
  identifier: string
): Promise<Locator> {
  const text = page.getByText(identifier, {
    exact: true
  });
  await expect(
    text,
    `Saved document "${identifier}"`
  ).toHaveCount(1, { timeout: 15000 });
  await expect(text).toBeVisible();

  const containers = [
    page.getByRole('row').filter({ has: text }),
    page.locator('article').filter({ has: text }),
    page.locator(
      '[data-testid*="card"], [data-testid*="row"]'
    ).filter({ has: text })
  ];

  for (const container of containers) {
    if (await container.count() === 1) {
      return container;
    }
  }

  throw new Error(
    `Document "${identifier}" is visible, but its record ` +
    'container is not mapped.'
  );
}

async function findMediaRecord(
  page: Page,
  title: string
): Promise<Locator> {
  const titleText = page.getByText(title, {
    exact: true
  });
  await expect(titleText).toHaveCount(1);
  await expect(titleText).toBeVisible();

  const record = page.locator('tr').filter({
    has: titleText
  });
  await expect(
    record,
    `Table row for media "${title}"`
  ).toHaveCount(1);
  return record;
}

async function requestDocumentVerification(
  page: Page,
  record: Locator,
  identifier: string
): Promise<void> {
  const directButton = record.getByRole('button', {
    name: 'Request Verification',
    exact: true
  });

  if (await directButton.count() === 1) {
    await directButton.click();
    return;
  }

  const menuTrigger = record.getByRole('button', {
    name: /actions|more|options/i
  });
  await expect(
    menuTrigger,
    `Actions menu for "${identifier}"`
  ).toHaveCount(1);
  await menuTrigger.click();

  const menuItem = page.getByRole('menuitem', {
    name: 'Request Verification',
    exact: true
  }).filter({ visible: true });
  await expect(menuItem).toHaveCount(1);
  await menuItem.click();
}

export async function documentJourney(
  journey: Journey
): Promise<void> {
  const generatedTitle =
    process.env.TEST_DOCUMENT_MATCH?.trim() ||
    `QA Education ${journey.runId}`;
  let savedDocumentIdentifier = '';
  let documentKey = '';

  await journey.step(
    'candidate',
    'Upload verification document',
    async page => {
      await openCandidateDocuments(page);
      const uploadInput = await unique(
        page.locator('input[type="file"]'),
        'document upload input'
      );
      await uploadInput.setInputFiles(
        fixture('TEST_DOCUMENT_FILE')
      );

      const firstSave = page.getByRole('button', {
        name: 'Save',
        exact: true
      });
      await expect(firstSave).toHaveCount(1);
      await expect(firstSave).toBeEnabled({
        timeout: 15000
      });
      await firstSave.click();

      await selectEducationDocumentCategory(page);
      const titleWasSet = await setDocumentTitleIfAvailable(
        page,
        generatedTitle
      );

      const saveDocument = page.getByRole('button', {
        name: 'Save Document',
        exact: true
      });
      await expect(saveDocument).toHaveCount(1);
      await expect(saveDocument).toBeEnabled();
      await saveDocument.click();

      savedDocumentIdentifier = titleWasSet
        ? generatedTitle
        : uploadedDocumentName();
      documentKey = documentQueueKey(savedDocumentIdentifier);
      const record = await findSavedDocument(
        page,
        savedDocumentIdentifier
      );
      await requestDocumentVerification(
        page,
        record,
        savedDocumentIdentifier
      );

      const submitRequest = page.getByRole('button', {
        name: 'Submit Request',
        exact: true
      });
      await expect(submitRequest).toHaveCount(1);
      await expect(submitRequest).toBeEnabled();
      await submitRequest.click();
    }
  );

  await journey.step(
    'verifier',
    'Forward candidate verification request',
    async page => {
      await clickNamedControl(page, 'Apply Verification');
      await chooseNamedRowAction(
        page,
        documentKey,
        'Apply'
      );
    }
  );

  await journey.step(
    'superAdmin',
    'Initial verification approval',
    async page => {
      await clickNamedControl(page, 'Verification Requests');
      await chooseNamedRowAction(
        page,
        documentKey,
        'Approve'
      );
    }
  );

  await journey.step(
    'verifier',
    'Assign and verify candidate documents',
    async page => {
      await clickNamedControl(page, 'All Verifications');
      await chooseNamedRowAction(
        page,
        documentKey,
        'Assign'
      );
      await chooseButton(page, 'Assign');
      await chooseNamedRowAction(
        page,
        documentKey,
        'Verify Documents'
      );
      await chooseButton(page, 'Start verification');
      await chooseButton(page, 'Comment');

      const messageInput = await unique(
        page.getByRole('textbox', {
          name: /^Message /
        }),
        'verifier message input'
      );
      await messageInput.fill(
        `QA verification ${journey.runId}`
      );
      await chooseButton(page, 'Send message');
      await chooseButton(page, 'Verify');

      const confirmation = page
        .getByRole('dialog')
        .getByRole('button', {
          name: 'Verify',
          exact: true
        });
      if (await confirmation.count() === 1) {
        await confirmation.click();
      }
    }
  );

  await journey.step(
    'superAdmin',
    'Publish verified result',
    async page => {
      await clickNamedControl(page, 'Verification Cases');
      await chooseNamedRowAction(
        page,
        documentKey,
        'Open case'
      );
      await chooseButton(page, 'Publish results');
    }
  );

  await journey.step(
    'candidate',
    'Confirm verified document status',
    async page => {
      await clickNamedControl(page, 'Documents');
      const record = await findSavedDocument(
        page,
        savedDocumentIdentifier
      );
      await expect(
        record.getByText('Verified', { exact: true })
      ).toBeVisible();
    }
  );
}

export async function mediaJourney(
  journey: Journey
): Promise<void> {
  const title = tagged(journey, 'QA Media');

  await journey.step(
    'candidate',
    'Create media and submit review request',
    async page => {
      await page.goto(`${base()}/candidate/add-assessment`);
      const addMediaLink = page.locator(
        'a[role="button"][href="/candidate/add-assessment/new"]'
      );
      await expect(addMediaLink).toBeVisible();
      await addMediaLink.click();
      await page.getByRole('textbox', {
        name: 'e.g. React developer'
      }).fill(title);

      const languageSelector = page.getByText(
        'Select language',
        { exact: true }
      );
      await expect(
        languageSelector,
        'Media language selector'
      ).toHaveCount(1);
      await languageSelector.click();
      await page.getByRole('option', {
        name: 'English',
        exact: true
      }).click();

      const mediaInput = await unique(
        page.locator('input[type="file"]'),
        'media file input'
      );
      await mediaInput.setInputFiles(
        fixture('TEST_MEDIA_FILE')
      );

      await chooseButton(page, 'Next');

      const uploadResponsePromise = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            '/api/v1/files/upload' &&
          response.request().method() === 'POST',
        { timeout: 30000 }
      );
      const createMediaResponsePromise = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            '/api/v1/candidate/media' &&
          response.request().method() === 'POST',
        { timeout: 30000 }
      );
      await chooseButton(page, 'Submit');
      const uploadResponse = await uploadResponsePromise;
      if (!uploadResponse.ok()) {
        throw new Error(
          `Media file upload failed with HTTP ${uploadResponse.status()}.`
        );
      }
      const createMediaResponse =
        await createMediaResponsePromise;
      if (!createMediaResponse.ok()) {
        throw new Error(
          `Media creation failed with HTTP ${createMediaResponse.status()}.`
        );
      }

      await page.goto(
        `${base()}/candidate/add-assessment`
      );

      const row = await findMediaRecord(page, title);
      await clickOne(
        row.getByLabel('Submit for review'),
        `media review request ${title}`
      );
      const reviewerOption = page.getByRole('radio', {
        name: reviewName(),
        exact: true
      });
      await expect(
        reviewerOption,
        `Reviewer option ${reviewName()}`
      ).toBeVisible();
      await clickOne(
        reviewerOption,
        `reviewer option ${reviewName()}`
      );
      await chooseButton(page, 'Submit Request');
    }
  );

  await journey.step(
    'superAdmin',
    'Approve media review request',
    async page => {
      await clickNamedControl(page, 'Approval Request');
      await clickNamedControl(page, 'Media');
      await chooseNamedRowAction(page, title, 'Approve');
    }
  );

  await journey.step(
    'reviewer',
    'Evaluate assigned media',
    async page => {
      await clickNamedControl(page, 'Assessment / Media');
      await chooseNamedRowAction(page, title, 'Review');
      const reviewForm = page.getByRole('dialog').getByRole(
        'radio',
        {
          name: `Select ${mediaReviewFormName()}`,
          exact: true
        }
      );
      await expect(
        reviewForm,
        `Reviewer form ${mediaReviewFormName()}`
      ).toBeVisible();
      await clickOne(
        reviewForm,
        `reviewer form ${mediaReviewFormName()}`
      );
      await chooseButton(page, 'Open Form');
      await page.getByRole('textbox', {
        name: 'Write your comment...'
      }).fill(`QA review ${journey.runId}`);
      await chooseButton(page, 'Add Comment');
      await page.getByRole('textbox', {
        name: 'Overall remarks'
      }).fill(`Automated media review ${journey.runId}`);
      await chooseButton(page, mediaScoreButton());
      await chooseButton(page, 'Submit');
    }
  );

  await journey.step(
    'superAdmin',
    'Approve and publish media result',
    async page => {
      await clickNamedControl(page, 'Review Results');
      await chooseNamedRowAction(page, title, 'Review');
      await page.getByRole('textbox', {
        name: 'Add a note...'
      }).fill(`QA publish ${journey.runId}`);
      await chooseButton(
        page,
        'Approve & publish to candidate'
      );
    }
  );

  await journey.step(
    'candidate',
    'Confirm published media review',
    async page => {
      await page.goto(`${base()}/candidate/add-assessment`);
      const row = await findMediaRecord(page, title);
      await expect(
        row.getByText('Approved', { exact: true })
      ).toBeVisible();
    }
  );
}

export async function recruitmentJourney(
  journey: Journey
): Promise<void> {
  const job = setting('TEST_JOB_TITLE');
  const candidate = candidateKey();
  const assessment =
    process.env.TEST_JOB_ASSESSMENT || 'SDET';

  await journey.step(
    'candidate',
    'Apply for test job',
    async page => {
      await clickNamedControl(page, 'Applications');
      await clickNamedControl(page, 'Find Jobs');
      await chooseNamedRowOrArticle(page, job, /apply/i);
      await page.getByRole('textbox', {
        name: 'Experience *'
      }).fill('3');
      await page.getByRole('textbox', {
        name: 'Expected CTC *'
      }).fill('12 lpa');
      await chooseButton(page, 'Next');

      const resumeInput = await unique(
        page.locator('input[type="file"]'),
        'resume file input'
      );
      await resumeInput.setInputFiles(
        fixture('TEST_RESUME_FILE')
      );
      await chooseButton(page, 'Apply');
    }
  );

  await journey.step(
    'jobAdmin',
    'Shortlist candidate and assign assessment',
    async page => {
      await clickNamedControl(page, 'Applicants');
      await chooseNamedRowAction(page, candidate, 'View');
      await chooseButton(page, 'Shortlist');
      await chooseButton(page, 'Assessments');
      await chooseButton(page, 'Add assessment');
      await chooseButton(page, 'Assessment');
      await chooseButton(page, assessment);
      throw new Error(
        'MAP_REQUIRED: Assessment deadline and time ' +
        'controls need mapping before this test can assign it.'
      );
    }
  );

  await journey.step(
    'candidate',
    'Complete assigned assessment',
    async page => {
      await chooseButton(page, 'Notifications');
      await chooseButton(
        page,
        'Assignment New Assessment'
      );
      await chooseButton(
        page,
        `Complete assessment ${assessment}`
      );
      await chooseButton(page, 'I understand — Start');
      const assessmentInput = await unique(
        page.locator('input[type="file"]'),
        'assessment attachment'
      );
      await assessmentInput.setInputFiles(
        fixture('TEST_ASSESSMENT_FILE')
      );
      await chooseButton(page, 'Submit Assessment');
      await chooseButton(page, 'Submit');
    }
  );
}

async function chooseNamedRowOrArticle(
  page: Page,
  needle: string,
  buttonName: RegExp
): Promise<void> {
  const containers = [
    page.locator('article').filter({ hasText: needle }),
    page.getByRole('row').filter({ hasText: needle })
  ];

  for (const container of containers) {
    if (await container.count() === 1) {
      await clickOne(
        container.getByRole('button', {
          name: buttonName
        }),
        `Apply to job ${needle}`
      );
      return;
    }
  }

  throw new Error(
    `Unable to uniquely identify job "${needle}".`
  );
}

export async function assessmentJourney(
  journey: Journey
): Promise<void> {
  await journey.step(
    'candidate',
    'Map candidate assessment submission',
    async page => {
      await clickNamedControl(page, 'My Assessments');
      throw new Error(
        'MAP_REQUIRED: Candidate assessment submission ' +
        'controls have not been mapped.'
      );
    }
  );
}
