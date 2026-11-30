# CI secrets for the daily Nosotros run

The `nosotros-daily.yml` workflow logs in to **dev.nosotrosonline.com** with the same test
accounts as your local `.env`. Those credentials must be added as **repository secrets** (they are
never committed). `SITE_URL` is set by the workflow itself — only the username/password pairs below
are secrets.

## Add them in the GitHub UI
Repo → **Settings → Secrets and variables → Actions → New repository secret**, one per name:

| Secret name | Value (from your local `.env`) |
|---|---|
| `SITE_USERNAME` | teacher username (`SITE_USERNAME`) |
| `SITE_PASSWORD` | teacher password (`SITE_PASSWORD`) |
| `SITE_USERNAME_SUPERADMIN` / `SITE_PASSWORD_SUPERADMIN` | SuperAdmin |
| `SITE_USERNAME_STUDENT` / `SITE_PASSWORD_STUDENT` | student |
| `SITE_USERNAME_TEACHER2` / `SITE_PASSWORD_TEACHER2` | spare teacher |
| `SITE_USERNAME_DISTRICTADMIN` / `SITE_PASSWORD_DISTRICTADMIN` | District Admin (ABC) |
| `SITE_USERNAME_DISTRICTADMINALL` / `SITE_PASSWORD_DISTRICTADMINALL` | District Admin (all) |
| `SITE_USERNAME_PLACEMENTADMIN` / `SITE_PASSWORD_PLACEMENTADMIN` | Placement exam admin |
| `SITE_USERNAME_PARENT` / `SITE_PASSWORD_PARENT` | parent |

## Or add them from the command line (needs the GitHub CLI)
With `gh` installed and authenticated for this repo, from the project folder:

```bash
# Reads each pair out of your local .env and uploads it as a secret.
for k in SITE_USERNAME SITE_PASSWORD \
         SITE_USERNAME_SUPERADMIN SITE_PASSWORD_SUPERADMIN \
         SITE_USERNAME_STUDENT SITE_PASSWORD_STUDENT \
         SITE_USERNAME_TEACHER2 SITE_PASSWORD_TEACHER2 \
         SITE_USERNAME_DISTRICTADMIN SITE_PASSWORD_DISTRICTADMIN \
         SITE_USERNAME_DISTRICTADMINALL SITE_PASSWORD_DISTRICTADMINALL \
         SITE_USERNAME_PLACEMENTADMIN SITE_PASSWORD_PLACEMENTADMIN \
         SITE_USERNAME_PARENT SITE_PASSWORD_PARENT; do
  v=$(grep -E "^$k=" .env | head -1 | cut -d= -f2-)
  [ -n "$v" ] && gh secret set "$k" --body "$v" --repo aanjaneywebnexus-alt/playwrightagent
done
```

## Schedule / scope
- Time: edit the `cron` in `nosotros-daily.yml` (`'0 2 * * *'` = 02:00 UTC = 07:30 IST). Cron is UTC.
- Run on demand: **Actions → Nosotros daily tests → Run workflow**.
- What runs: `test:ci:functional:nosotros` (health/regression) and `test:ci:security:nosotros`
  (fail-on-vuln API checks). Edit those scripts in `package.json` to change the scope.
- The **security** suite stays red while the known findings are unfixed — that's expected; it won't
  fail the whole workflow. The **functional** suite going red means something actually broke.
