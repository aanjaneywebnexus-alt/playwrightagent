# Landing page loads with correct title and main notice

- **Status:** working test (should always pass)
- **Site:** https://example.com (starts at `/`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** no
- **Changes data:** no
- **Automated test:** [landing-page-loads-with-correct-title-and-main.spec.ts](landing-page-loads-with-correct-title-and-main.spec.ts)
- **Source run:** PROMPT-20261117124939-desktop-lekln (artifacts/prompt-runs/PROMPT-20261117124939-desktop-lekln/report.html), saved 2026-11-17

## Objective

> Test case TC-01 (functional, high priority): Landing page loads with correct title and main notice
> Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
> Start page: /
> Steps:
> 1. Open the root path of the site.
> 2. Observe the browser tab title and the visible page content.
> Expected results (verify each one and report it as its own check, with evidence):
> - The page loads with HTTP success and the URL stays at https://example.com/.
> - The tab title is 'Example Domain'.
> - The English text 'This domain is for use in documentation examples without needing permission. This is not a service; avoid relying on it for testing and monitoring purposes.' is visible.
> - The book icon is displayed above the text.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Go to `/`
2. Check: URL stays at root
3. Check: English notice visible

## Expected results

- URL stays at root
- English notice visible
- The page ends on `/`

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- Book icon displayed above text
- Tab title is 'Example Domain'
- HTTP success
- Layout
