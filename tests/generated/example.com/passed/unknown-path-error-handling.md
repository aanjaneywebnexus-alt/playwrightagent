# Unknown path error handling

- **Status:** working test (should always pass)
- **Site:** https://example.com (starts at `/this-page-does-not-exist`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** no
- **Changes data:** no
- **Automated test:** [unknown-path-error-handling.spec.ts](unknown-path-error-handling.spec.ts)
- **Source run:** PROMPT-20261117125125-desktop-3nh2t (artifacts/prompt-runs/PROMPT-20261117125125-desktop-3nh2t/report.html), saved 2026-11-17

## Objective

> Test case TC-05 (error-handling, low priority): Unknown path error handling
> Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
> Start page: /this-page-does-not-exist
> Steps:
> 1. Open the path /this-page-does-not-exist directly.
> 2. Observe the response page.
> Expected results (verify each one and report it as its own check, with evidence):
> - The page does not show a blank screen or a browser-level connection error.
> - A readable response is shown, either a not-found message or the standard notice page.
> - If the page shows an error, it is a clear message such as 'Not Found' or a 404 indication.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Go to `/this-page-does-not-exist`
2. Check: Readable notice shown

## Expected results

- Readable notice shown
- The page ends on `/this-page-does-not-exist`

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- No blank screen or connection error
- Clear error message if error
