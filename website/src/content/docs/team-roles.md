---
title: Team, roles and the demo visitor
nav: Team and roles
description: Invite people, give them a role per tenant or per environment, understand what each role can do, and run a read-only demo login safely.
updated: 2026-12-17
---

People sign in to the Admin UI and work in tenants. Each member has a role in the tenant, and can have a different
role in any environment. Sites and scripts don't use people's accounts; they use [API keys](/docs/environments-keys/).

## Roles

| Role | In short |
|---|---|
| Owner | Everything, including creating environments and choosing how long audit entries are kept |
| Admin | Members, API keys, webhooks, backups, export and import, content types and schemas, commerce settings, SEO settings, theme and the audit log |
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
| Build, publish and close forms; change responses, add notes, review | | ✓ | ✓ | ✓ |
| Delete a form | | | ✓ | ✓ |
| Read orders | ✓ | ✓ | ✓ | ✓ |
| Set fulfilment status and order notes | | ✓ | ✓ | ✓ |
| Commerce settings and provider credentials | | | ✓ | ✓ |
| Create and edit authors | | ✓ | ✓ | ✓ |
| Redirects and the SEO audit; banners and social links | | ✓ | ✓ | ✓ |
| Site SEO settings and the site theme | | | ✓ | ✓ |
| Change content types, collection schemas, locales; delete authors | | | ✓ | ✓ |
| Invite, change and remove members | | | ✓ | ✓ |
| API keys, webhooks, backups, export and import | | | ✓ | ✓ |
| Read the audit log | | | ✓ | ✓ |
| Create environments; change audit retention | | | | ✓ |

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
| Methods | Email and password; Google (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) |
| Passwords | At least 12 characters, no composition rules |
| Sign-up | `ADMIN_SIGNUP` on the Admin UI: `invite` (default) needs a valid invite; `open` allows self-registration |
| Email verification | Required when email sending is configured; otherwise sent on sign-up and not required to sign in |
| Password reset | Link valid for 1 hour; the request takes the same time whether or not the account exists |
| Sessions | 7 days, extended once a day while in use |

The legacy API routes under `/v2/admin/auth/*` (register, login, JWTs) are off by default. `POST /v2/admin/auth/register` is removed; login and JWT acceptance only run when `LEGACY_ADMIN_AUTH=true` on the API. Nothing in the Admin UI, clients or starters uses them.

Not available yet: two-factor authentication and a breached-password check.

## The read-only demo visitor

The public showcase lets anyone sign in to the Admin UI with a shared, read-only account. You can run the same on
your installation. The demo visitor is an ordinary user with the **demo visitor** flag, which only provisioning or a
super admin can set. The flag makes the account read-only everywhere, whatever its role:

- every change is refused, in the Admin UI and through its API proxies;
- API keys, webhooks, backups, environments, team and commerce settings are hidden and return `403`;
- exports are refused;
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
