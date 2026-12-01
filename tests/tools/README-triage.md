# Failure triage — name the responsible code

When a run fails, `tests/tools/triage-failures.mjs` reads the Playwright JSON report
(`artifacts/test-results.json`) and, for each failed test, reports:

- the **test** and the **assertion** that failed, with its `file:line`;
- the **responsible app surface** — the endpoint/route and HTTP status it exercises;
- (Tier 2) **candidate source files** from a connected app repo.

No AI, no dependencies, deterministic. It appends to the GitHub Actions run summary and writes
`artifacts/reports/failure-triage.md`.

## Local use

```bash
npm run triage                       # Tier 1 — surface only
npm run triage -- --app-repo=./app-src   # Tier 2 — also list candidate files in ./app-src
```

Tier 2 is **repo-agnostic** — point it at ANY backend/frontend repo. The directory is resolved from,
in order: `--app-repo=DIR`, the `APP_REPO_DIR` env var, or `.triage.json` (`{ "appRepoDir": "./app-src" }`).
It walks the repo (skipping `node_modules`, `.git`, build output, etc.), greps common source files for
the failing route/endpoint terms (longest/most-specific first), and lists the top matches.

## Integrate any repo in CI

The daily workflow will check out and search whatever app repo you configure — set these on the
**test** repo (Settings → Secrets and variables → Actions):

| Kind | Name | Value |
|---|---|---|
| Variable | `APP_REPO` | `owner/name` of the app repo to attribute failures to |
| Variable | `APP_REPO_REF` | branch/tag to check out (optional; default `main`) |
| Secret | `APP_REPO_TOKEN` | a token with **read** access (only if the app repo is private) |

Leave `APP_REPO` unset and the triage runs Tier 1 only (surface, no files). Set it and the next run
lists candidate files from that repo. You can repoint it at a different repo any time by changing
`APP_REPO` — nothing else needs to change.
