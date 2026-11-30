# Learn more link is visible and navigates

- **Status:** working test (should always pass)
- **Site:** https://example.com (starts at `/`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** no
- **Changes data:** no
- **Automated test:** [learn-more-link-is-visible-and-navigates.spec.ts](learn-more-link-is-visible-and-navigates.spec.ts)
- **Source run:** PROMPT-20261117125014-desktop-sqqy5 (artifacts/prompt-runs/PROMPT-20261117125014-desktop-sqqy5/report.html), saved 2026-11-17

## Objective

> Test case TC-02 (navigation, high priority): Learn more link is visible and navigates
> Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
> Start page: /
> Steps:
> 1. Open the root path of the site.
> 2. Locate the 'Learn more' link below the notice text.
> 3. Click the 'Learn more' link.
> Expected results (verify each one and report it as its own check, with evidence):
> - The 'Learn more' link is visible and styled as a link (underlined).
> - After clicking, the browser navigates to a different page (the URL changes from https://example.com/).
> - The destination page loads and shows content instead of an error page.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Go to `/`
2. Click link "Learn more"
3. Check: URL changed to different page
4. Check: Destination shows content

## Expected results

- URL changed to different page
- Destination shows content
- The page ends on `/help/example-domains`

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- Learn more link visible and underlined
