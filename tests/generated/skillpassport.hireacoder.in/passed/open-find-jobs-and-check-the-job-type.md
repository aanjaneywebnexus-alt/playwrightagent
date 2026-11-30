# Open Find Jobs and check the Job Type filter shows only matching jobs

- **Status:** working test (should always pass)
- **Site:** SkillPassport
- **Device:** Desktop (1920x1080)
- **Starts logged in:** no
- **Changes data:** no
- **Automated test:** [open-find-jobs-and-check-the-job-type.spec.ts](open-find-jobs-and-check-the-job-type.spec.ts) (`npm run test:generated`)
- **Source run:** PROMPT-20261028113708-desktop-4gnqu (artifacts/prompt-runs/PROMPT-20261028113708-desktop-4gnqu/report.html), saved 2026-11-06

## Objective

> Open Find Jobs and check the Job Type filter shows only matching jobs

## Steps

1. Log in as candidate
2. Go to `/candidate/applications/find-job`
3. Click combobox "Job type"
4. Click option "Part-time"
5. Check: Part-time filter shows only Part-time jobs
6. Check: Result count is 2 (replayed with any number in place of the live-data number)

## Expected results

- Part-time filter shows only Part-time jobs
- Result count is 2 (replayed with any number in place of the live-data number)
- The page ends on `/candidate/applications/find-job`
