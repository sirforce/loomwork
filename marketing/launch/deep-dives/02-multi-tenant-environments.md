# Deep dive 2: multi-tenant environments and isolation

**Status:** ready to publish after a technical review against `specs/implemented/049-environment-provisioning.md`, `021-multi-tenant-schema.md`, `024-tenant-environment-management.md` and `035-security-access-control.md`.
**Audience:** agencies, platform teams and developers evaluating self-hosted CMSs.
**Length target:** 1,500 to 2,000 words.
**Angle:** environments for content should be as real as environments for code.

## Outline

1. **Why environments matter for content.** Content changes break sites too: a renamed
   field, a deleted page, an unreviewed post.
2. **The model.** Install → tenants → environments → keys and content.
3. **How isolation works.** Every environment is its own organization in the content API;
   keys are registered per environment.
4. **Keys.** Read vs. write, encrypted at rest, rotation with primary and secondary keys.
5. **People.** Roles per environment; invitations; super admins.
6. **Accountability.** The audit log.
7. **Moving content between environments.** Packages, dry runs and modes.
8. **Agency workflow example.** One install, three clients.
9. **Limits and what's next.**

## Draft

### Content needs a staging step too

Most teams wouldn't deploy code straight to production. Content often goes straight
there: a new page type, a field renamed, a page deleted, a post published before legal saw
it. In a headless setup, a content change can break a front end as easily as a code change.

Loomwork gives every organization development, staging and production environments, and
makes them separate in practice, not only in name.

### The model

```
Loomwork install
└── Tenant (a client, brand or product)
    ├── Branding (logo, colors in the admin)
    ├── Members with roles per environment
    ├── Development  → read/write keys → content
    ├── Staging      → read/write keys → content
    └── Production   → read/write keys → content
```

A tenant is an organization: an agency's client, one of your company's brands, or a
product. Each one gets the three environments when it's created.

### How isolation works

Loomwork is two services: the **Admin UI**, which knows about users, tenants and
environments, and the **content API**, which stores and serves content. When you create an
environment, the admin provisions a matching organization in the content API. Every piece
of content belongs to exactly one of those organizations, and every API key is registered
against one. A key for Staging can't read or write Production content, and a key for one
tenant can't see another tenant's content.

The same check applies to bulk operations: every item in a bulk job must belong to the
caller's organization.

### Keys

Each environment has **read** keys, for delivering content, and **write** keys, for
changing it. Read keys go in your site's build or server; write keys stay in tools you
trust.

- Keys are **sealed at rest** with AES-256-GCM in the admin database.
- Keys are registered with the content API when created and revoked when deleted,
  rotated or expired.
- **Rotation without downtime:** add a secondary key, move your sites to it, then promote
  it. A secondary key expires on its own if you never promote it.
- Platform admins can set an explicit key value for an environment, which helps when
  migrating a site that already has a key configured.

### People and roles

Users are invited by email and get a role **per environment**: Owner, Admin, Editor or
Viewer. A typical setup gives a client's editors full access in Staging and Viewer access in
Production, with your team publishing after review. Super admins can see every tenant.

### Accountability

Every operation is written to the **audit log**: the actor (user, API key or system), the
action, the resource, the tenant and environment, and the request's IP address, user agent
and ID. Content bodies, passwords and tokens are never logged. Retention is set per tenant,
from 30 to 365 days.

### Moving content between environments

Isolation would be a burden if moving content were hard. Loomwork packages make it a few
clicks: export a selection or a single item from Staging, import it into Production with a
dry run first, and choose merge, add only or replace. Packages refer to content by slug, so
they land correctly even though the two environments have different internal IDs. (Deep
dive 3 covers the format.)

### An agency example

[[OWNER: optional. A short, honest scenario based on your own use, e.g. "We run N client
sites from one install". Only include it if it's true.]]

### Limits and what's next

- Environments are created per tenant as Development, Staging and Production.
  [[OWNER: confirm whether custom environment names/types are supported before stating it.]]
- Deploy guides for running the admin and API in the cloud are in progress.
- Spec 039 will add per-environment site settings for SEO, with non-production environments
  defaulting to `noindex`.
