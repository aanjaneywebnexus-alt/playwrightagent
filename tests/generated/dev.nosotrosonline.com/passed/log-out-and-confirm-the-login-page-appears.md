# Log out and confirm the login page appears

- **Status:** working test (should always pass)
- **Site:** https://dev.nosotrosonline.com (starts at `/teacher/home`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** yes, with the site test account
- **Changes data:** no
- **Automated test:** [log-out-and-confirm-the-login-page-appears.spec.ts](log-out-and-confirm-the-login-page-appears.spec.ts)
- **Source run:** PROMPT-20261117073324-desktop-ds54h (artifacts/prompt-runs/PROMPT-20261117073324-desktop-ds54h/report.html), saved 2026-11-17

## Objective

> This is an END-TO-END journey: do every step in order, check each intermediate state, and verify the final outcome where a user would see it. If a step fails, say where the journey broke and report the steps after it as not done. If data was created, do the cleanup steps even when a later check failed.
> Test case TC-07 (functional, medium priority): Log out and confirm the login page appears
> Overall objective this case belongs to: As a logged-in teacher on https://dev.nosotrosonline.com, verify the main teacher journeys end to end. (1) Create the class 'QA-AUTO Class' with one book group, confirm it appears under Active Classes with its books on its class home, and open an ebook in it to check pages, page navigation and the Activities panel. (2) Rename the QA-AUTO class, change its theme, hide it and confirm it moves to Archived Classes. (3) Open the Gradebook of 'Spanish Art - 3' and check the week calendar, semester tabs, and student and assignment search. (4) Check Class Data for the semester, the resources library search and filters, and the exams pages. (5) Open Notifications and confirm assignment submissions are listed, then browse Student activity, Messages, How to Videos, the top menus and the user menu read-only. (6) Log out and confirm the login page appears. Passing means every page loads, shows the expected content and controls respond correctly. Only the QA-AUTO class may be changed. Out of scope: hiding, closing, renaming or editing any other class, adding or removing students, sending messages, announcements or notifications, resetting the password, marking notifications as viewed, and load or security testing.
> Start page: /teacher/home
> You start logged in with the test account; no login steps needed.
> Steps:
> 1. Click the user menu at the top right (the 'Test Two' name with the dropdown arrow).
> 2. Click the Log out / Sign out option.
> 3. Confirm any dialog.
> 4. Check the page that appears.
> 5. Navigate directly to /teacher/home.
> Expected results (verify each one and report it as its own check, with evidence):
> - The user is redirected to the login page showing 'Welcome Back!' and the User Name and Password fields.
> - The Sign In button is visible.
> - Opening /teacher/home while logged out does not show the teacher dashboard and redirects to the login page.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Click button "User menu"
2. Click menuitem "Logout"
3. Check: Login page shows Welcome Back
4. Check: User Name field
5. Check: Sign In button visible
6. Go to `/teacher/home`
7. Check: Redirected to login when logged out
8. Check: Dashboard not shown

## Expected results

- Login page shows Welcome Back
- User Name field
- Sign In button visible
- Redirected to login when logged out
- Dashboard not shown
- The page ends on `/login`
