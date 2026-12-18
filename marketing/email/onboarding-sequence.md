# Onboarding sequence (3 emails)

For people who sign up for updates or onboarding help at loomwork.link. Plain-text-friendly;
keep the formatting light. Each email has one main action. Every email needs the sender's
address and an unsubscribe link.

| # | Send | Goal |
|---|---|---|
| 1 | Immediately after signup | Get Loomwork running and read one post from the API |
| 2 | Day 3 | Build a first site against it |
| 3 | Day 7 | Use environments and backups the way they're meant to be used |

**Email 2 depends on the starters (spec 043).** Until they ship, send the "before starters"
version.

---

## Email 1: Welcome and quick start

- **Subject:** Your Loomwork quick start (about 10 minutes)
- **Preview:** One command, one post, one API call.

Hi [[first name | there]],

Thanks for trying Loomwork. Here's the shortest path to seeing it work.

**1. Start it.** You need Docker with Compose v2.

```
git clone [[OWNER: public repo URL]] loomwork
cd loomwork
docker compose up
```

When it's ready, it prints an admin email and a password. The password is shown once; if
you miss it, run `docker compose logs bootstrap`.

**2. Write a post.** Open http://localhost:3801, sign in, pick the **Demo** tenant and the
**Development** environment, then **Content → Posts**. Write something and publish it.

**3. Read it back.** Go to **Settings → API keys**, create a read key and copy it. Then:

```
curl "http://localhost:3800/v2/posts/?auth_token=YOUR_READ_KEY"
```

That's the whole loop: model, edit, deliver. The full API reference is at
http://localhost:3800/docs.

Stuck? Reply to this email.

[[OWNER: sign-off]]

---

## Email 2: Build your first site

### Version A: after starters ship

- **Subject:** Build a site on Loomwork in five minutes
- **Preview:** Pick a framework; the starter does the rest.

Hi [[first name | there]],

Now that Loomwork is running, let's put a site in front of it.

```
npx create-loomwork-site@latest
```

Pick Next.js, Astro, Nuxt, SvelteKit or ASP.NET Core, point it at
`http://localhost:3800`, and paste a read key. You get a working site with a home page,
blog, author pages and an FAQ, with draft preview and `<head>` tags rendered from the CMS.

[[OWNER: verify the command, frameworks and features against the shipped starters before
sending.]]

[**Starter guide →**]([[OWNER: docs URL]])

### Version B: before starters ship

- **Subject:** Connect your own site to Loomwork
- **Preview:** A typed client for TypeScript and .NET.

Hi [[first name | there]],

Starter sites are on the way. Until then, connecting your own site takes a few lines.

**TypeScript** (Node, browsers and edge runtimes; no dependencies):

```ts
import { createClient } from '@loomwork-cms/client';

const cms = createClient({
  baseUrl: process.env.LOOMWORK_API_URL!,   // http://localhost:3800
  token: process.env.LOOMWORK_READ_TOKEN!,
});

const { data: posts } = await cms.posts.list({ pageSize: 10 });
const about = await cms.pages.getOrNull('landing-page', 'about');
```

**.NET 8+** (ASP.NET Core):

```csharp
builder.Services.AddLoomworkClient(o =>
{
    o.BaseUrl = builder.Configuration["Loomwork:ApiUrl"]!;
    o.Token = builder.Configuration["Loomwork:ReadToken"]!;
});
```

Then inject `LoomworkClient` and call `cms.Posts.GetOrNullAsync(slug)`.

**Tip:** add a webhook under **Settings → Webhooks** so your site rebuilds or revalidates when
content is published.

[[OWNER: confirm how readers install the clients at launch (npm/NuGet or from the repo).]]

[[OWNER: sign-off]]

---

## Email 3: Environments and backups

- **Subject:** Stage it, then ship it: environments and backups in Loomwork
- **Preview:** Development, staging and production, and how to move content between them.

Hi [[first name | there]],

The last tip, and the one Loomwork was built around.

**Every tenant has three environments.** Development, Staging and Production each have their
own content and their own API keys. A Staging key can't read Production. Point your preview
or staging site at Staging's read key, and your live site at Production's.

**Give people the right role in each.** Under **Settings → Team**, a person can be an Editor
in Staging and a Viewer in Production, so changes get reviewed before they go live.

**Move content with a package.** When something's ready:

1. Open it in Staging and click **Export**. The file includes everything it depends on.
2. In Production, open **Settings → Backups & transfer** and import it as a **dry run** first.
3. Import it for real with **merge**.

**Back up before big changes.** On the same page, create a backup (with or without media).
You can download it, or restore it later with a preview of what will change.

**Before you put Loomwork on a server,** set your own secrets in `.env`. The defaults in
the compose file are for local use only; the README lists what to change.

That's the tour. If there's something you'd like Loomwork to do, reply and tell me; the
roadmap is still being shaped.

[[OWNER: sign-off]]
