# Nosotros — Data-Leakage Test Report

**Target:** dev.nosotrosonline.com (REST API at `/api`)
**Date:** 2026-11-25
**Scope:** Authenticated data-leakage / broken-object-level-authorization (BOLA / IDOR) on the user-record API.
**Method:** Automated Playwright API tests driven as each role's own token, read-only. No data was modified; nothing was exfiltrated or stored beyond this report.
**Test spec:** `tests/nosotros/data-leak.spec.ts` · **Run with:** `npm run test:leak:nosotros`

---

## Summary

A logged-in **student** (the lowest-privilege role) can read **another user's record** through
`GET /api/users/:id` and receives a `200` with that user's fields. Authorization is not enforced at
the object level: the server checks that the caller is authenticated, but not that the caller is
allowed to see *that specific* record. This is a classic **BOLA / IDOR** data leak.

| | |
|---|---|
| **Severity** | High (confidentiality) |
| **Class** | OWASP API1:2023 — Broken Object Level Authorization |
| **Auth required** | Yes — any valid student account |
| **Secrets leaked** | No password/hash/token on this endpoint |
| **Data leaked** | Cross-user PII/account fields (see below) |
| **Status** | Confirmed live on 2026-11-25 |

---

## Proof of concept

Observed with the suite's test accounts:

```
attacker (student) id : df424abd-cf0d-582e-911c-f3295eef8af6
victim  (teacher) id  : a27b54ba-5edb-58b2-bb83-5efb2432fd67

GET /api/users/<self>    (as student)  -> 200   (expected)
GET /api/users/<victim>  (as student)  -> 200   <-- should be 403
```

Response body leaked to the student:

```json
{
  "id": "a27b54ba-5edb-58b2-bb83-5efb2432fd67",
  "username": "testS2",
  "email": null,
  "role": "teacher",
  "org_id": "ea29cf5e-7cfb-5892-890c-8bdc04962a7e",
  "school_id": "e32978b7-977c-5f57-876e-6d1421964598",
  "start_date": "2026-07-18",
  "grade": null,
  "active": true
}
```

For this particular victim the populated cross-user fields were **`org_id`, `school_id`, `start_date`**.
Other users have **`email`** and **LMS link ids** (`canvas_id`, `schoology_id`, `clever_id`,
`google_id`, `classlink_id`) populated — the same endpoint exposes those to any authenticated student.

**Mitigating factor:** user ids are UUIDv5, not sequential, so an attacker cannot simply count up to
harvest every record. But ids are readily learned from class rosters, submissions, and the student's
own class data, so targeted dereferencing is trivial.

---

## Test cases

The spec asserts both the boundaries that **hold** (positive controls) and the one that **fails**
(the leak), so the suite stays green while keeping the finding tracked until the server is fixed.

| # | Test case | Expected | Actual | Result |
|---|-----------|----------|--------|--------|
| 1 | Unauthenticated read of a user record | 401 | 401 | ✅ boundary holds |
| 2 | Student lists all users (`GET /users?...`) | 403 | 403 | ✅ boundary holds |
| 3 | Student reads **their own** record | 200 | 200 | ✅ expected |
| 4 | **Student reads another (teacher) record** | 403 | **200 + fields** | ⚠️ **leak confirmed** |
| 5 | Leaked record is the real victim (not an echo of self) | victim id | victim id | ⚠️ confirms true cross-user read |
| — | No password/secret field on this path (every case) | none | none | ✅ invariant holds |

All 5 tests pass (4.5s). Case 4 passes by asserting *current insecure behaviour* (`200`) and logging
the finding to `artifacts/nosotros/<date>/BUGS.md`; when the server is corrected to `403`, flip the two
`FLAGGED` assertions to expect `403` and the tests become straight regression guards.

Run output:

```
Running 5 tests using 1 worker
  ok 1 ... unauthenticated read ... rejected (401)
  ok 2 ... student cannot list all users (403)
  ok 3 ... student CAN read their own record (200)
  ok 4 ... FLAGGED: student can read a teacher's record (should be 403)
  ok 5 ... FLAGGED: leaked record is the real victim's record
  5 passed (4.5s)
```

