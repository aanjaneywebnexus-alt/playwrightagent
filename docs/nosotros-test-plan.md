# Nosotros (dev.nosotrosonline.com): proposed test cases

Explored on 2026-11-20 with the SuperAdmin and teacher accounts. All 49 SuperAdmin menu pages were
opened read-only (nothing was saved, submitted or deleted).

**How to use this list:** mark each row in the **Approve?** column (Yes / No / Later). Nothing is
built until it is approved.

**Type:** *Read-only* tests change nothing on the site. *Changes data* tests create their own
`QA-AUTO` records and delete them afterwards; real districts, users and content are only read.

## Already covered

| Test file | What it checks |
|---|---|
| `tests/nosotros/superadmin-home-data-browser.spec.ts` | SuperAdmin Home dashboard and Data Browser (districts, schools, teachers, classes, students); creates and deactivates a QA-AUTO district |
| `tests/nosotros/teacher.spec.ts` | Teacher home, class view, ebook, gradebook; creates a QA-AUTO class, edits it, adds a student who then logs in |
| `tests/nosotros/book-assignment.spec.ts` | Book assignment builder in Anécdotas 1: all 15 question types with 2 sub-questions each, rearranging, save, reopen, edit, hide, save, reopen |

## Built (approved 2026-11-20: Batches A and B; Batch C skipped for now)

| Test file | Covers | Type |
|---|---|---|
| `tests/nosotros/superadmin-pages.spec.ts` (21 tests) | #10 exams, #11 grammar drills, #13 videos, #15 standards, #16 report downloads, #17 usage export, #19 inappropriate-word logs and lists, #20 Maya, #21 integrations | Read-only |
| `tests/nosotros/teacher-pages.spec.ts` (10 tests) | #24 every page in the class's top menu opens with content | Read-only |
| `tests/nosotros/superadmin-content.spec.ts` (7 tests) | Add → edit → delete: #12 Quotes, Pages, Audio, Image gallery; #19 Inappropriate words; #3 Book Grouping; #8 Rubrics (create + hide; rubrics can't be deleted) | Changes data (QA-AUTO records, removed again) |
| `tests/nosotros/helpers.ts` | Shared login, highlighted failure screenshots, bug logging, download checks | — |

Not built yet (complex forms; part of Batch C or later): #1 books, #2 AI Activity, #4 units, #5 AP, #6 stories, #7 graphic organizers / sentence starters, #9 exams setup, #11 adding grammar drill questions, #14 What's New (no add button found), Avatars (no add button), #18 support tickets, #22, #23, #25.

Run all Nosotros tests: `npm run test:nosotros`. Each run also saves a zipped HTML report in `artifacts/reports/`.

## Bugs found so far

| Bug | How often |
|---|---|
| Saving an edited assignment loses questions: 17 questions before saving, 14 after reopening (Audio-Recording with a hidden sub-question, True And False, and a newly added Match Making question disappeared with their texts and audio) | 2 of 2 runs |
| Match Making with "Image & Audio" answers: uploading another file about 1 second after an audio upload removes that audio | 5 of 7 runs |

Details: `artifacts/nosotros/<date>/BUGS.md` and the highlighted `BUG-*.png` screenshots.

## SuperAdmin: content management

| # | Area | Possible tests | Type | Approve? |
|---|---|---|---|---|
| 1 | Book Listing / Add Books | Search, Active/Inactive tabs, sorting; create a QA-AUTO book (optional PDF), edit, clone, deactivate | Changes data | |
| 2 | Book editor, other activity types | Same save-and-reopen check as the assignment builder, for **AI Activity**; Quick Links; page navigation; page image upload | Changes data | |
| 3 | Book Grouping | Add a group, edit, drag to reorder, delete | Changes data | |
| 4 | Edit Infórmate / Balcón cultural / Conectándome / Comunidad | Add a unit, edit, reorder, delete | Changes data | |
| 5 | Edit AP | Active/Inactive tabs; add an AP section, edit cover, hide/show, reorder | Changes data | |
| 6 | Edit Story | Search; add a story, edit, delete | Changes data | |
| 7 | Graphic Organizers / Sentence Starter | Add a template, preview, edit, delete | Changes data | |
| 8 | Create Rubrics | Create a rubric with criteria, preview, hide/show | Changes data | |
| 9 | Exams | Sessions (add/edit), Heritage vs Non-heritage, exam levels, add an exam | Changes data | |
| 10 | Placement Exams / Progress Monitoring Exams | Tabs and counts (Published + Draft = All), search, sort; create a draft exam, archive it | Read-only + changes data | |
| 11 | Grammar Drills | Active / Unverified / Draft counts, search; add a question, then delete it | Read-only + changes data | |
| 12 | Quotes, Pages, Audio, Image gallery, Avatars | Add, edit, delete one each; search; play audio; drag avatars to reorder | Changes data | |
| 13 | Videos (Welcome, Fun Teacher/Student, Demo, 1WayTeacher, How To, 1Game) | Each list loads and plays; add/edit a video; reorder | Read-only + changes data | |
| 14 | What's New | Search, date filter; add/edit/delete an entry | Changes data | |

## SuperAdmin: reports and monitoring

| # | Area | Possible tests | Type | Approve? |
|---|---|---|---|---|
| 15 | Standards Manager / Standard Dashboard | Standards per framework and grade; dashboard for a selected book | Read-only ("Import with AI" would add data) | |
| 16 | Overall Report / Proficiency Exams | Tabs load; **Download** produces a real file | Read-only | |
| 17 | Usage | Date range, teacher/student filter, search; **Export** downloads a file | Read-only | |
| 18 | Support tickets | Search, open details; add a note, archive a test ticket | Read-only + changes data | |
| 19 | Inappropriate (Words, Vocab cognates, Logs) | Counts add up, search, date filter; add a word, then delete it | Read-only + changes data | |
| 20 | Maya Activity | Levels show, preview opens | Read-only | |
| 21 | Integrations | Each provider tab loads; Login Attempts / Live Users / User Search work | Read-only | |

## Teacher, and SuperAdmin ↔ teacher ↔ student

| # | Possible tests | Type | Approve? |
|---|---|---|---|
| 22 | A book assignment made by SuperAdmin shows up for the teacher in the ebook, with the same questions | Changes data | |
| 23 | The teacher assigns it to the QA-AUTO class; the test student sees it and submits answers; the teacher grades it in the Gradebook | Changes data | |
| 24 | Teacher menus 1WAYSTORY, 1WAYLESSONS, 1WAYRESOURCES, AP and EXAMS open and play content | Read-only | |
| 25 | Messages and Notifications: the teacher sends a message to the QA-AUTO student | Changes data | |

## Not testable, or only partly

- **External logins and syncing** (Schoology, ClassLink, Clever, Canvas, Google): need real accounts on those services; only the pages can be checked.
- **AI features** (AI Activity, Add Question with AI, Import Standards with AI, Generate Synonyms): can check that something comes back, not its exact content, because it changes every time.
- **Student and District Admin views:** only SuperAdmin and teacher logins are available. The QA-AUTO student created by the teacher tests could be used, if approved.
- **Video and audio playback:** can check playback starts, not what it looks or sounds like.

## Suggested order

1. **#2** AI Activity save-and-reopen (the same check already found a data-loss bug in assignments)
2. **#22–23** the full SuperAdmin → teacher → student path
3. **#16–17** downloads and exports really produce files
4. **#10–11** quick list and count checks
