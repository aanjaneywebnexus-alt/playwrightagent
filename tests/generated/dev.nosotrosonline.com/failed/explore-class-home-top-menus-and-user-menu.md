# Bug: Explore class home, top menus and user menu

- **Status:** known bug: fails until fixed (re-check with `npm run bugs -- dev.nosotrosonline.com`)
- **Site:** https://dev.nosotrosonline.com (starts at `/teacher/home`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** yes, with the site test account
- **Changes data:** no
- **Automated test:** [explore-class-home-top-menus-and-user-menu.spec.ts](explore-class-home-top-menus-and-user-menu.spec.ts)
- **Source run:** PROMPT-20261117073024-desktop-js44d (artifacts/prompt-runs/PROMPT-20261117073024-desktop-js44d/report.html), saved 2026-11-17

## Objective

> This is an END-TO-END journey: do every step in order, check each intermediate state, and verify the final outcome where a user would see it. If a step fails, say where the journey broke and report the steps after it as not done. If data was created, do the cleanup steps even when a later check failed.
> Test case TC-06 (navigation, medium priority): Explore class home, top menus and user menu
> Overall objective this case belongs to: As a logged-in teacher on https://dev.nosotrosonline.com, verify the main teacher journeys end to end. (1) Create the class 'QA-AUTO Class' with one book group, confirm it appears under Active Classes with its books on its class home, and open an ebook in it to check pages, page navigation and the Activities panel. (2) Rename the QA-AUTO class, change its theme, hide it and confirm it moves to Archived Classes. (3) Open the Gradebook of 'Spanish Art - 3' and check the week calendar, semester tabs, and student and assignment search. (4) Check Class Data for the semester, the resources library search and filters, and the exams pages. (5) Open Notifications and confirm assignment submissions are listed, then browse Student activity, Messages, How to Videos, the top menus and the user menu read-only. (6) Log out and confirm the login page appears. Passing means every page loads, shows the expected content and controls respond correctly. Only the QA-AUTO class may be changed. Out of scope: hiding, closing, renaming or editing any other class, adding or removing students, sending messages, announcements or notifications, resetting the password, marking notifications as viewed, and load or security testing.
> Start page: /teacher/home
> You start logged in with the test account; no login steps needed.
> Steps:
> 1. Click the 'Upcoming Classes' tab, then 'Archived Classes', then 'Active Classes' and note what each shows.
> 2. Open the 'Spanish Art - 3' class home.
> 3. Click each top menu in turn: CLASSES, EBOOK, 1NFÓRMATE, 1WAYRESOURCES, 1WAYLESSONS, 1WAYSTORY, 1WAYTEACHER, AP, EXAMS.
> 4. For each, open the menu or dropdown and click one visible entry, check that the page loads, then return.
> 5. Click the user menu at the top right (the 'Test Two' name with the dropdown arrow) and read its options without clicking any option that changes settings or the password.
> 6. Close the user menu.
> 7. Click the One Way Education logo.
> Expected results (verify each one and report it as its own check, with evidence):
> - Each dashboard tab becomes active and shows a class list or an empty state.
> - The class home loads with the class name and its books.
> - Each top menu opens and shows entries, and the chosen entry opens a page with visible content and no error page.
> - The user menu opens and lists account options such as the profile and logout.
> - The user menu closes with no setting changed.
> - The logo returns to /teacher/home.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Bug

Found by run PROMPT-20261117073024-desktop-js44d on 2026-11-17:

- **Expected:** Logo returns to /teacher/home  
  **Measured:** URL is https://dev.nosotrosonline.com/teacher/class-view-home

## Steps

1. Click tab "Upcoming Classes"
2. Click tab "Archived Classes"
3. Click tab "Active Classes"
4. Click button "Home" in "Spanish Art - 3 (5wzctvctyq)"
5. Click button "CLASSES"
6. Click tab "Archived Classes"
7. Press Escape
8. Click button "EBOOK"
9. Click menuitem "Silabario One Way Education"
10. Check: "Activities" is visible
11. Check: EBOOK entry opens ebook page
12. Click button "1NFÓRMATE"
13. Click menuitem "1nfórmate lessons"
14. Click button "1WAYRESOURCES"
15. Click button "1WAYLESSONS"
16. Click button "1WAYSTORY"
17. Click menuitem "Story"
18. Click button "1WAYTEACHER"
19. Click menuitem "Graphic Organizers"
20. Click button "AP"
21. Click menuitem "AP Spanish Language and Culture"
22. Check: "AP" is visible
23. Click button "EXAMS"
24. Click menuitem "Standard Based Exam"
25. Check: "Exam" is visible
26. Click button "User menu"
27. Check: User menu lists Profile/User info and Logout
28. Press Escape
29. Click link "One Way Education home"
30. Check: Logo returns to /teacher/home (known bug)
31. Check: User menu closed

## Expected results

- "Activities" is visible
- EBOOK entry opens ebook page
- "AP" is visible
- "Exam" is visible
- User menu lists Profile/User info and Logout
- Logo returns to /teacher/home (known bug: fails until fixed)
- User menu closed

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- Dashboard tabs show lists/empty state
- Class home shows name and books
- Top menus open and chosen entries load pages