---

## Vulnerability scan — additional findings

A broader OWASP-API-Top-10 scan (`tests/nosotros/api-vuln-scan.spec.ts`, run with
`npm run test:vuln:nosotros`) adds 13 probes. All are read-only or self-reverting. Two surfaced new
issues; the rest confirmed the boundaries hold.

### NEW — CORS reflects any Origin with credentials (High)
`OWASP API8 — Security Misconfiguration.` An authenticated API response to
`Origin: https://evil.example` came back with `Access-Control-Allow-Origin: https://evil.example`
**and** `Access-Control-Allow-Credentials: true`. Any malicious site a signed-in user visits can make
credentialed requests to the API and **read the authenticated responses** in the victim's browser
(their records, class data, etc.) — effectively cross-origin session hijacking.
**Confirmed in-browser:** a headed demo (`npm run test:vuln:nosotros:headed`) parks a real Chromium on
`https://example.com` and, from that foreign origin, reads a nosotros user record — the browser returns
HTTP 200 and the attacker page displays the record. The browser's CORS pre-flight does **not** stop it,
so this is exploitable through the browser, not merely a header-level nit.
**Caveat on real-world reach:** the API authenticates with a Bearer token held in `sessionStorage`
(not an ambient cookie), so a cross-origin page cannot read that token on its own; the live exploit
needs the victim's token to reach the attacker request (e.g. if auth ever moves to cookies, or a token
leaks). The mis-configuration is real and must be fixed regardless.
**Fix:** allow-list the known front-end origin(s); never reflect the request Origin while
`Access-Control-Allow-Credentials: true`.

### NEW — No login rate limiting (Medium, informational)
`OWASP API4 — Unrestricted Resource Consumption.` 10 rapid failed logins (against a non-existent
username, so no real account was locked) never returned `429`. Credential stuffing / brute force is
not throttled at the API layer. **Verify** whether a WAF or account-lockout exists upstream; if not,
add rate limiting and lockout on `/api/auth/login`.

### NEW — View-only Coach can disable users via the API (High)
`OWASP API5 — Broken Function Level Authorization.` The `districtabc` Coach account is **view-only in
the UI** (no toggle, no row actions). But `PUT /api/users/:id {active:false}` as the Coach returns
`200` and **actually disables the account** — confirmed and reverted. The view-only restriction is
enforced only in the front-end; the API enforces nothing. A Coach could disable any in-scope user
(denial of access). **Fix:** enforce the Coach's read-only role server-side on every mutating endpoint.

### NEW — View-only Coach receives plaintext passwords (High)
`OWASP API3 — Excessive Data Exposure` + plaintext credential storage. The user-list API
(`GET /api/users?...role=student`) returns a plaintext `password` field per row to the **view-only
Coach**. This both exposes credentials to a low-trust role and confirms passwords are stored in
recoverable plaintext. **Fix:** hash passwords; never return a password field to any role; remove
"Show password".

### District Admin school-scoping — confirmed secure (good)
A District Admin (`abcAdmin`) reading (`GET /users/:id`) or disabling (`PUT /users/:id`) a user in
**another district** returns `404` — school-scoping is enforced server-side. No finding.

**Headed demo:** `npm run test:da:nosotros:headed` (screenshot: `artifacts/nosotros/da-security-demo.png`).

### Boundaries confirmed secure (no finding)
These probes passed — the server correctly refused:

- BOLA: a student cannot list another user's classes; a teacher cannot read another teacher's classes.
- Mass assignment: a student cannot promote itself to `admin` or move itself to another `org_id` via `PUT`.
- BFLA: a student cannot create a user (`POST /users`).
- Auth: a forged `alg:none` token is rejected; a student token does not unlock the staff user list.
- Misconfig: a malformed body returns a clean 4xx with no stack-trace / SQL / path leak.
- Unauthenticated reads of sensitive endpoints are rejected (401), not 200.
- A SQL-ish search term (`' OR '1'='1`) does not crash the server or leak a DB error.
- An oversized `page_size` (1,000,000) is capped, not fatal.

---

