# Bug: Teacher home heading and class tabs list expected classes

- **Status:** known bug: fails until fixed (re-check with `npm run bugs -- dev.nosotrosonline.com`)
- **Site:** https://dev.nosotrosonline.com (starts at `/teacher/home`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** yes, with the site test account
- **Changes data:** no
- **Automated test:** [teacher-home-heading-and-class-tabs-list-expected.spec.ts](teacher-home-heading-and-class-tabs-list-expected.spec.ts)
- **Source run:** PROMPT-20261116054927-desktop-4yzol (artifacts/prompt-runs/PROMPT-20261116054927-desktop-4yzol/report.html), saved 2026-11-16

## Objective

> Test case TC-01 (functional, high priority): Teacher home heading and class tabs list expected classes
> Overall objective this case belongs to: Verify, read-only and logged in as the teacher test account on the desktop viewport (1920x1080), that the teacher area of dev.nosotrosonline.com works: (1) Teacher home heading and the Active/Upcoming/Archived Classes tabs with the expected classes (Spanish Art - 3, Test Account - 2026 active; hello class archived); (2) Class home for Spanish Art - 3 with main navigation, the Anécdotas Inicial 1 shelf and two navigation sections showing their own content; (3) Gradebook with heading, week navigation, Search students/assignments filtering and semester tabs; (4) User menu items: User info (username tests2), Whats New (search and Filter by date), Placement Exam (tabs, search, pagination) and Fall SGM (Exam dropdown, table, Search); (5) Notifications and Messages panels opening and closing. Passing means each page and control behaves as described, with no console errors, failed requests, broken pages, layout problems or controls lacking accessible names. Out of scope: creating, editing, hiding, deleting or saving anything (including Create classes), changing account settings, logging out, login/password tests, load or security testing, and other viewports.
> Start page: /teacher/home
> You start logged in with the test account; no login steps needed.
> Steps:
> 1. Wait for the page and class list to finish loading
> 2. Observe the page heading
> 3. With the Active Classes tab selected, read the class cards
> 4. Click the Upcoming Classes tab and observe the list
> 5. Click the Archived Classes tab and read the class cards
> 6. Click Active Classes again
> Expected results (verify each one and report it as its own check, with evidence):
> - The heading 'Welcome to ONE WAY EDUCATION' is visible
> - Active Classes lists 'Spanish Art - 3' and 'Test Account - 2026'
> - Each tab becomes highlighted when selected and the class list changes to match it
> - Archived Classes lists 'hello class'
> - Returning to Active Classes shows the active classes again
> - No error message or broken layout appears and no console errors are reported
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Bug

Found by run PROMPT-20261116054927-desktop-4yzol on 2026-11-16:

- **Expected:** Heading visible  
  **Measured:** "Welcome to ONE WAY EDUCATION" was not visible within 5s
- **Expected:** Active lists both  
  **Measured:** "Test Account - 2026" was not visible within "Your classes" (searched <section> "Welcome") within 5s

## Steps

1. Go to `/teacher/home`
2. Check: "Spanish Art - 3" is visible
3. Check: Heading visible (known bug)
4. Check: Active lists both (known bug)
5. Click tab "Upcoming Classes"
6. Click tab "Archived Classes"
7. Click tab "Active Classes"
8. Check: Active shows Spanish Art - 3 again
9. Check: Active shows Test Account - 2026
10. Check: Heading text (split)
11. Check: Archived had hello class

## Expected results

- "Spanish Art - 3" is visible
- Heading visible (known bug: fails until fixed)
- Active lists both (known bug: fails until fixed)
- Active shows Spanish Art - 3 again
- Active shows Test Account - 2026
- Heading text (split)
- Archived had hello class

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- Selected tab highlighted and list changes
- No broken layout
