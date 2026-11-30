# SkillPassport E2E QA Agent v3 — recorded-workflow implementation

This is a **Windows-ready Playwright test runner** based on the user's actual Playwright Codegen recordings for SkillPassport. It is **not yet a verified fully passing end-to-end agent**: access to the authenticated DOM and end-to-end execution weren't available in the authoring environment. The scripts will execute actions and stop on missing/ambiguous locators instead of incorrectly passing or approving unrelated records.

## What changed from v2

- `tests/full-journeys.spec.ts` has executable orchestration for four workflows, not placeholder JSON and skipped tests.
- `src/e2e/recorded-engine.ts` logs into separate browser contexts for Candidate, Super Admin, Verifier, Reviewer, Job Company Admin; captures a screenshot after every journey step and saves run history.
- `src/e2e/journeys.ts` implements the document and media journeys plus the Recruitment flow: apply to a job, assign an assessment, and complete the assigned assessment. Recruitment assessment deadline/time controls still need mapping before the full flow can finish. Interview scheduling is out of scope.
- No secrets or real passwords bundled. Use your local `.env` and rotate passwords previously shared in chat.
- The strict queue matching may require adjusting if the site shows cards rather than rows. This is intentional: don't use `.first()` or `.nth()` on approval queues.

## Install (Windows PowerShell)