## Auth & session scan — additional findings

`tests/nosotros/api-auth-session.spec.ts` (`npm run test:authsession:nosotros`) — 7 fail-on-vuln gates.

### NEW — Token still valid after logout (Medium)
`OWASP API2 — Broken Authentication.` After `POST /api/auth/logout` returns `200`, the **same token
still reads data** (`GET /api/users/<self>` → `200`). Logout is client-side only; there is no
server-side session invalidation, so a stolen or leaked token stays usable until it expires (~30 min)
even after the user logs out. **Fix:** revoke the token server-side on logout (deny-list, or
short-lived access tokens with rotated refresh tokens). **Headed demo:**
`npm run test:authsession:nosotros:headed` (`artifacts/nosotros/token-survives-logout-strip.png`).

### Auth boundaries confirmed secure (no finding)
- A token with a **tampered `sub`** (claiming another user's id) with the original signature → `401`.
- An **unsigned `alg:none`** token → rejected.
- Access tokens are **short-lived (~30 min)**.
- **No account enumeration**: valid-but-wrong-password and unknown-username both return the same
  `401` / "Incorrect username or password" — the login does not reveal whether a username exists.
- A student hitting a teacher-only activity endpoint is **not served data**.

---

## Stored XSS — tested, not vulnerable (with a defence-in-depth note)

`tests/nosotros/stored-xss-demo.spec.ts` (`npm run test:xss:nosotros` / `:headed`). A book activity was
created via the API with its **name set to an XSS payload** that sets a `window` flag if it executes:
`QAXSS<stamp><img src=x onerror="window.__qaxss='<stamp>'">`. The activities list (book editor) was then
opened and inspected.

- **Result: SAFE.** The name rendered as **escaped text** — the script did not execute and no live
  `<img onerror>` element was injected. The front-end escapes output correctly, so there is **no stored
  XSS** at this render point. The activity is deleted in a `finally` (self-cleaning).
- **Defence-in-depth note:** the **server stores the markup verbatim** — `GET` returns the raw
  `<img onerror=…>` unchanged, so there is **no input sanitisation**. Safety rests entirely on every
  consumer escaping on output. Recommend sanitising/encoding on input as a second layer, and auditing
  any other place the name is rendered (exports, emails, PDFs, admin tools) for the same escaping.

---

## Related findings (already in the suite)

These are documented by the existing API suites (`test:api:nosotros`, `test:contract:nosotros`) and
are referenced here for a complete picture of data-exposure risk.

1. **Assign endpoint accepts a student (200 instead of 403).**
   `POST /api/activities/:id/class-assignments` answers a student `200 "draft saved"`. It does **not**
   actually assign the activity (it stays a draft, never appears on the class), so there is **no
   privilege escalation** — but the wrong status code masks a missing authorization check.

2. **Plaintext password in the admin user-list API.**
   The admin Data Browser list returns a plaintext `password` per user ("Show password" feature).
   Students/teachers never receive it, but a **Coach-type District Admin** (view-only) can still
   reveal users' plaintext passwords. Storing/returning recoverable plaintext passwords is a
   significant exposure independent of the BOLA above.

---

## Remediation

1. **Enforce object-level authorization on `GET /api/users/:id`.** Return `403` (or `404` to avoid
   confirming existence) unless the caller is the record owner, or staff scoped to that user's
   org/school. This is the fix for the leak in this report.
2. **Return `403` from the assign endpoint for non-staff callers** instead of `200 "draft saved"`.
3. **Stop storing/returning recoverable plaintext passwords.** Hash passwords; replace "Show
   password" with a reset-link flow. If a reveal must exist, gate it behind the highest privilege and
   an audit log — not a view-only Coach.
4. **Add an authorization matrix test in CI** (this suite already encodes role × endpoint) so a
   regression is caught before release.

---

## Reproduce

```bash
npm run test:leak:nosotros        # this report's 5 BOLA test cases
npm run test:api:nosotros         # broader auth/authz, logs related findings
npm run test:contract:nosotros    # response-shape / plaintext-password check
# findings are appended to artifacts/nosotros/<date>/BUGS.md
```
