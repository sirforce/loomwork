---
title: Build with AI agents
nav: Build with AI
description: Connect Claude Code, Cursor or any MCP client to Loomwork with the MCP server, and give coding agents the AGENTS.md, llms.txt and llms-full.txt they need.
updated: 2026-12-17
---

Loomwork is built so a coding agent can implement a site on it as well as you can. Three things make that work: instructions in every codebase you start from (`AGENTS.md`), an MCP server that lets the agent see and change your content model and content safely, and the developer guide as plain Markdown (`llms.txt`, `llms-full.txt`).

## AGENTS.md in every starter

Each starter (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core) has an `AGENTS.md`: where content is fetched, how a URL becomes a page, how page types map to components, how to add a page type end to end, preview and revalidation, forms, analytics, environment variables, the tests to run and deployment. A `CLAUDE.md` next to it points to it, so tools that read either file find it. Copy the starter and the agent knows the codebase from its first prompt.

## The MCP server

`@loomwork-cms/mcp` (MIT) is a [Model Context Protocol](https://modelcontextprotocol.io) server. It runs two ways:

- **stdio**: `npx -y @loomwork-cms/mcp`, configured with `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` and optionally `LOOMWORK_WRITE_TOKEN`;
- **Streamable HTTP**: served by the API at `/mcp` when it runs with `MCP_ENABLED=true`, authenticated with the same bearer keys. It is off by default.

### Claude Code

```bash
claude mcp add loomwork \
  -e LOOMWORK_API_URL=http://localhost:3800 \
  -e LOOMWORK_READ_TOKEN=cms_read_... \
  -- npx -y @loomwork-cms/mcp
```

Add `-e LOOMWORK_WRITE_TOKEN=cms_write_...` to allow drafting. Against a hosted API with `MCP_ENABLED=true`:

```bash
claude mcp add --transport http loomwork https://cms.example.com/mcp \
  --header "Authorization: Bearer cms_read_..."
```

### Cursor

In `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "loomwork": {
      "command": "npx",
      "args": ["-y", "@loomwork-cms/mcp"],
      "env": { "LOOMWORK_API_URL": "http://localhost:3800", "LOOMWORK_READ_TOKEN": "cms_read_..." }
    }
  }
}
```

### Other MCP clients

Clients that launch stdio servers: command `npx`, arguments `-y @loomwork-cms/mcp`, and the environment variables above. Clients that speak Streamable HTTP: the URL `https://<your-api>/mcp` with the header `Authorization: Bearer <key>`. Keep keys in your client's secret settings, not in files you commit.

## What the agent can do

With a **read key**:

| Tool | Purpose |
|---|---|
| `describe_content_model` | Page types and collections with their field schemas |
| `list_components` | The component library, with the page types that use each |
| `list_content`, `get_content`, `search_content` | Pages, posts and collection items, with `levels` and `locale` |
| `get_seo` | The resolved SEO block of an item |
| `get_form` | A published form definition (`list_forms` lists forms with a write key) |

With a **write key** as well (use one for a development environment):

| Tool | Purpose |
|---|---|
| `create_page_type`, `create_collection`, `create_component` | Add to the content model, validated first |
| `update_page_type`, `update_collection`, `update_component` | Change the content model. A change that touches content first answers what it would do, and is saved after you confirm |
| `list_retired_fields`, `restore_retired_field` | Removed fields whose values are kept, and putting one back |
| `content_report` | Content that does not fit its type and would be refused at publish |
| `create_draft`, `update_draft` | Create or edit content as drafts |
| `publish` | Publish a draft, only after you confirm |
| `set_visitor_access` | Who among a site's visitors may read an item, only after you confirm |
| `upload_media` | Add media from a URL or a small file |
| `seo_audit` | The site SEO audit |
| `content_notes`, `add_content_note` | Review notes on an item: read them, leave one |
| `share_cards_list`, `share_cards_redraw` | Generated share images: what was drawn, and asking for a redraw |
| `form_submissions`, `form_report` | Submissions and reports (personal data) |
| `export_content` | A Loomwork package, for backups or moving content between environments |

Resources give the agent this guide (`loomwork://guide/{page}`), single schemas (`loomwork://schema/page-types/{slug}`, `loomwork://schema/collections/{key}`) and the API's OpenAPI document (`loomwork://openapi`). Prompts cover common jobs: `implement_page_type` (a component and route in your starter's conventions), `model_content` (a description into page types and collections), `migrate_content` (a plan for importing existing content) and `add_form` (a form definition, validated with `@loomwork-cms/forms`).

## What it can't do

- A read key never gets write tools: they are not even listed.
- It never publishes on its own. `create_draft` always creates drafts; `publish`, edits to published content and changes to the content model that touch content (a field removed or renamed) need an explicit `confirm: true`, and the tool descriptions tell the agent to ask you first.
- It can't read or change API keys, users, tenants or webhooks.
- It sees one environment: the one its key belongs to.
- Results are size-capped and paginated, so a large site can't flood the agent's context.

Every request carries the actor `mcp`, and writes are logged with it (to stderr for stdio, to the API log for `/mcp`).

## llms.txt and llms-full.txt

This guide is published as [llms.txt](/llms.txt) (a summary with links) and [llms-full.txt](/llms-full.txt) (every page in one Markdown file). Point an agent at them when it needs the docs without the MCP server. Your own sites can serve the same files for their content from the API; see [Sitemaps, robots.txt, llms.txt and redirects](/docs/sitemaps-robots-llms/).
