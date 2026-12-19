# Spec 069: Two-factor sign-in, magic links and sign-in captcha

Item 4 of `specs/065-handoff-workflow-security-content.md`. Admin UI only: people, sessions and tenants live in the
Admin database, and the CMS API has no part in signing a person in.

## Problem

The docs say two-factor authentication is "not available yet". A password (or a Google account) is the only thing
between an attacker and every environment a person can reach, super admins included. There is no sign-in without a
password, and nothing slows a script that tries passwords or asks for reset emails.

## What is built

Everything uses the authentication library's own plugins (`twoFactor`, `magicLink`, `captcha`); what the library does
not do is added around them and listed under "Added around the library".

### Two-factor

- **Authenticator app (TOTP)**, six digits, 30 seconds. One period either side is accepted (clock skew); nothing
  further.
- **Ten backup codes**, shown once when two-factor is turned on (and when they are made again), each usable once.
  They are **stored hashed** (HMAC-SHA-256 with the auth secret), never in a form that can be read back.
- **Turning it on**: the current password (when the account has one), then a code from the app. Nothing is on until
  a code has been verified.
- **Turning it off** needs a current code (app or backup) and signs out every other session.
- **Lockout**: ten wrong codes in a row lock the account's second factor for 15 minutes (the library's rule).
- A code that was accepted cannot be used again (replay), even inside its 90-second window.
- "Trust this device" is not offered.

### Policy: optional, and enforceable