1. Extract ZIP to a **new folder**. Do not overwrite your existing `.env`.
2. `npm install`
3. `npx playwright install chromium`
4. `Copy-Item .env.example .env` (only if you don't already have one). Put your local role-account credentials in `.env`.
5. Fill `TEST_CANDIDATE_MATCH` with a unique visible name/email for the **same Candidate account used in both creation and verification**. Your Codegen Candidate account **differs from the Candidate email originally shared**: use a single account consistently. No credentials in recordings.
6. Fill `TEST_DOCUMENT_MATCH` with the visible name of the synthetic document, `TEST_JOB_TITLE` with an existing job belonging to your test company, and fixture paths to existing synthetic files.
7. Before running mutations on the authorized test-hosted site, set:

```dotenv
BASE_URL=https://skillpassport.hireacoder.in
WORKFLOW_BASE_URL=https://skillpassport.hireacoder.in
HOSTED_TEST_ENV_APPROVED=true
ENABLE_AUTH_TESTS=true
ENABLE_MUTATIONS=true
RUN_E2E=true
TEST_CANDIDATE_MATCH=unique visible test candidate name
TEST_DOCUMENT_MATCH=unique synthetic document filename
TEST_DOCUMENT_FILE=C:/QA/fixtures/sample-education.pdf
TEST_MEDIA_FILE=C:/QA/fixtures/sample-video.mp4
TEST_RESUME_FILE=C:/QA/fixtures/sample-resume.pdf
TEST_ASSESSMENT_FILE=C:/QA/fixtures/sample-assessment.pdf
TEST_JOB_TITLE=your unique job title
TEST_REVIEWER_BUTTON=Select review mishra
TEST_MEDIA_REVIEW_FORM=nhdgkhgvckegvck
TEST_MEDIA_SCORE_BUTTON=New Criteria score 6
```

Note: These strings are examples and some must be replaced with data from your app. The current site may create duplicates if tests are rerun; manually clean up synthetic records between runs. Do not use real payments or contact real people.

## Run

Every command, with what it costs, is listed in [COMMANDS.txt](COMMANDS.txt).

```powershell
npm run doctor
npm run test:documents
npm run test:media
npm run test:recruitment
npm run test:assessment
npm run report
```

### Nosotros mixed mutation workflows

For the authorized Nosotros test environment configured by `SITE_*` credentials, run
`npm run test:workflows` (or `npm run test:workflows:headed` to watch). This suite intentionally
contains a smaller set of distinct journeys instead of repeating a few templates to reach an
arbitrary count. It covers quote, page, moderation-word, book-group, rubric,
audio-upload, and image-upload workflows; student and teacher account disable/restore; and activity
draft creation, permission checks, and cleanup. The teacher workflow also verifies that a newly
created student can access their class. Created content and activity records are deleted, and account
status is restored after each case. This suite is for the test site, not production.

For browser-level role-boundary checks, `npm run test:student-routes` confirms a student cannot
open the teacher dashboard or SuperAdmin User Management by direct URL. API authorization checks
are maintained separately in the Nosotros API suites.

Or `npm run test:journeys` to run all four (it **will fail** when a still-unmapped site control is reached). For UI interaction visibility:

```powershell
npx playwright test tests/full-journeys.spec.ts --project=desktop-chromium --headed --workers=1
```

### UI test any website (just the UI)

Checks how a site's pages look and lay out, without clicking through any flows:

```powershell
npm run ui -- https://example.com                    # up to 10 pages, desktop, measured checks + AI visual review
npm run ui -- example.com --pages 25 --device all    # more pages, on phone, tablet, laptop and desktop
npm run ui:free -- example.com                       # measured checks only, no AI cost
npm run ui -- example.com --paths /,/pricing,/contact   # exactly these pages
npm run ui                                           # SITE_URL and the test account from .env (else SkillPassport)
npm run ui:skillpassport                             # SkillPassport, logged in as every role in .env
npm run ui:skillpassport -- --roles candidate,superAdmin --device all
npm run ui:skillpassport:free                        # same, measured checks only
```

**On SkillPassport** (`BASE_URL` / `WORKFLOW_BASE_URL`), each role with an account in `.env` (`CANDIDATE_EMAIL`, `SUPER_ADMIN_EMAIL`, ...) is checked as its own session. Pages are found from that role's own navigation, using the normal SkillPassport login. The public start page is checked once, logged out. Logging in needs `ENABLE_AUTH_TESTS=true` and `HOSTED_TEST_ENV_APPROVED=true`, as for the other authenticated tests; without them only public pages are checked. Only plain routes are followed: links with query strings, and anything that looks like approve, reject, withdraw, pay, submit or delete, are skipped. The report starts with a table per role and device, then each role's pages. Problems from the shared layout (header, sidebar, badges) are listed once, marked "on N pages", and folded away on later pages.

It follows the site's own links from the start page to find pages. It never follows logout, delete, unsubscribe or cancel links, file downloads, or other sites, and nothing is clicked or submitted apart from logging in. The same pages are checked on every device. Each page gets every UI check listed under "UI checks during workflows" below, plus the AI visual review (unless you use `--no-ai` / `ui:free`), a marked-up full-page screenshot, and its console errors. With a test account (`.env` `SITE_*` settings or `--site-user` / `--site-pass` / `--login-path`, as for `npm run site`), it checks the login page logged out and then everything else logged in. The report is saved to `artifacts/ui-runs/<run-id>/index.html`, with each page's screenshot next to its numbered list of problems. The command exits with an error code when there are layout problems, high-severity AI findings, or a failed login, so it can be used in CI. Low contrast is reported but doesn't fail the run on its own. A small control placed wholly inside a larger one, such as an expand arrow on a menu item or the × on a tag, is treated as intentional, not as an overlap. Options: `--pages N` (per role/account, default `UI_MAX_PAGES`, 10), `--paths`, `--device`, `--roles a,b|all`, `--no-ai`, `--no-login`, `--headed`, `--no-open`. Cost: with AI on, one Claude call per page per device per role. A full `ui:skillpassport` run (7 roles × 10 pages) is about 70 calls per device, so start with `--roles` or `ui:skillpassport:free`.

### Test any website from a prompt

Give it a URL and a short, informal prompt. It will:

1. look at the site (headings, links, forms, buttons, a screenshot, and any UI problems),
2. rewrite your prompt into a precise test objective (scope, what counts as passing, assumptions),
3. write several concrete test cases (steps and expected results) based on what's actually on the site,
4. run each case in a real browser with the AI agent, and open one report with every verdict.

```powershell
npm run site -- https://example.com "check the search and the contact form"
npm run site -- example.com                       # no prompt: a smoke test of the main features
npm run site -- example.com --file prompts/my-site.txt
npm run site:plan -- example.com "test checkout"   # only write the plan, to review it before running
npm run site:headed -- example.com "test the menu" # watch the browser
```

Options: `--cases N` (most test cases, default 6), `--device phone|tablet|laptop|desktop|all`, `--plan-only`, `--headed`, `--no-open`, `--allow-submit`, `--roles a,b|all` (SkillPassport), `--e2e`.

**End-to-end journeys** (`npm run site:e2e -- https://example.com "buy a product"`, or `--e2e` on any `site` command). Before planning it follows same-site links to `SITE_E2E_PAGES` (8) more pages, on each side of the login, and summarises their forms and buttons (never following logout, delete, pay or similar links). The planner then writes a few complete user journeys (`SITE_E2E_MAX_CASES`, default 4) instead of isolated checks: each goes from start to finish across pages, checks the intermediate states, and verifies the final outcome where a user would see it (the new record in its list, a confirmation, a changed status). Each journey gets up to `SITE_E2E_MAX_STEPS` (80) turns. Read-only by default, so journeys stop before each submit and say where; with `--allow-submit` (on sites you own or test) they run through, use `QA-TEST-` values and end by deleting what they created where the site allows it. On SkillPassport (`npm run site:skillpassport:e2e -- "document verification"`) a journey can hand over between roles, e.g. a candidate submits and an admin reviews; changing SkillPassport data still needs the usual mutation flags and production guard.

**On SkillPassport** (`npm run site:skillpassport -- "test UI"`, or `npm run site -- skillpassport "..."`), it logs in as every role with an account in `.env` (in parallel, about a minute) and records each role's home page and menu. The planner spreads the cases across the roles the request is about, and each case runs logged in as its role, starting on its role's page. Roles whose login fails are left out of the plan and listed in the report. `--roles candidate,superAdmin` limits the roles. Logging in needs `ENABLE_AUTH_TESTS=true` and `HOSTED_TEST_ENV_APPROVED=true`; without them only public pages are planned. The suite report shows each role's home page, the role of every case, and the estimated cost of the plan and every run.

**Sites with a login.** Give it a test account and it also tests the pages behind the login:

```powershell
# On the command line
npm run site -- https://myapp.com "test the dashboard and profile page" --site-user qa@myapp.com --site-pass "S3cret!" --login-path /login

# Or once in .env, then just give the prompt
#   SITE_URL=https://myapp.com
#   SITE_USERNAME=qa@myapp.com
#   SITE_PASSWORD=S3cret!
#   SITE_LOGIN_PATH=/login        (optional: otherwise it uses the start page, or follows its "Log in" link)
npm run site -- "test the dashboard and profile page"
```

It logs in with code first, so the AI never sees the password, and any place the password shows up in page text, reports or logs is replaced by `********`. It handles forms that ask for the email first and the password on a second step. If the login works, the planner also looks at the first page after login and plans cases for the logged-in area. Each case starts with a fresh login, except cases about public pages or the login form itself. If an unusual login form defeats the automatic login, the agent can still log in by filling `{{USERNAME}}` and `{{PASSWORD}}` placeholders that code swaps for the real values. `.env` credentials are only used on the site named in `SITE_URL`. Command-line ones are used on the URL you give. `--no-login` ignores the account. Use a dedicated test account: the tests stay away from account settings and plan at most one wrong-password attempt, but logging in itself still happens on the real site. Prefer `.env` to `--site-pass`, because commands are saved in your shell history.

**More than one account on a site** (e.g. an admin next to a normal user): give each extra account a name in `.env` and pick it with `--account`:

```powershell
#   SITE_USERNAME_SUPERADMIN=admin@myapp.com
#   SITE_PASSWORD_SUPERADMIN=...
#   SITE_LOGIN_PATH_SUPERADMIN=/admin/login   (optional: else SITE_LOGIN_PATH)
npm run site -- https://myapp.com --account superadmin "test the admin area"
```

Without `--account` the default `SITE_USERNAME` account is used, as before. Tests saved from an `--account` run log in with that same account when replayed (their `.md` and `tests/generated/index.json` name it), so tests for different accounts on one site live side by side. Every password in `.env` (all site accounts and SkillPassport roles) is replaced by `********` in what the AI sees, its reports and saved tests, so an admin page that shows another user's password doesn't leak it. Screenshots are images and can't be scrubbed.

Reports are saved to `artifacts/site-runs/<suite-id>/index.html`: your prompt, the improved objective, every case with its steps, checks and evidence, and a link to each case's full run report (steps, screenshots, console errors, failed requests). `artifacts/site-runs/index.html` lists every suite.

Only test sites you own or are authorized to test. By default nothing on the site is changed: submit, delete, buy and similar buttons, and Enter inside forms, are refused, so form cases check fields and validation without submitting. Cases that can only work by changing data are skipped. On a site you own, `--allow-submit` lets the tests submit forms, using obviously fake `QA-TEST-` values. The agent stays on the given site, doesn't log in, and doesn't run load tests. Each test case is a full AI agent run and costs tokens; use `--plan-only` or a lower `--cases` to keep costs down. The planner's effort is `SITE_PLAN_EFFORT` (default `high`).

### Watch mode (see it run like a person)

The scripted workflows normally run at full machine speed. To watch one at a human pace:

```powershell
npm run watch:media        # also watch:documents, watch:recruitment, watch:assessment, watch:journeys, watch:roles
npm run watch -- tests/authenticated.spec.ts   # any other spec
```

This opens a visible browser where a red cursor moves to each control, the control is outlined, there's a pause, text is typed one key at a time, and a banner at the bottom of the page names the current role and step. Each role's window comes to the front when that role acts. Every watch run also records a video under `test-results/`. You can tune the pace in `.env`: `WATCH_PACE_MS` (pause before each action, default 700), `WATCH_TYPE_DELAY_MS` (per keystroke, 70), `WATCH_STEP_PAUSE_MS` (after each step, 1500), `WATCH_SLOWMO_MS` (Playwright slowMo, 150). Setting `WATCH=true` in `.env` turns it on for every run, including `npm run prompt`.

### UI checks during workflows

After every workflow step (and on the login page), the whole page is checked for problems that get in a user's way. It scrolls through the page a screen at a time: the window, or, on app-style pages where only the main panel scrolls, that panel (up to `UI_AUDIT_MAX_SCREENS`, default 8 screens).

| Problem | Example |
|---|---|
| `covered` | a button, field or dropdown has something on top of it, so a click lands on the wrong element |
| `controls-overlap` | two buttons/fields drawn over each other |
| `text-overlap` | text printed over other text |
| `text-on-control` | text sitting on a button, field or selector it doesn't belong to |
| `text-overflow` | a button label spilling out of the button |
| `text-cut-off` | text clipped by the box it's in (deliberate "…" and line limits are fine) |
| `low-contrast` | text below the WCAG AA contrast ratio (4.5:1, or 3:1 for large text) against what's actually behind it; text over images or gradients is skipped |
| `broken-image` | an image that failed to load |
| `off-screen` | a control pushed past the page edge, or the page scrolling sideways |

**AI visual review** (`UI_AI_REVIEW=on`): Claude also looks at screenshots of each page (up to `UI_AI_MAX_SCREENS`, default 3, from the top) for what measuring can't catch: misalignment, broken layout, unreadable areas, placeholder or debug text ("undefined", lorem ipsum), visible error messages, stuck spinners, empty sections, and inconsistent styling. It's told what the measured checks already found, so it doesn't repeat them. These findings appear as `ai:<category>` with a severity (high, medium or low) and where to find them on the page. Each page is reviewed once per test, so revisiting a page doesn't cost again. It uses `CLAUDE_MODEL` at `UI_AI_EFFORT` (default `medium`), and with a missing or rejected API key it switches itself off with one warning. With `UI_AUDIT=fail`, only high-severity AI findings fail the test. In AI site tests (`npm run site`, `npm run prompt`), the agent gets the same measured checks through its layout tool, reviews its own screenshots, and can `hover` to open menus and tooltips.

Each problem is outlined in orange and numbered (`UI 1`, `UI 2`...) on the page, so you'll see it in watch mode and in the step screenshot. It's also printed in the console, and appears in the Playwright report as an annotation with an annotated screenshot attached. Steps record their problems under `uiIssues` in `artifacts/e2e/<run-id>.json`. A problem is only reported if it is still there after 600ms, so mid-animation frames aren't flagged. Popups, dialogs, menus, toasts, fixed/sticky headers and icons inside text fields (like a show-password eye) are expected to overlap things and aren't flagged.

Hover menus aren't opened automatically in the scripted workflows, because without page knowledge that mostly produces false alarms; the AI agent does it when a test calls for it.

`UI_AUDIT` in `.env`: `warn` (default) reports problems without failing; `fail` marks the test failed at the end (the workflow still runs to completion, so you see every problem); `off` disables the checks.

Each journey step appears as a nested step in the Playwright report, with its screenshot attached. Standalone PNGs for every successful step (and a separate failure screenshot when a step fails) are saved under `artifacts/e2e/<run-id>/`; the matching run history JSON is saved in `artifacts/e2e/`. Playwright also retains traces, video, and test-level failure screenshots under `test-results/`.

## Known blockers / how to fix

1. **Candidate mismatch:** Recorded Candidate Codegen login differs from the initially configured candidate. Align `CANDIDATE_EMAIL` and `TEST_CANDIDATE_MATCH` to the test candidate that is actually involved. Don't use two candidate accounts in a single workflow.
2. **Queue selectors:** In the Verifier/Super Admin queues, recorded buttons are unscoped `Apply`, `Approve`, `Assign`, `Verify`, `Open case`, and `Review`. Strict selection requires unique applicant/document/media identifiers. `exactRecordAction()` in `recorded-engine.ts` waits for one matching action within rows or cards; inspect the DOM to adapt if the site markup changes. NEVER use positional selection for state-changing actions.
3. **Document upload category:** The journey uses accessible category and type labels and fails on ambiguous controls. If the app labels change, update those selectors rather than using positional selection.
4. **Reviewer form:** The media journey selects the radio option named `Select review mishra` by default. Override it with `TEST_REVIEWER_BUTTON` if the authorized test account shows a different reviewer label. After assignment, it opens the published `nhdgkhgvckegvck` form, which provides the default `New Criteria score 6` control. Override it with `TEST_MEDIA_REVIEW_FORM` and `TEST_MEDIA_SCORE_BUTTON` together if the authorized test site uses a different form/rubric.
5. **Recruitment assignment deadline/time:** The Recruitment flow applies to the configured job and prepares the Job Admin assessment assignment, but the required deadline/time form controls are not mapped yet. The flow stops before submitting the assignment to avoid a partial or invalid record. Interview scheduling is not part of this workflow.
6. **Assessment upload:** Only a screen video, not Candidate assessment Codegen selectors, is available. The Assessment test is skipped before login or mutation until candidate assessment submission controls and the assessment-specific review chain are mapped.
7. **Verification completion:** The recording clicks Verify twice; our runner requires the buttons to be unambiguous and may stop where the app displays more than one Verify control. Inspect if one is a confirmation button in a dialog, and scope to that dialog.
8. **Success assertions:** Final workflow validation is partially mapped; add expected state/confirmation assertions after each role transition, then run against synthetic records. Screenshots alone do not prove success.

## Security and safety

- `.env` stays local, is excluded by `.gitignore`, and must never be uploaded.
- Previously shared passwords should be rotated. Reviewer and Candidate Codegen login identities differ from earlier credentials; configure accounts that actually own/receive records.
- Playwright scripts execute **real changes on the hosted test site** once enabled. The flow intentionally fails closed on ambiguous records.
- Load tests (see **Load testing** below) run only when `LOAD_TEST_APPROVED` and `HOSTED_TEST_ENV_APPROVED` are true, are capped by `LOAD_MAX_VUS`/`LOAD_MAX_DURATION`, and abort automatically if more than 25% of requests fail.

## Current accuracy

**Implemented runner:** yes. **Actions derived from Codegen:** yes. **All workflows executed and passing against website:** no. **Missing mapping:** recruitment assessment deadline/time controls, standalone assessment submission, queue record-specific DOM, strict post-action assertions. Recruitment is scoped to job application and assigned-assessment completion; it stops before submitting the assignment until its required fields are mapped. Run one supported flow at a time and use the saved failure trace to close each mapping gap.


## v3.1 — Automatic synthetic test data

Run `npm run data:generate` to create three valid synthetic PDFs and a 2-second MP4 in `fixtures/generated/` with a manifest. FFmpeg must be installed and on PATH (`winget install Gyan.FFmpeg` on Windows), or set `TEST_MEDIA_FILE` to an existing synthetic MP4. A new unique run tag is generated on each invocation.

The `test:journeys` tests automatically prepare fixtures before execution; you no longer need to set `TEST_DOCUMENT_FILE`, `TEST_MEDIA_FILE`, `TEST_RESUME_FILE`, or `TEST_ASSESSMENT_FILE`. Individual TEST_* file paths still override generation. The generated document title (`TEST_DOCUMENT_MATCH`) must be set on the website's document form; that UI locator has not been recorded, so the runner stops rather than selecting another document.

`TEST_CANDIDATE_MATCH`: when omitted, the runner reads the candidate's display name from the account button shown on every logged-in page (e.g. "JJ jack jackson Candidate" gives "jack jackson"). If that fails, provide the name used in approval queues. The document-verification journey doesn't need it: it finds its own request in each queue by the uploaded document's run tag (e.g. `QA-20261027095643-s26pj`).

`TEST_JOB_TITLE`: when omitted, the runner requires `TEST_JOB_PREFIX` and *exactly one* matching job card. It never selects an arbitrary listing or automatically creates a company job. The test job must already exist.

**Known blockers remain:** Dynamic interview/assessment calendar controls, reviewer record-row matching, and assessment-specific submission are not verified. Generating fixtures does not fix missing browser selectors or make untested journeys pass. All changing tests still require explicit permission flags.

## Prompt-driven testing (Claude)

Describe a test in plain English; Claude drives a real Chromium against `WORKFLOW_BASE_URL` and returns PASS/FAIL/BLOCKED with evidence.

1. Add `ANTHROPIC_API_KEY=...` to `.env` (from https://console.anthropic.com; billed separately from a claude.ai subscription).
2. Run one of:

```powershell
npm run prompt -- "Open /login and check the email, password and Log In controls are present"
npm run prompt -- --file prompts/candidate-find-jobs.txt
npm run prompt:headed -- --file prompts/role-dashboards.txt   # watch the browser
npm run prompt                                                 # interactive: type prompts one at a time
npm run prompt -- --role candidate "Open Find Jobs and check the Job Type filter"   # start logged in as a role
npm run prompt -- --model claude-haiku-5-5 --file prompts/public-login-page.txt    # cheaper model for simple checks
```

Each report and the run index show an estimated cost per run (list prices, including cache reads and writes); the Anthropic Console's billing page is the exact figure. To keep runs cheap, screenshots are saved for the report without being sent to Claude unless it needs to look at one, and page snapshots cover only the main content unless Claude asks for the header and navigation too.

Each run writes `artifacts/prompt-runs/<run-id>/report.html` (plus `report.md`, `report.json`, screenshots) and opens it in your browser (`--no-open` to skip). `npm run prompt:report` rebuilds and opens `artifacts/prompt-runs/index.html`, a list of every run. Uploads use `TEST_*_FILE` from `.env`, or the newest synthetic file in `fixtures/generated/` when those are empty.

**Code decides pass or fail.** Claude checks each expected result with a `verify` tool right after the action that should cause it: `text_visible`, `text_absent`, `url_contains`, `count` (items of a role, e.g. 2 `article`s), or `all_contain` (every item contains a value, the real test of a filter). Code in [src/prompt/verify.ts](src/prompt/verify.ts) measures it on the live page, retrying for up to 5 seconds while the page loads, and records it; Claude only decides what to check. Checks Claude can't hand to code (how something looks, wording) are labelled as its judgment. Reports mark each check ✅ (measured by code), 👁 (judged from a screenshot) or 💬 (judged from the page). A run is **PASSED** only when Claude says so, code measured at least one check, and none failed; a "passed" verdict with a failed or missing code check becomes **UNVERIFIED**, for a person to review: it isn't saved as a test, filed in Jira, or counted as passed. `prompt:save` turns each passed `verify` into an assertion that runs the same code. `count` and `all_contain` need list items with a role (`article`, `listitem`, `row`); unlabeled items fall back to text checks, and are worth reporting as an accessibility defect.

**Failed requests, explained.** Every request that fails during a run (HTTP 4xx/5xx or a network error) is grouped with its duplicates and explained in [src/prompt/requests.ts](src/prompt/requests.ts): what happened, the likely cause, who usually fixes it, and a rating (🔴 likely bug, 🟡 check, ⚪ probably harmless, e.g. a cancelled request or a third-party analytics script). Where the browser hides the real answer (`ERR_BLOCKED_BY_ORB`, `ERR_FAILED`), the failed GET requests are re-requested once at the end of the run with the run's own login (at most 10, 5 seconds each, tokens hidden) to show what the server said, e.g. `HTTP 400 · "Object not found"` for a missing image. Reports show them in a "Request problems" section that is never part of the verdict; Claude's `get_page_errors` tool returns the same explanations, and Jira tickets include them. A running list, `artifacts/request-issues/index.html` ([src/prompt/request-register.ts](src/prompt/request-register.ts)), keeps every distinct problem across runs with first and last seen, how many runs, pages and Jira ticket, and marks problems missing from the latest run on their site as possibly fixed. It updates after every run; `npm run issues` rebuilds it from all saved runs and opens it. `npm run clean` keeps it.

Safety: Claude logs in by **role name** only (passwords stay in `.env`); it cannot leave the site; clicks must match exactly one element (no positional picks); data-changing clicks (submit/approve/apply/upload/...) and uploads are refused unless `ENABLE_MUTATIONS` + `HOSTED_TEST_ENV_APPROVED` allow them. Optional: `CLAUDE_MODEL` (default `claude-opus-5-5`), `CLAUDE_EFFORT` (default `medium`), `PROMPT_MAX_STEPS` (default 40).

### Saved tests: one folder per site, passed and failed

Every AI run that passed or failed is saved as a normal Playwright test, so you can re-run it for free, without the AI, as often as you like. `npm run prompt` and `npm run site` do this automatically (each `site` test case is named after its title). Add `--no-save` to a run, or set `AUTO_SAVE_TESTS=false` in `.env`, to turn that off.

```
tests/generated/
  dev.nosotrosonline.com/
    passed/   working tests: they should always pass
    failed/   bug checks: they fail while the bug is there and pass once it's fixed
  skillpassport.hireacoder.in/
    passed/ ...
  index.json  every saved test, to stop duplicates
```

Each test is a `<name>.spec.ts` with a `<name>.md` next to it: the same test written out as a test case (status, objective, steps, expected results, source run) for people to read. A bug check's `.md` also has a **Bug** section: what was expected and what was measured.

```powershell
npx playwright test tests/generated --project=desktop-chromium                               # every site's working tests
npx playwright test tests/generated/dev.nosotrosonline.com --project=desktop-chromium        # one site's working tests
npm run bugs                                     # re-check every site's bug checks: still broken or FIXED
npm run bugs -- dev.nosotrosonline.com           # one site's bug checks
npm run bugs -- dev.nosotrosonline.com --promote # move fixed ones into passed/
```

Normal runs leave the `failed/` folders out (`KNOWN_FAILURES=true` includes them; `npm run bugs` sets it), so known bugs don't make everyday runs red.

**Failures are highlighted on a screenshot** (`src/highlight.ts`). A red banner says what failed, and boxes with labels show where: the area a check searched (orange), text that shouldn't be there, the items a count found (numbered), the items missing a value, or every element that matched when a click expected exactly one. Recent console errors are added to the banner. Nothing is changed on the site; the boxes are drawn only for the screenshot.
- AI runs: the screenshot appears in the report next to the failed check (`*-FAIL-*.jpg` in the run folder).
- Saved tests: attached to the Playwright report (`npm run report`). This project command selects an available local port automatically to avoid collisions with another report server. You can open a specific report with `npm run report -- playwright-report`.
- `npm run bugs`: copied to `artifacts/bugs/<site>/` and listed next to each bug that's still broken.

You can also save a run by hand:

```powershell
npm run prompt:save -- latest                                   # the most recent prompt run
npm run prompt:save -- PROMPT-20261028101500-desktop-abcde --name candidate-find-jobs
npm run prompt:save -- latest --replace                         # swap the saved test for the same prompt
```

A saved test repeats the run's actions and finds elements exactly the way the agent did (`src/replay.ts`). Every "text is visible" check and passed `verify` check becomes an assertion, plus, for a working test, a check of the page the run ended on. In a bug check, each `verify` check that code measured as failed is replayed expecting the result the AI asked for. Detours the agent took on its way (pages and clicks it went through before navigating straight to the right page) are left out; if the test then misbehaves, it is saved with every step instead. In working tests, numbers that come from live data are loosened, unless the prompt asks for that exact number, so adding a record doesn't break the test: a `count` check ("2 job cards") is replayed as "at least 1", and expected text with a number in it ("2 jobs found") matches any number. Logins use the accounts in `.env` when the test runs, so passwords are never written into the file. Tests that change data are skipped unless data changes are allowed (`mutationAllowed()` for SkillPassport, `SITE_ALLOW_SUBMIT=true` for other sites).

To keep the folders free of duplicates and bad tests, `prompt:save` refuses:
- blocked, incomplete and unverified runs, bug hunts, and runs that load test or upload files
- runs with no check a test can replay: no `verify` and no confirmed visible text (ending on the right page alone isn't enough). Checks the AI only judged by eye are listed in both files as not checked by the test
- a failed run whose failure no code measured (only the AI's judgment, such as console errors, or a step it couldn't do)
- a run identical to a test already saved, tracked by fingerprint in `tests/generated/index.json`
- a second test for the same prompt, site and device, unless `--replace`
- a test that doesn't behave as saved when replayed once straight after saving: a working test must pass, and a bug check must fail at its known-bug checks only (failing elsewhere means the test broke; passing means the bug didn't happen again). It's deleted again. `--no-verify` skips the replay.

### Bug hunt mode

Claude explores a site, or a SkillPassport role, for a set time like a curious tester, and reports every defect it finds.

```powershell
npm run hunt -- https://example.com --minutes 10
npm run hunt -- example.com --focus "search and filters"
npm run hunt:skillpassport -- --role candidate --minutes 15
```

It visits the main areas and runs the layout, accessibility and console-error checks on each new page. It tries odd but harmless input in search, filter and form fields (empty, very long, unicode and emoji, HTML-looking text, extreme numbers and dates) without submitting anything that changes data. It also tries navigation edge cases (back, reload mid-task, deep links, Escape on dialogs, double clicks) and hover menus. When the time is up it's told to finish and report.

The result is a normal prompt-run report marked "Bug hunt", with one check per experiment; failed checks are the defects. It's read-only unless `--allow-submit` (and the production guard still applies). A test account works as for `npm run site` (`.env` `SITE_*`, or `--site-user` / `--site-pass`). Options: `--minutes` (1 to 60, default `HUNT_MINUTES`, 10), `--role`, `--focus`, `--device`, `--headed`, `--no-open`. Hunts aren't filed in Jira automatically; use `npm run jira <run-id>` for one you want filed. Cost: one AI agent run of up to about 10 turns per minute.

## Load testing (k6)

Requires [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (`winget install k6 --source winget`). Set `LOAD_TEST_APPROVED=true` and `HOSTED_TEST_ENV_APPROVED=true` in `.env`, and only for a site you're authorized to load test.

```powershell
npm run load:smoke                      # 1 user, ~30s, everything: quick sanity check
npm run load:api                        # logged-in users of every role browsing (read-only)
npm run load:frontend                   # anonymous visitors loading pages + JS/CSS
npm run load:login                      # many users logging in at once
npm run load:browser                    # real Chromium browsers: login time, page time, Core Web Vitals
npm run load:mixed                      # visitors + logged-in users together
npm run load:spike / load:stress / load:soak
npm run load -- api load --vus 25 --duration 10m   # any scenario + profile, custom size
npm run load -- list
```

| Profile | Shape |
|---|---|
| smoke | 1 user, ~30s |
| load | ramp to `LOAD_VUS`, hold 5m |
| stress | step up 25/50/75/100% of `LOAD_MAX_VUS` |
| spike | jump straight to `LOAD_MAX_VUS` for 1m |
| soak | `LOAD_VUS` for 30m (memory leaks, slow degradation) |

Each run writes `artifacts/load/<run-id>/`: `dashboard.html` (k6 charts over time, opens automatically), `report.md` (verdict, latency percentiles, slowest endpoints, failed thresholds) and `summary.json`. A run **fails** when overall p95 > `LOAD_P95_MS`, any endpoint's p95 > `LOAD_ENDPOINT_P95_MS`, or errors > `LOAD_MAX_ERROR_RATE`.

The API scenario replays the exact read-only calls each role's pages make (`load/lib/journeys.js`, recorded from the live app). Roles log in once and share the token, so the login endpoint isn't hammered unless you run the `login` scenario. If the app adds endpoints, update that file.

**From prompts:** the prompt agent has a `run_load_test` tool (capped at `LOAD_PROMPT_MAX_DURATION`, default 10m), e.g.
`npm run prompt -- "Load test the candidate pages with 20 users for 3 minutes. Pass if p95 stays under 1 second and errors under 1%."`

## Jira tickets

Failed prompt tests and load tests can be filed in Jira automatically, with screenshots, the HTML/Markdown report (and the k6 `dashboard.html` for load tests) attached.

1. Fill `JIRA_BASE_URL`, `JIRA_PROJECT_KEY`, `JIRA_API_TOKEN` (and `JIRA_EMAIL` for Jira Cloud) in `.env`.
2. `npm run jira check`: verifies the login and project without creating anything.
3. From then on, every run whose status is in `JIRA_AUTO_CREATE` (default `failed`) creates a ticket. The ticket link is printed and shown in the HTML report.

```powershell
npm run jira latest                  # file the most recent run by hand (even one that passed or was blocked)
npm run jira PROMPT-20261026-abcde   # file a specific prompt or load run
```

Tickets include the result, failed and passed checks, numbered steps to reproduce (the agent's browser actions), the original prompt, console errors and failed requests. The same failure (same prompt/scenario + same failed checks) is tracked by a `qa-fp-…` label: while that ticket is open, repeat failures add a comment with fresh screenshots instead of creating duplicates. A Jira error never changes the test result; the run prints a retry command instead.

## Devices (smartphone, tablet, laptop, desktop)

| Device | Profile |
|---|---|
| `phone` | Pixel 7, 412×839, touch |
| `tablet` | Galaxy Tab S4, 712×1138 portrait, touch |
| `laptop` | 1366×768 |
| `desktop` | 1920×1080 |
| `iphone` / `ipad` | iPhone 15 / iPad Pro 11 in WebKit (Safari engine). Needs `npx playwright install webkit` |

```powershell
npm run prompt:all-devices prompts/responsive-check.txt   # same prompt on phone, tablet, laptop, desktop + summary table
npm run prompt:phone prompts/workflow-document.txt        # also prompt:tablet, prompt:laptop, prompt:desktop
npm run prompt -- --device phone,tablet "..."             # any combination, or a Playwright device name
npm run test:devices                                      # the Playwright spec suites on all four device projects
npm run load:browser                                      # real-browser load test, browsers rotate through the four devices
```

On each device the agent also has a `check_layout` tool, which measures sideways scrolling, off-screen content, tap targets smaller than 44×44 px (touch devices) and text under 12px. Reports, the run index and Jira tickets show the device. The same failure on several devices goes to one Jira ticket, with a comment per device.

## API tests

Unit-level tests of the SkillPassport REST API (`skillpassportapi.hireacoder.in/api/v1`): one endpoint and one behavior per test, with no browser. About 195 tests, ~40 seconds, all read-only.

```powershell
npm run test:api
npm run report        # HTML report (same as the other Playwright suites)
```

| File | What it checks |
|---|---|
| `tests/api/auth.api.spec.ts` | Login per role, `/auth/me`, wrong credentials (uses a non-existent email, so no account lockout), missing fields, bad deviceId, malformed JSON, missing/forged tokens |
| `tests/api/endpoints.api.spec.ts` | Every endpoint each role's pages call: 200, JSON, under `API_MAX_MS`, pagination honors `page`/`pageSize` |
| `tests/api/permissions.api.spec.ts` | Every role against every other role's endpoints must get 401/403 from the server; no endpoint answers without a token |
| `tests/api/validation.api.spec.ts` | Bad paging values, unknown lookups, injection-looking input: clean 422, never 5xx, no echoed script |
| `tests/api/security.api.spec.ts` | CORS (app origin only), `nosniff` on success and error responses, HSTS, `Cache-Control` on personal data, no `X-Powered-By` |

The endpoint list comes from `load/lib/journeys.js`, the same one the load tests use. If access a test flags turns out to be intended, add it to `API_PERMISSION_ALLOW` instead of editing the test.
