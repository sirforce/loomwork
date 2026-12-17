# 054: AI agents and MCP for implementors

Status: planned for 1.0 (December 2026)

## Goal

Developers increasingly build with AI coding agents. Loomwork should be the easiest headless CMS for an agent to
implement. Two things make that possible:
- clear agent instructions in every codebase a developer starts from;
- an MCP server that lets the developer's agent see and change their Loomwork content model and content safely.

## 1. Agent instructions (AGENTS.md)

`AGENTS.md` is the cross-tool convention for instructions to coding agents. Each file is short, factual and
specific to its codebase. A `CLAUDE.md` next to each one says only "See AGENTS.md", so tools that read either file
find it.

| File | For | Covers |
|---|---|---|
| `AGENTS.md` (root) | contributors to Loomwork | monorepo layout, commands, test rules (TDD, `_test` databases only), licensing (AGPL server, MIT clients and starters), never naming other CMS products |
| `starters/*/AGENTS.md` | developers who copied a starter | where content is fetched, how page types map to components, adding a page type and component end to end, preview and revalidation, forms rendering, analytics providers, env vars, tests to run, deployment |
| `website/AGENTS.md` | the marketing site | content comes from the Loomwork tenant; docs stay Markdown |
| `packages/*/AGENTS.md` | client, forms, mcp | the public API surface and the compatibility rules |

The scaffolder (spec 055) copies the starter's `AGENTS.md` into every new project.

## 2. `@loomwork/mcp` (MIT)

`packages/mcp` is an MCP server built on the official TypeScript SDK (`@modelcontextprotocol/sdk`, MIT). It runs
two ways:
- **stdio:** `npx @loomwork/mcp`, configured with `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, and optionally
  `LOOMWORK_WRITE_TOKEN`;
- **Streamable HTTP:** mounted by the API at `/mcp`, authenticated with the same bearer keys. It is off by
  default, enabled with `MCP_ENABLED=true`.

**Tools.** Write tools exist only when a write key is configured, and are marked destructive or non-destructive in
their MCP annotations.

| Tool | Key | Purpose |
|---|---|---|
| `describe_content_model` | read | Page types and collections with their field schemas |
| `list_content`, `get_content`, `search_content` | read | Pages, posts and collection items, with `levels`, `locale` and `preview` |
| `get_seo`, `seo_audit` | read / write | Resolved SEO for an item; the site audit |
| `list_forms`, `get_form` | read | Published form definitions |
| `create_page_type`, `update_page_type`, `create_collection` | write | Change the content model, validated first |
| `create_draft`, `update_draft` | write | Create or edit content as a draft (never published directly) |
| `publish` | write | Publish a draft; the tool description tells the agent to ask the user first |
| `upload_media` | write | From a URL or base64, with size limits |
| `form_submissions`, `form_report` | write | Read submissions and reports (personal data: the description says so) |
| `export_content` | write | A Loomwork package for backup or moving content between environments |

**Resources:**
- `loomwork://guide/{page}` (the developer guide as Markdown, from `llms-full.txt`);
- `loomwork://schema/page-types/{slug}` and `loomwork://schema/collections/{key}`;
- `loomwork://openapi` (the API's OpenAPI document).

**Prompts:**
- `implement_page_type` (framework, page type → a component and route following the starter's conventions);
- `model_content` (description → proposed page types and collections);
- `migrate_content` (a source description → a Loomwork package plan);
- `add_form` (a description → a form definition validated with `@loomwork/forms`).

**Safety:**
- read keys never get write tools;
- every write is audited with the actor `mcp`;
- `publish` and deletes need an explicit `confirm: true` argument;
- results are size-capped and paginated;
- no tool can read or change API keys, users or tenants.

**Tests:** each tool against a mocked API (shapes, errors, the write-key gate), plus an end-to-end test against
the e2e stack.

## 3. Documentation

- A website guide page, "Build with AI", covers connecting Claude Code, Cursor and other MCP clients (config
  snippets), what the agent can and can't do, AGENTS.md, and llms.txt and llms-full.txt.
- Every starter README gets an "AI-assisted development" section.