- Anyone can turn two-factor on for their own account (**Profile → Security**).
- An **Owner** (or a super admin) can **require it for a tenant** (`Tenant.requireTwoFactor`, **Settings → Team**).
- It is **always required for super admins**.
- **Enforcement is on entry to a tenant, whatever the sign-in method** (password, Google, magic link):
  - A person **with** two-factor: every session must have passed the second factor before it reaches anything but
    the second-factor page. This is per session (`Session.twoFactorVerifiedAt`), so a Google or magic-link sign-in
    is followed by the code.
  - A person **without** it who enters a tenant that requires it (choosing the tenant, or any request that carries
    it: its id or slug in the path, one of its environments in `X-Loomwork-Environment` or `/open/…`, or the
    session's active tenant) is sent to enrolment and sees nothing of that tenant first. A super admin without it
    is sent to enrolment from everywhere.
  - **The tenant the session is in always counts**, together with whatever the request names: a request cannot be
    trusted to name the tenant it will really be served from (a made-up environment header named nothing and
    used to switch the rule off). Someone asked to enrol because of the tenant they are in switches to another.
  - **Until a session has given its code it can do nothing else with the account** through the auth endpoints:
    no new backup codes (that would be a second factor of one's own making), no list of sessions, no changes.
- **Which session**: the one the auth library itself accepts for the request's headers, read from the database
  without the library's cookie cache. (Reading the cookie any other way let a request show one session to the
  check and another to the page, by sending two cookies.)
- **Where it is enforced**: in the middleware, for every page and every `/api/` route (pages are redirected; API
  calls get `403` with `code: "TWO_FACTOR_REQUIRED"` and `action: "verify" | "enrol"`), and again in the places a
  tenant is entered without its id in the address: the tenant switch, the CMS, forms and commerce proxies, a
  direct link (`/open/…`) and the designer's reviewer check (environment in the body). The rule
  itself is one function (`src/lib/two-factor/standing.ts`).
- **A session that has ended is signed out at once.** The auth library keeps a signed copy of a session in a
  cookie for five minutes and would go on accepting it after the session row is gone. The middleware's look-up
  is of the row: a cookie with no live session gets the sign-in page (API calls `401` `SESSION_ENDED`). This is
  what makes "ends every other session" true for a reset and for turning two-factor off, and it does the same
  for an ordinary sign-out elsewhere. (Found by the fresh-install proof.)
- **The demo visitor** cannot enrol and is exempt (read-only, shared account).
- **Decision (agent): a switch for local installs.** `REQUIRE_SUPER_ADMIN_TWO_FACTOR=false` lifts the rule for
  super admins, and is honoured **only together with `ALLOW_INSECURE_DEFAULT_SECRETS=true`**, the existing mark of
  a local install. The root compose file sets it with the other local defaults, so `docker compose up` still ends
  at a working sign-in, and the bootstrap output says so. Everywhere else a super admin enrols at the first
  sign-in. Tenant policy and a person's own two-factor are never switched off by it.
- **Decision (agent):** the middleware reads the session from the database on every request (one query, by the
  session token's index). The Admin UI is not a high-traffic service, and a cached answer would let a session
  through for as long as the cache lives after two-factor was required or reset.

### Recovery

- A backup code signs in when the app is not at hand.
- A **super admin can reset** someone's two-factor: it is turned off, **all** of that person's sessions end, they
  are emailed, and the reset is in the audit log. A super admin cannot reset their own this way.
- After a reset, a person a tenant requires it of enrols again at the next sign-in.

### Magic links

- **Email me a sign-in link** on the sign-in page. The link works for **15 minutes**, **once**, and is stored hashed.
- The answer and its timing are **the same whether or not the address has an account**: the email is sent without
  waiting, and to nobody when there is no active account.
- It **never creates an account** (`ADMIN_SIGNUP=invite` still holds, and `open` does not change this).
- A person with two-factor is asked for the code after the link.
- Not sent to an account whose address was never confirmed: the library takes a link as the proof of the address
  and removes the password that was set before it.
- Known limit: the link is a GET. A mail scanner that opens links uses it up (and signs nobody in that matters);
  the person asks for another.
- Not offered when email is not configured. The demo visitor's address cannot ask for one.

### Captcha

- On sign-in, the magic-link request, forgot-password and register.
- Provider by configuration: `AUTH_CAPTCHA_PROVIDER` (`turnstile`, `recaptcha`, `hcaptcha`),
  `AUTH_CAPTCHA_SECRET_KEY`, `AUTH_CAPTCHA_SITE_KEY`. **Off when not all three are set**: local installs keep
  working. The site key is read on the server at run time and handed to the page (it is not compiled into the image).
- A request without a valid captcha answer is refused before anything else happens (`400`/`403` from the library).
- Calls made inside the server (the bootstrap, provisioning scripts) are not asked for a captcha. A script that
  signs up over HTTP (`pnpm --filter admin admin:create`) is: run it before the captcha is configured.
- **Decision (agent):** the library's verifier is used for all three providers. The forms module's verifier is in
  the CMS API, speaks one provider, and the Admin UI must not depend on the API being reachable to sign someone in.
  The settings are the Admin UI's own (`AUTH_CAPTCHA_*`), separate from the forms' `TURNSTILE_SECRET_KEY`.
- The content security policy allows the three providers' script and frame hosts (it is fixed at build time).

### Rate limits

Every step answers `429` past its limit, counted **per IP address and per account** (the address typed, or the
signed-in person), in memory in the Admin UI process:

| Step | Per IP | Per account |
|---|---|---|
| Password sign-in | 20 / 10 min | 10 / 10 min |
| Magic-link request | 10 / 10 min | 5 / 10 min |
| Magic-link use | 20 / 10 min | - |
| Forgot password | 10 / 10 min | 5 / 10 min |
| Register | 10 / 10 min | 5 / 10 min |
| Second factor (code, backup code) | 20 / 10 min | 10 / 10 min (the person, never an address from the body), then the lockout |
| Turning on, new backup codes | 20 / 10 min | 10 / 10 min |
| Turning off | - | the lockout after ten wrong codes |

The library adds its own burst limits per IP (three sign-ins, and three code checks, in ten seconds).

**Decision (agent): limits per account can be used against the account.** Someone who knows an address can keep its
password sign-in, sign-in links and password reset at 429 by trying about twice a minute. That is the price of
limiting guesses per account; the captcha makes it expensive, and Google sign-in is not affected. Documented.

**Decision (agent):** counts are per process, like the demo visitor's sign-in limit today. The Admin UI runs as one
instance in every template; an installation that runs several should put a shared limiter in front.

## Added around the library

| Need | How |
|---|---|
| Backup codes stored hashed | The library stores them encrypted (readable with the secret). Its custom storage hooks store HMACs instead, and the code a person types is replaced by its HMAC before the library compares |
| Replay of an accepted code | A row per accepted code (`TwoFactorUsedCode`, user + HMAC of the code, unique), claimed before the library verifies; rows older than five minutes are deleted |
| Second factor after Google or a magic link | The library asks only after a password sign-in. `Session.twoFactorVerifiedAt` is set when a code is accepted, and the standing rule sends any other session of a person with two-factor to the code page |
| Turning off needs the current factor | The library asks for the password. Its route is closed; `POST /api/two-factor/disable` verifies a code first |
| Per-account rate limits | The library counts per IP |
| The same timing for unknown addresses | The email is sent without waiting |

## Data

Admin database, additive migration:

- `User.twoFactorEnabled` (boolean, default false).
- `TwoFactor` (the library's table: secret (encrypted), backup codes (hashed), verified, failed count, locked until).
- `TwoFactorUsedCode` (user, code HMAC, time).
- `Session.twoFactorVerifiedAt`.
- `Tenant.requireTwoFactor` (boolean, default false).

Backups: none of this is in a backup or an export. They hold an environment's content; people, their secrets and
codes, and a tenant's sign-in policy belong to the installation (as audit retention does).

## Audit

`auth.two_factor.enabled`, `.disabled`, `.verified`, `.failed`, `.backup_code_used`, `.backup_codes_regenerated`,
`.reset` (by a super admin, with the target), `auth.magic_link.requested` (the address, never whether it exists),
`auth.magic_link.used`, `auth.sign_in.rate_limited`, `tenant.two_factor.required_changed`. No code, secret or link
is ever in an entry.

## API coverage

This item has no content-API surface: a write key identifies an environment, not a person, and is not subject to a
person's second factor. Everything is reachable over HTTP on the Admin UI, with a session:

| Capability | Route (Admin UI) |
|---|---|
| Start turning on, confirm with a code, new backup codes | `POST /api/auth/two-factor/enable`, `/verify-totp`, `/generate-backup-codes` |
| Give the second factor after sign-in | `POST /api/auth/two-factor/verify-totp`, `/verify-backup-code` |
| Turn off (needs a code) | `POST /api/two-factor/disable` |
| Own status: on or off, required or not, backup codes left | `GET /api/two-factor` |
| Require it for a tenant; read the policy | `PUT`, `GET /api/tenants/{id}/two-factor` |
| Reset someone's two-factor (super admin) | `POST /api/admin/users/{id}/two-factor/reset` |
| Ask for a sign-in link; use it | `POST /api/auth/sign-in/magic-link`, `GET /api/auth/magic-link/verify` |
| Which captcha, if any, the sign-in pages need | `GET /api/auth-config` |

## Independent review

A separate agent that did not write the code read the whole change and the library around it (19 December). Its
verdict was "not ready": the code checks themselves were sound, the gate was not.

| # | Severity | Finding | Outcome |
|---|---|---|---|
| 1 | Critical | The middleware and the library read different session cookies (duplicates, the `__Secure-` name), and the gate did not check the signature: a request could show a passing session to the gate and be served as another | Fixed: the gate uses the session the library accepts for the headers, from the database. Tests with duplicate and second-name cookies |
| 2 | High | A session that owed its code could make new backup codes (and so verify itself), list the person's sessions with their tokens, end them, change the account | Fixed: such a session may only give the code, read itself, sign out or sign in afresh |
| 3 | High | An environment header, even a made-up one, switched off the check of the session's own tenant | Fixed: the session's tenant always counts; a name that is nothing names nothing |
| 4 | Medium | A tenant id written with percent-escapes was not recognised in the address; `/open/…` entered a tenant without the entry check | Fixed: segments are decoded; the entry check is in `/open/` |
| 5 | Medium | The designer's reviewer check takes the environment in the body; pages read the tenant of the person's newest session, not of this one | Fixed: entry check in the route; pages read this session's selection |
| 6 | Medium | The per-account counter of a second-factor step could be chosen by the caller (an `email` in the body) | Fixed. The first forwarded address as the IP, and the limiter's map, are as before this change: recorded as an open question |
| 7 | Medium | Limits per account lock a victim out | Accepted and documented (decision above) |
| 8 | Medium | A sign-in link to an account with an unconfirmed address makes the library delete its password | Fixed: no link is sent to such an account. The scanner case is documented |
| 9 | Low-medium | `callbackUrl` with a tab or a backslash left the site after the code | Fixed in `safeCallbackUrl` (used by sign-in too) |
| 10 | Low | Docs: link tokens are a plain hash, not keyed; no rate limit on turning off; the captcha exemption is for in-process calls | Fixed in the text |
| 11 | Low | A correct password of someone with two-factor was audited as a sign-in; the hook returned the whole context; a code is claimed before it is checked; password-less enrolment with a stolen session; audit volume from link requests | First two fixed. The rest accepted: a claimed code costs the person thirty seconds; a stolen session of an account without two-factor can already do everything; requests are rate-limited |

Found by the tests before the review, and fixed: the code page was behind the session check (browser test); a
deleted session kept working for five minutes through the library's cookie cache (fresh-install proof).

## Not in this spec

- Passkeys, SMS or email codes as a second factor.
- "Trust this device".
- Two-factor for site visitors (members-only content is spec 073) or for API keys.
- A shared store for rate limits across several Admin UI instances.

## Acceptance

- [x] Enrolment: nothing is on until a code is verified; backup codes are shown once and stored hashed
- [x] Wrong codes, a replayed code, the skew window (one period either side, not two), lockout after ten
- [x] A backup code works once
- [x] Sessions from Google and from a magic link are asked for the code; a password sign-in too
- [x] Enforcement for a requiring tenant: on tenant switch, by direct URL, by `/api/tenants/{id}/…`, by the CMS and forms proxies, by `X-Loomwork-Environment`; other tenants stay reachable
- [x] Super admins always (and the local switch only with the insecure-defaults mark)
- [x] The demo visitor: exempt, cannot enrol
- [x] Turning off needs a code and ends other sessions; a super admin's reset ends all sessions, emails the person and is audited
- [x] Authorization matrix for the policy and reset routes on the shared fixture
- [x] Magic link: single use, expiry, no account created, same answer and timing for unknown addresses, followed by the code
- [x] Captcha: refused without an answer when configured; off when not; bootstrap exempt
- [x] Rate limits per IP and per account answer 429
- [x] Audit entries carry no code, secret or link
- [x] Admin UI: the code page, enrolment with a QR code, Profile → Security, the tenant switch, the super admin's reset
- [x] Playwright: turn on, sign out, sign in with a code; a required tenant sends to enrolment
- [x] Docs (`team-roles.md`, `security.md`), CHANGELOG, CLAUDE.md, environment examples
- [x] Fresh-install proof
- [x] Independent review
