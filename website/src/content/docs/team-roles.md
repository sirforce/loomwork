---
title: Team, roles and the demo visitor
nav: Team and roles
description: Invite people, give them a role per tenant or per environment, understand what each role can do, and run a read-only demo login safely.
updated: 2026-12-19
---

People sign in to the Admin UI and work in tenants. Each member has a role in the tenant, and can have a different
role in any environment. Sites and scripts don't use people's accounts; they use [API keys](/docs/environments-keys/).

## Roles

| Role | In short |
|---|---|
| Owner | Everything, including creating environments, choosing how long audit entries are kept, and requiring two-factor sign-in for the tenant |
| Admin | Members, API keys, webhooks, hooks, backups, export and import, content types and schemas, commerce settings, SEO settings, theme and the audit log |
| Editor | Create, edit and publish content; build and publish forms; work form responses and orders; redirects, banners and social links |
| Viewer | Read content, forms, responses, reports and orders |

Roles are ordered (Viewer < Editor < Admin < Owner); each can do everything the roles below it can.

The Admin UI enforces this table on every request it makes for you, including the content, forms and commerce
proxies, and hides the settings your role can't change. API keys are not people: a write key can do everything an Admin can in
its environment.

| Task | Viewer | Editor | Admin | Owner |
|---|:-:|:-:|:-:|:-:|
| Read pages, posts, collections and media | ✓ | ✓ | ✓ | ✓ |
| Create, edit, publish and delete content; upload media | | ✓ | ✓ | ✓ |
| Read form responses and reports, and export them | ✓ | ✓ | ✓ | ✓ |
| Build, publish and close forms; change responses, add notes | | ✓ | ✓ | ✓ |
| Turn two-factor sign-in on or off for their own account; sign in with an emailed link | ✓ | ✓ | ✓ | ✓ |
| Decide a form review: **only the reviewers the step names**, who must hold this role or above ([Forms → Who can decide](/docs/forms/#who-can-decide)) | | ✓ | ✓ | ✓ |
| Change the steps of a form pipeline that has a review step; run a response's pipeline again while a review waits, or from part way past one | | | ✓ | ✓ |
| Delete a form | | | ✓ | ✓ |
| Read orders | ✓ | ✓ | ✓ | ✓ |
| Set fulfilment status and order notes | | ✓ | ✓ | ✓ |
| Commerce settings and provider credentials | | | ✓ | ✓ |
| See review workflows, items in review, bulk operations, and preview links with their views (not their addresses) | ✓ | ✓ | ✓ | ✓ |
| Open a team preview link (`login_required`) of the environment | ✓ | ✓ | ✓ | ✓ |
| Send content for review and act on it (within the stage's rules); run bulk operations; make, copy and delete preview links | | ✓ | ✓ | ✓ |
| Create and change review workflows; reassign an item in review; bulk delete; cancel someone else's review or bulk operation | | | ✓ | ✓ |
| See an item's version history and schedule, and what is scheduled in the environment | ✓ | ✓ | ✓ | ✓ |
| Restore a version; schedule an item, change and cancel its schedule | | ✓ | ✓ | ✓ |
| Create and edit authors | | ✓ | ✓ | ✓ |
| Redirects and the SEO audit; banners and social links | | ✓ | ✓ | ✓ |
| Read review notes on content, add one, reply, edit one's own | ✓ | ✓ | ✓ | ✓ |
| Resolve and reopen review notes | | ✓ | ✓ | ✓ |
| Delete review notes | | | ✓ | ✓ |
| Copy one page, post or collection item to another environment, as a draft (needs the role in both) | | ✓ | ✓ | ✓ |
| Compare environments; sync, remove and replace between them (needs the role in both) | | | ✓ | ✓ |
| Regenerate one item's share card | | ✓ | ✓ | ✓ |
| Restrict an item to site visitors with an access tag, or open it | | ✓ | ✓ | ✓ |
| Make, replace and remove the visitor signing secret | | | ✓ | ✓ |
| See who else has an item open | ✓ | ✓ | ✓ | ✓ |
| Hold an item's edit lock; take it over from someone else | | ✓ | ✓ | ✓ |
| Import a site from a blog export file | | | ✓ | ✓ |
| Documentation: create, edit and move doc pages | | ✓ | ✓ | ✓ |
| Documentation: create, publish and switch versions (also Editors named as the workspace's maintainers) | | | ✓ | ✓ |
| Documentation: create and delete workspaces, set maintainers | | | ✓ | ✓ |
| Site SEO settings and the site theme; redraw every share card | | | ✓ | ✓ |
| Change content types, collection schemas, locales; delete authors | | | ✓ | ✓ |
| Invite, change and remove members | | | ✓ | ✓ |
| API keys, webhooks, hooks (HTTP gates), backups, export and import | | | ✓ | ✓ |
| Read the audit log | | | ✓ | ✓ |
| See whether the tenant requires two-factor sign-in, and how many members have it | | | ✓ | ✓ |
| Create environments; change audit retention; require two-factor sign-in for the tenant | | | | ✓ |

Form responses and orders hold personal data. In an environment with real responses, give even Viewer access only to
people who should see them.

### Per-environment roles

A member's tenant role applies to every environment unless you set a different role for an environment. A common
setup: Editors have Editor in Development and Staging, and Viewer in Production, so changes reach Production only
through a reviewed [export and import](/docs/backups/). Set this per member under **Settings → Team → Edit**.

### Super admins

A super admin manages the whole installation: every tenant, every user, and the reports under **Super Admin**. Super
admins pass every role check. The first one is created by `pnpm --filter admin bootstrap` (the Docker install runs it
for you; set `LOOMWORK_ADMIN_EMAIL` and `LOOMWORK_ADMIN_PASSWORD`, or read the generated password in
`docker compose logs bootstrap`) or interactively with `pnpm --filter admin admin:create`.

## Invite people

Open **Settings → Team** (Admins and Owners) and choose **Invite**. Pick a role (Editor by default) and, optionally,
roles for single environments. The invitation link is valid for 7 days; you can resend (which renews it) or cancel
it. The person accepts at `/invite/<token>` while signed in with the invited email address.

Invitations, password resets and verification emails go through [Resend](https://resend.com) when the Admin UI has
`RESEND_API_KEY` and `EMAIL_FROM`. Without them the email is written to the Admin UI's log instead, and the invite
dialog offers **Copy invite link** so you can send it yourself.

Rules for changing members:

- The owner can't be removed, and the only owner can't be demoted.
- You can't remove yourself.
- Every invitation, role change and removal is in the [audit log](/docs/audit-log/).

## Sign-in and sessions

| | |
|---|---|
| Methods | Email and password; Google (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`); a sign-in link by email (when email sending is configured) |
| Two-factor | An authenticator app, with ten backup codes. Optional for everyone, required where a tenant's owner says so, always required for super admins |
| Passwords | At least 12 characters, no composition rules |
| Sign-up | `ADMIN_SIGNUP` on the Admin UI: `invite` (default) needs a valid invite; `open` allows self-registration |
| Email verification | Required when email sending is configured; otherwise sent on sign-up and not required to sign in |
| Password reset | Link valid for 1 hour; the request takes the same time whether or not the account exists |
| Sessions | 7 days, extended once a day while in use |
| Captcha | On sign-in, sign-in links, forgot password and register when `AUTH_CAPTCHA_PROVIDER` (`turnstile`, `recaptcha` or `hcaptcha`), `AUTH_CAPTCHA_SITE_KEY` and `AUTH_CAPTCHA_SECRET_KEY` are set |
| Rate limits | Every sign-in step is limited per IP address and per account (for example 10 password tries per account in 10 minutes) and answers 429 |

The legacy API routes under `/v2/admin/auth/*` (register, login, JWTs) are off by default. `POST /v2/admin/auth/register` is removed; login and JWT acceptance only run when `LEGACY_ADMIN_AUTH=true` on the API. Nothing in the Admin UI, clients or starters uses them.

Not available yet: a breached-password check.

### Two-factor sign-in

Turn it on under **Profile → Security**: enter your password, scan the QR code with an authenticator app, and enter the code it shows. Nothing is on until that code has been accepted. You then get **ten backup codes**, shown once: each signs you in one time when you do not have your phone.

- After your password, a Google sign-in or a sign-in link, you are asked for a code. Each code works once; one period (30 seconds) either side of the clock is accepted.
- Ten wrong codes in a row lock the second factor for 15 minutes.
- Turning it off needs a current code (from the app or a backup code) and signs out your other sessions.
- Codes are never stored in a form that can be read back, and there is no "trust this device".
- Until a session has given its code it can do nothing else with the account: no new backup codes, no list of sessions, no profile change.

**Requiring it.** An owner can require two-factor sign-in for a tenant under **Settings → Team**. A member without it is sent to set it up before they see anything in that tenant, however they signed in and whichever way they came (the tenant switch, a direct link, an API call from an open page). They can switch to another of their tenants that does not require it. **Super admins must always use it**: they set it up at their first sign-in.

**Lost phone and codes.** A super admin can reset someone's two-factor sign-in under **Admin → Users**: it is turned off, the person is signed out everywhere and emailed, and the reset is in the audit log. They set it up again at their next sign-in where it is required.

**Local installs.** `docker compose up` lifts the rule for super admins so that the first sign-in works without a phone (`REQUIRE_SUPER_ADMIN_TWO_FACTOR=false`, which counts only together with `ALLOW_INSECURE_DEFAULT_SECRETS=true`). Deployments made from the templates under `deploy/` do not.

### Sign-in links

**Email me a sign-in link** on the sign-in page sends a link that signs you in once, within 15 minutes. The answer is the same whether or not the address has an account, and a link never creates one: new people still need an invitation (or `ADMIN_SIGNUP=open` and the register page). With two-factor on, the link is followed by the code. A link is not sent to an address that was never confirmed. Some mail scanners open every link in a message: a link opened that way is used up, and you ask for another.

**Rate limits and lockouts.** The limits per account mean that someone who knows your address can keep its password sign-in, sign-in links and password reset at "too many attempts" for as long as they keep trying (about two requests a minute). Signing in with Google is not affected. Put a captcha on the sign-in pages if this matters for your installation.

## The read-only demo visitor

The public showcase lets anyone sign in to the Admin UI with a shared, read-only account. You can run the same on
your installation. The demo visitor is an ordinary user with the **demo visitor** flag, which only provisioning or a
super admin can set. The flag makes the account read-only everywhere, whatever its role:

- every change is refused, in the Admin UI and through its API proxies;
- API keys, webhooks, hooks, backups, environments, team and commerce settings are hidden and return `403`;
- exports are refused;
- preview links are not shown, and a team preview link does not open;
- personal data in form responses, orders and the audit log is masked by the API;
- the account's password, email and linked sign-ins can't be changed, and no reset or verification emails are sent
  for it;
- sign-ins are rate limited per IP address (`SHOWCASE_VISITOR_SIGNIN_LIMIT`, default 10 per 10 minutes).

The showcase tooling creates the visitor as a Viewer on the demo tenants only: `pnpm --filter admin showcase:provision`
(the account's email is in `scripts/showcase/showcase.json`, its password in `SHOWCASE_VISITOR_PASSWORD`). Reset the
demo content with `pnpm --filter admin showcase:reset`, which re-imports the sample packs and keeps keys, webhooks and
settings. Pair it with short retention for demo form responses and test orders so visitors' test data doesn't pile
up.

Never give the demo visitor a role in a tenant with real data.

## Related

- [Environments and API keys](/docs/environments-keys/)
- [Audit log and retention](/docs/audit-log/)
- [Security hardening](/docs/security/)
