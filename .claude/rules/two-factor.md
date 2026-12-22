---
paths:
  - "admin/src/lib/two-factor/**"
  - "admin/src/lib/auth.ts"
  - "admin/src/app/**/two-factor/**"
  - "admin/src/app/api/**"
  - "admin/tests/**/two-factor/**"
---

# Two-factor sign-in, sign-in links, captcha (spec 069)

Admin UI only. The auth library's `twoFactor`, `magicLink` and `captcha` plugins, configured in
`admin/src/lib/two-factor/plugins.ts`; what the library does not do is in `security.ts` (called from the auth hooks).

- **The rule** is one function, `twoFactorStanding` (`standing.ts`): a person with two-factor owes the code on
  every session (`Session.twoFactorVerifiedAt`); a person without it must enrol when they are a super admin or
  the request carries a tenant with `Tenant.requireTwoFactor`. The demo visitor is exempt.
- **Enforced in the middleware** (`gate.ts` `gateRequest`, Node runtime, one session query per request): pages
  redirect to `/two-factor` or `/two-factor/setup`, API calls get 403 `TWO_FACTOR_REQUIRED`. Checked again where
  a tenant is entered without its id in the address (`tenantEntryResponse` in the tenant switch and the three
  API proxies). The same look-up signs out a cookie whose session row is gone (401 `SESSION_ENDED`): the
  library's five-minute cookie cache would otherwise keep a deleted session alive. **A new route that enters a tenant some other way must call it.** `standingExempt` lists the
  paths that stay open: keep it short.
- **Added around the library**: backup codes are stored as HMACs (`codes.ts`; the typed code is hashed before the
  library compares), an accepted authenticator code cannot be used again (`TwoFactorUsedCode`), a session from
  Google or a sign-in link gets the same lock after ten wrong codes, per-IP and per-account rate limits
  (`AUTH_LIMITS`, in memory), and the library's own turn-off, emailed codes and trusted devices are closed
  (`CLOSED_PATHS`). Turning off is `POST /api/two-factor/disable` and needs a current code.
- **Sign-in links** never create an account (`disableSignUp`), and the email is sent in the background so that
  the answer takes the same time for an unknown address.
- **Local switches**, each honoured only with `ALLOW_INSECURE_DEFAULT_SECRETS=true`:
  `REQUIRE_SUPER_ADMIN_TWO_FACTOR=false` (root compose sets it) and `AUTH_RATE_LIMITS=off` (the e2e stack).
- **Tests** run the real library on an in-memory database: `admin/tests/helpers/test-auth.ts`,
  `tests/unit/two-factor/sign-in.test.ts`. A library upgrade that changes how backup codes are compared or how a
  hook changes the body shows up there.
