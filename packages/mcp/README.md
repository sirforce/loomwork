# @loomwork-cms/mcp

An [MCP](https://modelcontextprotocol.io) server for the [Loomwork](https://loomwork.link) headless CMS. It lets
your AI coding agent (Claude Code, Cursor or any MCP client) read your content model and content, and, with a
write key, create page types and draft content safely.

> Version 0.x: early releases. Minor versions may change the API until 1.0; pin a version and read the
> [changelog](https://github.com/sirforce/loomwork/blob/main/CHANGELOG.md) before upgrading.

It runs two ways:

- **stdio**: `npx -y @loomwork-cms/mcp`, configured with environment variables;
- **Streamable HTTP**: built into the Loomwork API at `/mcp` when the API runs with `MCP_ENABLED=true`,
  authenticated with the same API keys.

## Configuration (stdio)

| Variable | Required | What |
|---|---|---|
| `LOOMWORK_API_URL` | yes | The API's base URL, e.g. `http://localhost:3800` (no `/v2`) |
| `LOOMWORK_READ_TOKEN` | yes, unless a write key is set | An environment read key (`cms_read_…`) |
| `LOOMWORK_WRITE_TOKEN` | no | A write key (`cms_write_…`). Turns on the write tools. Use a **development** environment key |
| `LOOMWORK_MCP_MAX_RESULT_CHARS` | no | Cap on each tool result in characters (default 60000) |

Keys are environment-scoped: the agent only ever sees the environment the key belongs to.

### Claude Code

```bash
claude mcp add loomwork \
  -e LOOMWORK_API_URL=http://localhost:3800 \
  -e LOOMWORK_READ_TOKEN=cms_read_... \
  -e LOOMWORK_WRITE_TOKEN=cms_write_... \
  -- npx -y @loomwork-cms/mcp
```

Against a hosted API with `MCP_ENABLED=true`:

```bash
claude mcp add --transport http loomwork https://cms.example.com/mcp --header "Authorization: Bearer cms_read_..."
```

### Cursor

`.cursor/mcp.json` in your project (or `~/.cursor/mcp.json`):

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

Any client that launches stdio servers: command `npx`, arguments `["-y", "@loomwork-cms/mcp"]`, and the variables
above. Clients that speak Streamable HTTP: URL `https://<your-api>/mcp` with the header
`Authorization: Bearer <key>`. Don't commit keys: use your client's secret or environment settings.

## Tools

| Tool | Key | What it does | API |
|---|---|---|---|
| `describe_content_model` | read | Page types and collections with their field schemas | `GET /v2/admin/page-types/`, `GET /v2/admin/collections/` |
| `list_components` | read | The component library, with the page types that use each | `GET /v2/admin/components/` |
| `list_content` | read | Pages of a type, posts, or collection items, paginated | `GET /v2/pages/:type/`, `/v2/posts/`, `/v2/content/:key/` |
| `get_content` | read | One page, post or collection item (`levels`, `locale`, `preview`) | `GET /v2/pages/:type/:slug/`, `/v2/posts/:slug/`, `/v2/content/:key/` |
| `search_content` | read | Full-text search over pages or posts | `GET /v2/pages/search/`, `/v2/posts/search/` |
| `get_seo` | read | Resolved SEO block and raw SEO values of one item | as `get_content` |
| `list_forms` | read (listing needs a write key) | Forms with key, name and status | `GET /v2/admin/forms/` |
| `get_form` | read | A published form definition and its public settings | `GET /v2/forms/:key/` |
| `seo_audit` | write | The SEO audit for the environment | `GET /v2/admin/seo/audit/` |
| `content_notes` | write | Review notes on one item, with replies | `GET /v2/content/:type/:id/notes/` |
| `add_content_note` | write | Leave a review note on an item (mentions nobody, sends no email) | `POST /v2/content/:type/:id/notes/` |
| `share_cards_list` | write | Generated share images and their state | `GET /v2/admin/seo/share-cards/` |
| `share_cards_redraw` | write | Redraw one item's share card, or all of them, in the background | `POST /v2/admin/seo/share-cards/redraw/` |
| `create_page_type` | write | Create a page type, validated first | `POST /v2/admin/page-types/` |
| `update_page_type` | write | Rename, or change fields, its own components or SEO. A change that touches content answers what it would do until `confirm: true` | `POST /v2/admin/page-types/:id/preview/`, `PATCH /v2/admin/page-types/:id` |
| `create_component` | write | Add a component to the library that page types share | `POST /v2/admin/components/` |
| `update_component` | write | Change a component for every page type that shares it; tells what it would do until `confirm: true` | `PATCH /v2/admin/components/:key/` |
| `create_collection` | write | Create a collection, validated first | `POST /v2/admin/collections/` |
| `update_collection` | write | Rename, or change fields or SEO, the same way | `POST /v2/admin/collections/:id/preview/`, `PATCH /v2/admin/collections/:id` |
| `list_retired_fields` | write | Removed fields of a page type, collection or component whose values are kept | `GET …/retired-fields/` |
| `restore_retired_field` | write | Put one back with its values; needs `confirm: true` | `POST …/retired-fields/:fieldId/restore/` |
| `content_report` | write | Content that does not fit its type and would be refused at publish | `GET /v2/admin/content-model/report/` |
| `create_draft` | write | Create a page, post or collection item as a draft | `POST /v2/pages/`, `/v2/posts/`, `/v2/content/` |
| `update_draft` | write | Edit fields, SEO or slug; published items need `confirm: true` | `PATCH` on the item |
| `publish` | write | Publish an item; needs `confirm: true` after the user agrees | `PATCH` on the item (`status: published`) |
| `upload_media` | write | From a URL, or base64 up to 10 MB | `POST /v2/media/` |
| `form_submissions` | write | Submissions of one form (personal data) | `GET /v2/admin/forms/:id/submissions/` |
| `form_report` | write | A form's report | `GET /v2/admin/forms/:id/report/` |
| `export_content` | write | A Loomwork package for backup or moving content | `POST /v2/admin/export/` |

Annotations mark the read tools read-only, and `publish`, `update_draft`, `update_page_type` and `update_component` destructive.

## Resources and prompts

- `loomwork://guide/{page}`: the developer guide as Markdown (`loomwork://guide/llms-full` is the whole guide).
  The guide is bundled into the package at build time from the website's docs, so it matches the version you run.
- `loomwork://schema/page-types/{slug}`, `loomwork://schema/collections/{key}`: one schema as JSON.
- `loomwork://openapi`: the API's OpenAPI document (`/openapi.json`).
- Prompts: `implement_page_type` (framework and page type → component and route in the starter's conventions),
  `model_content` (description → page types and collections), `migrate_content` (a source → a Loomwork package
  plan), `add_form` (description → a form definition, validated with `@loomwork-cms/forms`).

## Safety

- With a read key, the write tools are not registered at all.
- Drafts only: `create_draft` always creates drafts. `publish` and edits to published content need an explicit
  `confirm: true`, and their descriptions tell the agent to ask you first.
- Content model changes are validated before they are sent. A change to a page type, collection or component that
  touches content (a field removed, renamed or converted, or items that could no longer be published) is shown first,
  with counts from the API, and saved only with `confirm: true`. Removed fields can be put back with their values.
- Left out on purpose: deleting page types, collections, components or the kept values of a removed field, restoring
  an older version of the model, and giving one page type its own copy of a component. Use the Admin UI or the API.
- Results are capped (60,000 characters by default) and lists are paginated (50 items at most per page).
- No tool reads or changes API keys, users, tenants or webhooks.
- Every request carries `X-Loomwork-Actor: mcp`. Writes are logged with the actor `mcp`: to stderr in stdio mode,
  and to the API log when served at `/mcp`.

## Use it in code

```ts
import { createLoomworkMcpServer, handleStreamableHttp } from '@loomwork-cms/mcp';

const server = createLoomworkMcpServer({ apiUrl, readToken, writeToken }); // connect any MCP transport
// or, in a Node HTTP handler (stateless: one server per request)
await handleStreamableHttp(req, res, { apiUrl, readToken }, parsedBody);
```

## Develop

```bash
pnpm --filter @loomwork-cms/mcp test        # vitest, against a mocked API
pnpm --filter @loomwork-cms/mcp typecheck
pnpm --filter @loomwork-cms/mcp build       # re-bundles the guide from website/src/content/docs, then tsup
```

MIT licensed.
