# Workflow implementation status

- **Automated now:** Public login smoke tests, credentialed sign-in checks, candidate read-only navigation, role navigation inventory, JSONL inventory report, AI planning and failure summarization (API key required), single-request k6.
- **Not automated:** assessment/media uploads, simulated payment UI, super-admin approvals, verifier approval routing, reviewer submissions, document publication, recruitment submissions/shortlisting/assessment assignment/interview scheduling.
- **Reason:** authenticated pages and selectors have not been inspected with reliable browser interaction, and no verified synthetic record IDs, status semantics, or cleanup paths are available.
- **Next implementation input:** `artifacts/role-mapping/navigation.jsonl`, output of `npm run test:auth`, and DOM/Playwright codegen traces for workflow screens **without credentials or private candidate data**. Once supplied, add locator maps and explicitly asserted transitions by record ID, and run mutation paths against synthetic data only.
- **Caution:** No credential values are included in this package. Do not upload your `.env`, Playwright authentication states, HAR recordings containing cookies, or raw user data.
