# Notifications list assignment submissions, plus Student activity, Messages and How to Videos (read-only)

- **Status:** working test (should always pass)
- **Site:** https://dev.nosotrosonline.com (starts at `/teacher/home`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** yes, with the site test account
- **Changes data:** no
- **Automated test:** [notifications-list-assignment-submissions-plus-student-activity-messages.spec.ts](notifications-list-assignment-submissions-plus-student-activity-messages.spec.ts)
- **Source run:** PROMPT-20261117072819-desktop-bzatp (artifacts/prompt-runs/PROMPT-20261117072819-desktop-bzatp/report.html), saved 2026-11-17

## Objective

> This is an END-TO-END journey: do every step in order, check each intermediate state, and verify the final outcome where a user would see it. If a step fails, say where the journey broke and report the steps after it as not done. If data was created, do the cleanup steps even when a later check failed.
> Test case TC-05 (content, high priority): Notifications list assignment submissions, plus Student activity, Messages and How to Videos (read-only)
> Overall objective this case belongs to: As a logged-in teacher on https://dev.nosotrosonline.com, verify the main teacher journeys end to end. (1) Create the class 'QA-AUTO Class' with one book group, confirm it appears under Active Classes with its books on its class home, and open an ebook in it to check pages, page navigation and the Activities panel. (2) Rename the QA-AUTO class, change its theme, hide it and confirm it moves to Archived Classes. (3) Open the Gradebook of 'Spanish Art - 3' and check the week calendar, semester tabs, and student and assignment search. (4) Check Class Data for the semester, the resources library search and filters, and the exams pages. (5) Open Notifications and confirm assignment submissions are listed, then browse Student activity, Messages, How to Videos, the top menus and the user menu read-only. (6) Log out and confirm the login page appears. Passing means every page loads, shows the expected content and controls respond correctly. Only the QA-AUTO class may be changed. Out of scope: hiding, closing, renaming or editing any other class, adding or removing students, sending messages, announcements or notifications, resetting the password, marking notifications as viewed, and load or security testing.
> Start page: /teacher/home
> You start logged in with the test account; no login steps needed.
> Steps:
> 1. Click the notifications (bell) icon in the header, or open 'Notifications' from the menu.
> 2. Scan the list for entries about assignment submissions and note their student, assignment and date.
> 3. Scroll the list and use any filter or tab without clicking 'mark as viewed' or 'mark all as read'.
> 4. Open the 'Student activity' page from the menu.
> 5. Check that its list or table loads and use any search or date filter it offers.
> 6. Open 'Messages' and check that the inbox or conversation list loads.
> 7. Open an existing conversation to read it, but do not type or send anything.
> 8. Open 'How to Videos' and click the first video's thumbnail or title to check it opens or plays.
> 9. Return to the teacher home page.
> Expected results (verify each one and report it as its own check, with evidence):
> - The Notifications page or panel opens with entries listed.
> - At least one entry describes an assignment submission with a student and assignment name, if any exist; otherwise a clear empty state shows.
> - No notification status changed to viewed or read.
> - Student activity loads rows or a clear empty state, and any filter updates the list.
> - Messages loads the conversation list and the opened conversation displays its messages.
> - No message was sent.
> - How to Videos shows a list of videos and the selected video opens or plays.
> - Navigation returns to /teacher/home without error.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Go to `/teacher/notifications`
2. Click button "Home" in "Spanish Art - 3 (5wzctvctyq)"
3. Click button "Notifications"
4. Check: Notifications dialog lists assignment submissions
5. Click button "Close notifications"
6. Click button "Student activity"
7. Check: Student activity shows rows (replayed with any number in place of the live-data number)
8. Press Escape
9. Click button "Messages"
10. Click button "123 Student"
11. Click button "cpradip xStudent 1"
12. Check: Opened conversation displays message "hy"
13. Click button "CLASSES"
14. Click button "Home" in "Spanish Art - 3 (5wzctvctyq)"
15. Click button "How to Videos & PD's"
16. Click button "Un Día en la Escuela"
17. Check: Video player dialog opens
18. Press Escape
19. Go to `/teacher/home`
20. Check: Returned to teacher home

## Expected results

- Notifications dialog lists assignment submissions
- Student activity shows rows (replayed with any number in place of the live-data number)
- Opened conversation displays message "hy"
- Video player dialog opens
- Returned to teacher home
- The page ends on `/teacher/home`

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- No notification marked viewed
- No message sent
- Student activity filter
