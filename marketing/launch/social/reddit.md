# Reddit posts

Drafts only; nothing has been posted.

**Before posting in any subreddit:**

1. Read the subreddit's current rules and sidebar. Rules change; what's below reflects
   general norms, not a check of today's rules.
2. Post from the founder's own account, and only if it has a history of real participation
   in that community. A brand-new account posting a link reads as spam.
3. One subreddit per day at most. Don't cross-post the same text.
4. Disclose plainly that you built it. Don't ask for upvotes, anywhere.
5. Stay in the thread for the first few hours and answer every question, including the
   critical ones.
6. Some subreddits only allow self-promotion on certain days or in a weekly thread. If so,
   use that.

## r/selfhosted

Norms to respect: self-hosters care about what runs where, resource use, licensing,
Docker setup, and whether there's any phone-home or paid tier. Lead with the Compose setup.
[[OWNER: check whether the sub currently requires a flair or a specific day for new
projects.]]

**Title:** I built an open-source, self-hosted headless CMS with dev/staging/prod environments per client (AGPL-3.0, Docker Compose)

**Body:**

Hi all. I've been building Loomwork, a headless CMS meant to be self-hosted, and it's now
public under the AGPL-3.0 (clients and starters MIT).

**What it is:** you model pages, blog posts and collections, edit them in a web admin, and
your sites read them over a REST API. One install holds many organizations, and each one
gets its own development, staging and production environments with separate content and
API keys.

**Running it:** `docker compose up` from the repo. That starts:

- PostgreSQL (two databases: content and admin)
- Valkey (job queue)
- Azurite (local blob storage, so uploads work without a cloud account)
- the API, a background worker and the admin UI

It prints a generated admin password once and creates a demo tenant. All host ports are
configurable through `.env`. The default secrets are labelled as local-only; the README
lists what to set before exposing it.

**What leaves your server:** only what you configure: webhooks to your URLs, email via the
configured provider, media to your storage, and Google sign-in if you turn it on. No
telemetry. [[OWNER: confirm "no telemetry" is still true at launch before posting.]]

**Licensing:** AGPL-3.0 for the server, MIT for the clients and starters so your sites stay yours, and dependencies are checked by a license audit in CI. That's also why
it uses Valkey.

**Status:** version 0.1. The core works and has tests. SEO metadata, starter sites and
deploy guides are still in progress.

Repo: [[LINK]]

Happy to answer questions about the setup, and I'd like to hear what's missing for your
use.

## r/webdev

Norms to respect: r/webdev is wary of promotion. Make the post useful in itself: focus on
the problem and design choices, and put the link at the end. If the sub has a showcase
day or thread, use it. [[OWNER: check the current self-promotion rule before posting.]]

**Title:** I built an open-source headless CMS where staging is actually separate from production. Here's how the isolation works

**Body:**

I run sites for a few clients and wanted a headless CMS I could host myself, with a real
staging step for content. I ended up building one, Loomwork (open source). Some of the design
decisions might be useful even if you never use it:

**Environments are separate organizations in the content API.** The admin app knows about
users, tenants and environments. When you create an environment, it provisions a matching
organization in the content API, and every API key is registered to exactly one. So a
staging read key can't read production, by construction rather than by a filter someone
might forget.

**Keys are encrypted at rest and rotate without downtime.** Primary and secondary keys:
add the new one, move your sites, promote it.

**Export/import uses slugs, not IDs.** Packages refer to content by slug, so a page exported
from staging imports into production (or another install) even though the IDs differ.
Media is re-uploaded and URLs are rewritten on import. There's a dry run, and imports run
in one transaction.

**Writes are async.** The API accepts a write and a worker applies it, so the API stays
responsive during bulk operations.

Stack: Fastify + PostgreSQL (Prisma) for the API, BullMQ on Valkey for jobs, Next.js for
the admin. `docker compose up` runs everything locally.

It's v0.1. SEO/structured-data support is in development.

Repo, if you want to look: [[LINK]]

## r/nextjs

Norms to respect: keep it about Next.js. Show code. Be upfront that the Next.js starter
isn't out yet. [[OWNER: check whether the sub wants project posts under a specific flair.]]

**Title:** I built an open-source headless CMS (the admin is Next.js App Router). Here's how you'd read content from it today

**Body:**

I've been building Loomwork, an open-source, self-hosted headless CMS. The admin is a
Next.js App Router app (BetterAuth, shadcn/ui, Tailwind), and I'd like feedback from people
who'll consume it from Next.js.

There's no Next.js starter yet (it's being built), but the TypeScript client works today.
It's dependency-free and you can pass Next.js fetch options through:

```ts
// lib/cms.ts
import { createClient } from '@loomwork-cms/client';

export const cms = createClient({
  baseUrl: process.env.LOOMWORK_API_URL!,
  token: process.env.LOOMWORK_READ_TOKEN!,
  requestInit: { next: { revalidate: 60 } },
});

// app/blog/[slug]/page.tsx
import { notFound } from 'next/navigation';
import { cms } from '@/lib/cms';

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await cms.posts.getOrNull(slug);
  if (!post) notFound();
  return <article><h1>{post.title}</h1>{/* … */}</article>;
}
```

Webhooks fire on content events, so you can call `revalidatePath` or `revalidateTag` from a
route handler when something's published.

The planned Next.js starter will add a full demo site, preview mode with draft links, and
`<head>` tags from the CMS's SEO block once that ships.

What would you want in the starter? Repo: [[LINK]]
