# Bug: User info panel shows username and closes

- **Status:** known bug: fails until fixed (re-check with `npm run bugs -- dev.nosotrosonline.com`)
- **Site:** https://dev.nosotrosonline.com (starts at `/teacher/home`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** yes, with the site test account
- **Changes data:** no
- **Automated test:** [user-info-panel-shows-username-and-closes.spec.ts](user-info-panel-shows-username-and-closes.spec.ts)
- **Source run:** PROMPT-20261116060521-desktop-knbfl (artifacts/prompt-runs/PROMPT-20261116060521-desktop-knbfl/report.html), saved 2026-11-16

## Objective

> Test case TC-06 (functional, medium priority): User info panel shows username and closes
> Overall objective this case belongs to: Verify, read-only and logged in as the teacher test account on the desktop viewport (1920x1080), that the teacher area of dev.nosotrosonline.com works: (1) Teacher home heading and the Active/Upcoming/Archived Classes tabs with the expected classes (Spanish Art - 3, Test Account - 2026 active; hello class archived); (2) Class home for Spanish Art - 3 with main navigation, the Anécdotas Inicial 1 shelf and two navigation sections showing their own content; (3) Gradebook with heading, week navigation, Search students/assignments filtering and semester tabs; (4) User menu items: User info (username tests2), Whats New (search and Filter by date), Placement Exam (tabs, search, pagination) and Fall SGM (Exam dropdown, table, Search); (5) Notifications and Messages panels opening and closing. Passing means each page and control behaves as described, with no console errors, failed requests, broken pages, layout problems or controls lacking accessible names. Out of scope: creating, editing, hiding, deleting or saving anything (including Create classes), changing account settings, logging out, login/password tests, load or security testing, and other viewports.
> Start page: /teacher/home
> You start logged in with the test account; no login steps needed.
> Steps:
> 1. Click the user menu button ('Test Two ABC SCHOOL...') at top right
> 2. Click 'User info'
> 3. Read the displayed details
> 4. Close the panel using its close control or by pressing Escape
> Expected results (verify each one and report it as its own check, with evidence):
> - The user menu opens with the User info option
> - The User info panel shows the username 'tests2'
> - The panel closes and the teacher home page is visible again
> - No fields are edited or saved
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Bug

Found by run PROMPT-20261116060521-desktop-knbfl on 2026-11-16:

- **Expected:** Username tests2 shown (case-insensitive: testS2)  
  **Measured:** "tests2" was not visible within 5s

## Steps

1. Go to `/teacher/home`
2. Click button "User menu"
3. Click menuitem "User info"
4. Check: Username tests2 shown (case-insensitive: testS2) (known bug)
5. Press Escape
6. Check: Panel closed
7. Check: Teacher home visible

## Expected results

- Username tests2 shown (case-insensitive: testS2) (known bug: fails until fixed)
- Panel closed
- Teacher home visible

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- User menu opens with User info option
- No fields edited or saved
