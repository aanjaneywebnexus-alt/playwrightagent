# Multilingual notice content is all present

- **Status:** working test (should always pass)
- **Site:** https://example.com (starts at `/`)
- **Device:** Desktop (1920x1080)
- **Starts logged in:** no
- **Changes data:** no
- **Automated test:** [multilingual-notice-content-is-all-present.spec.ts](multilingual-notice-content-is-all-present.spec.ts)
- **Source run:** PROMPT-20261117125039-desktop-3pwm0 (artifacts/prompt-runs/PROMPT-20261117125039-desktop-3pwm0/report.html), saved 2026-11-17

## Objective

> Test case TC-03 (content, medium priority): Multilingual notice content is all present
> Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
> Start page: /
> Steps:
> 1. Open the root path of the site.
> 2. Scroll through the notice paragraphs and read each language block.
> Expected results (verify each one and report it as its own check, with evidence):
> - An Arabic paragraph is visible.
> - A Chinese paragraph beginning '该域名仅用于文档示例' is visible.
> - A French paragraph beginning 'L'usage de ce domaine' is visible.
> - A Russian paragraph beginning 'Данный домен предназначен' is visible.
> - A Spanish paragraph beginning 'Este dominio está destinado' is visible.
> - Non-Latin characters render as readable text, with no placeholder boxes.
> If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.

## Steps

1. Go to `/`
2. Check: Arabic
3. Check: Chinese
4. Check: French
5. Check: Russian
6. Check: Spanish

## Expected results

- Arabic
- Chinese
- French
- Russian
- Spanish
- The page ends on `/`

## Not checked by the automated test

The AI judged these during the run, but there is no code to replay them. Check them by hand, or reword the prompt as "check that ..." so they are measured.

- Non-Latin characters render readably, no placeholder boxes
