# Valid login lands on teacher home with Active Classes tab

- **Status:** working test (should always pass)
- **Site:** https://dev.nosotrosonline.com (starts at `/`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** no
- **Changes data:** no
- **Automated test:** [valid-login-lands-on-teacher-home-with-active.spec.ts](valid-login-lands-on-teacher-home-with-active.spec.ts) (`npm run test:generated`)
- **Source run:** PROMPT-20261116053442-desktop-2le7p (artifacts/prompt-runs/PROMPT-20261116053442-desktop-2le7p/report.html), saved 2026-11-16

## Objective

> Test case TC-02 (functional, high priority): Valid login lands on teacher home with Active Classes tab
> Overall objective this case belongs to: Verify the login flow of https://dev.nosotrosonline.com on desktop (1920x1080), read-only: (1) on the login form, the Sign In button is disabled while User Name and Password are both empty; (2) logging in with the valid test account redirects to the teacher home page (/teacher/home) showing the heading 'Welcome to ONE WAY EDUCATION' and the Active Classes tab; (3) one login attempt with a wrong password shows 'Incorrect username or password' and keeps the user on the login page. Passing means all three behaviours are observed. Out of scope: other landing page content, SSO providers, class creation, password reset, and other logged-in features.
> Start page: /
> Steps:
> 1. Click the 'Login' button on the landing page.
> 2. Enter the test account's User Name and Password.
> 3. Confirm Sign In becomes enabled and click it.
> 4. Wait for the page to load.
> Expected results (verify each one and report it as its own check, with evidence):
> - Sign In becomes enabled once both fields are filled.
> - The browser URL changes to /teacher/home.
> - The heading 'Welcome to ONE WAY EDUCATION' is visible.
> - The 'Active Classes' tab is visible and selected, alongside the 'Upcoming Classes' and 'Archived Classes' tabs.
> - The header shows the logged-in user's name (Test Two).
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Go to `/`
2. Click button "Login"
3. Check: Sign In disabled when empty
4. Log in with the site's test account
5. Check: URL is /teacher/home
6. Check: Three tabs
7. Check: User name in header
8. Check: Welcome heading

## Expected results

- Sign In disabled when empty
- URL is /teacher/home
- Three tabs
- User name in header
- Welcome heading
- The page ends on `/teacher/home`

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- Sign In becomes enabled once fields filled
- Active Classes tab selected, layout fine
