# Launch announcement email

Send only to people who asked to hear about Loomwork (a waitlist, newsletter or "watch"
signup). Don't import contacts who didn't opt in. Include the sender's physical address and
an unsubscribe link as your email provider and local law require.

- **From:** [[OWNER: sender name]] <[[OWNER: sender address @loomwork.link]]>
- **Subject (pick one):**
  - Loomwork is open source today
  - Loomwork is out: a headless CMS you run yourself
  - One command to a running CMS
- **Preview text:** Open source. Many clients, real environments, one install.

---

Hi [[first name | there]],

Loomwork is public today, open source under the AGPL-3.0, with MIT-licensed clients and starters.

It's a headless CMS you host yourself. Your team models pages, blog posts and
collections, edits them in a web admin, and your sites read them over a REST API. One
install holds many organizations, and each gets its own development, staging and
production environments, with separate content, keys and roles.

**Try it in one command**

```
git clone [[OWNER: public repo URL]] loomwork
cd loomwork && docker compose up
```

It starts the database, storage, API, worker and admin, then prints your sign-in.

**What's in version 0.1**

- Many tenants, each with isolated development, staging and production environments
- Version history, scheduling, approval workflows and preview links
- One file format for backups, exports and imports
- Media on Azure Blob or any S3-compatible storage; works locally out of the box
- A REST API with an OpenAPI reference, plus TypeScript and .NET clients

**What's next**

SEO, Open Graph and structured data built into the content model; starter sites for
Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core; and deploy guides for the major clouds.

[**Read the launch post →**]([[OWNER: blog post URL]])

If you try it, reply to this email and tell me what you think. I read every reply.

[[OWNER: sign-off and name]]

---

*You're getting this because you asked for Loomwork updates at loomwork.link.
[Unsubscribe]([[UNSUBSCRIBE_URL]])*
