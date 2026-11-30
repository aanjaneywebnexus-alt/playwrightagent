# Desktop layout and readability

- **Status:** working test (should always pass)
- **Site:** https://example.com (starts at `/`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** no
- **Changes data:** no
- **Automated test:** [desktop-layout-and-readability.spec.ts](desktop-layout-and-readability.spec.ts)
- **Source run:** PROMPT-20261117125103-desktop-o71pe (artifacts/prompt-runs/PROMPT-20261117125103-desktop-o71pe/report.html), saved 2026-11-17

## Objective

> Test case TC-04 (ui-layout, medium priority): Desktop layout and readability
> Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
> Start page: /
> Steps:
> 1. Open the root path at 1920x1080.
> 2. Inspect the placement and spacing of the icon, text blocks and link.
> 3. Check for horizontal scrolling.
> Expected results (verify each one and report it as its own check, with evidence):
> - The icon, text blocks and 'Learn more' link are centered horizontally.
> - Paragraphs do not overlap and have clear spacing between them.
> - The English paragraph is darker than the translated paragraphs.
> - No horizontal scrollbar appears and no text is cut off.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Go to `/`
2. Check: Learn more link visible

## Expected results

- Learn more link visible
- The page ends on `/`

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- Icon, text and link centered
- Paragraphs don't overlap, clear spacing
- English paragraph darker than translations
- No horizontal scroll, no cut-off text
