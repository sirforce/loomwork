import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { GetPromptResult } from '@modelcontextprotocol/sdk/types.js';
import { validateDefinition, type FormDefinition } from '@loomwork-cms/forms';
import { z } from 'zod';
import type { Context } from './context.js';

export const FRAMEWORKS = ['nextjs', 'astro', 'nuxt', 'sveltekit', 'aspnetcore'] as const;
export type Framework = (typeof FRAMEWORKS)[number];

/** How each starter maps a page type to a component (kept in step with starters/<name>/AGENTS.md). */
export const STARTER_RECIPES: Record<Framework, string> = {
  nextjs: [
    'Next.js starter (App Router). Types without a component render with the generic "detail" view.',
    '- src/lib/loomwork/page-model.ts: add a variant to the PageModel union and, in buildPageModel under case "page", a branch `if (page.page_type === "<type>") return withChrome({ view: "<type>", seo, ... })` before the home/landing/sections checks. Build view data from page.fields with the helpers in src/lib/loomwork/content.ts (img, href, formatDate, describeFields, sectionsOf, heroView).',
    '- Component in src/components/Views.tsx (or its own file); register it with a `case` in Body in src/components/PageRenderer.tsx.',
    '- Page types are discovered from published pages, or LOOMWORK_PAGE_TYPES for a type with none yet; set seo.url_pattern on the type.',
    '- Test in tests/unit/ (buildPageModel with a fake DataSource, renderToStaticMarkup(<PageRenderer model={...} />)); run the package test and typecheck scripts.',
  ].join('\n'),
  astro: [
    'Astro starter. Types without a component render with the generic "detail" view.',
    '- src/lib/loomwork/page-model.ts: add a PageModel variant and a buildPageModel branch for the page type (data from page.fields with the src/lib/loomwork/content.ts helpers).',
    '- Component src/components/<Type>Page.astro; register it in src/components/PageBody.astro with `{m.view === "<type>" && <TypePage ... />}`.',
    '- Page types are discovered from published pages, or LOOMWORK_PAGE_TYPES; set seo.url_pattern on the type.',
    '- Test in tests/unit/ (build the model with a fake DataSource, render PageBody with experimental_AstroContainer); run the package test and typecheck scripts.',
  ].join('\n'),
  nuxt: [
    'Nuxt starter. The loader reads page type schemas from the API, so routes and generic rendering already work.',
    '- Component app/components/pages/<Type>Page.vue with props view (Extract<View, { kind: "page" }>) and chrome (Chrome) from shared/loomwork/types.ts. Data: view.hero, view.details (resolved FieldView[] by key), view.sections, view.listings; for raw values extend pageView() in shared/loomwork/loader.ts and the View type.',
    '- Register it in app/components/ContentView.vue inside the view.kind === "page" branch with v-if="view.pageType === \'<type>\'", the existing blocks under v-else.',
    '- Custom sections: app/components/sections/X.vue, registered in byType in app/components/SectionList.vue.',
    '- Test in tests/render.test.ts (add the type and a page to loadPack(), stub fetch with fakeApi, createLoader(...).load(url), render ContentView); run the package test and typecheck scripts.',
  ].join('\n'),
  sveltekit: [
    'SvelteKit starter. Page type schemas are read from the API, so routes and generic rendering already work.',
    '- Component src/lib/components/pages/<Type>Page.svelte with props view (Extract<View, { kind: "page" }>) and chrome from #lib/loomwork/types. Data: view.hero, view.details by key, view.sections; for raw values extend pageView() in src/lib/server/loomwork/loader.ts and View in src/lib/loomwork/types.ts.',
    '- Register it in src/lib/components/ContentView.svelte inside {#if view.kind === "page"} with {#if view.pageType === "<type>"} ... {:else} existing blocks {/if}.',
    '- Custom sections: src/lib/components/sections/X.svelte, registered in byType in SectionList.svelte.',
    '- Test in tests/render.test.ts (loadPack() + fakeApi + loader.load, render with svelte/server); run the package test and check scripts.',
  ].join('\n'),
  aspnetcore: [
    'ASP.NET Core starter (Razor Pages). The schema is read at runtime, so the generic PageRenderer already renders the type.',
    '- Add src/Loomwork.Starter/Rendering/<Type>Renderer.cs: `public static string Render(JsonObject fields, ContentTypeDef? def, string title, RenderContext ctx)`; read values with Html.Str(fields, "key"), encode with Html.E / Html.Url, images with Img.Tag(...), remaining fields with FieldRenderer.Fields(...).',
    '- Register it in ContentPage in src/Loomwork.Starter/Pages/Site.cshtml.cs: use it instead of PageRenderer.Render when type == "<type>" (fields are already reference-expanded; def is schema.PageType(type)).',
    '- Custom sections: a new case in the switch in Rendering/SectionRenderer.cs.',
    '- Test: a [Fact] in tests/Loomwork.Starter.Tests/RendererTests.cs with JsonNode.Parse(...)!.AsObject(); run dotnet test Loomwork.Starter.slnx.',
  ].join('\n'),
};

const user = (text: string): GetPromptResult => ({ messages: [{ role: 'user', content: { type: 'text', text } }] });

const FIELD_TYPES_NOTE =
  'Field types: short_text, long_text, wysiwyg (HTML), number, date, dropdown (options), boolean, media, reference (reference_type page|collection with page_type or collection_key; multiple for lists), repeater (fields: the fields of each entry), and for page types only component (component: a key of the type\'s components) and component_picker (components: the keys it offers), with the blocks taken from the component library (list_components, create_component) or defined in the type\'s components. Field keys are lowercase snake_case.';

/** Parse a definition argument (JSON) and validate it with @loomwork-cms/forms. */
export function checkFormDefinition(raw: string): { ok: boolean; errors: string[] } {
  let def: unknown;
  try {
    def = JSON.parse(raw);
  } catch (e) {
    return { ok: false, errors: [`not valid JSON: ${(e as Error).message}`] };
  }
  return validateDefinition(def as FormDefinition);
}

export function registerPrompts(server: McpServer, ctx: Context): void {
  server.registerPrompt(
    'implement_page_type',
    {
      title: 'Implement a page type in a site',
      description: "Writes the component and route for a Loomwork page type, following the starter's conventions.",
      argsSchema: {
        framework: z.enum(FRAMEWORKS).describe('The starter the site was built from.'),
        page_type: z.string().min(1).describe('The page type slug, e.g. "service".'),
      },
    },
    async ({ framework, page_type }) => {
      let schema = '(not found: run describe_content_model, or create the type first with create_page_type)';
      try {
        const t = (await ctx.client.schema.pageTypes()).find((p) => p.slug === page_type);
        if (t) schema = JSON.stringify({ slug: t.slug, name: t.name, schema: t.schema }, null, 2);
      } catch (e) {
        schema = `(could not load the schema: ${(e as Error).message})`;
      }
      return user(
        [
          `Implement the Loomwork page type "${page_type}" in this ${framework} site.`,
          '',
          'Page type schema:',
          '```json',
          schema,
          '```',
          '',
          'How this starter maps page types to components:',
          STARTER_RECIPES[framework],
          '',
          'Steps:',
          '1. Read AGENTS.md in this project first; follow its conventions over anything here.',
          `2. Fetch a real example with list_content (type "page", page_type "${page_type}") and get_content, so the component handles real data (empty optional fields, references, media).`,
          '3. Write the component: render every field with a semantic element, images with alt text and width/height, rich text (wysiwyg) as sanitised HTML the way the starter already does.',
          "4. Register it so pages of this type use it, keeping the generic fallback for other types. Keep the SEO head from the API's seo block.",
          '5. Add or extend a test with a fixture shaped like the real data, run the tests and the type check, and fix what fails.',
          '6. Summarise the files you changed. Do not publish or change content in Loomwork unless the user asks.',
        ].join('\n')
      );
    }
  );

  server.registerPrompt(
    'model_content',
    {
      title: 'Model content',
      description: 'Turns a description of a site or app into proposed Loomwork page types and collections.',
      argsSchema: { description: z.string().min(1).describe('What the site or app needs, in plain words.') },
    },
    async ({ description }) =>
      user(
        [
          'Propose a Loomwork content model for this:',
          '',
          description,
          '',
          'First call describe_content_model and reuse what already exists. Then propose:',
          '- page types (for routable pages with their own layout: slug, name, fields, SEO url_pattern and schema_type);',
          '- collections (for lists of small items without their own page or with a simple one: key, name, fields);',
          '- whether blog posts (fixed schema) cover any of it.',
          '',
          FIELD_TYPES_NOTE,
          'Prefer references over duplicated data, and few, well-named fields over many. Mark only truly required fields as required.',
          '',
          'Present the proposal as a table per type and wait for the user to agree. Only then create it (write key), in a development environment: blocks that several page types share first with create_component, then create_page_type and create_collection. Change what exists with update_page_type, update_collection and update_component, which tell what a change does to content before saving it. Never publish content without the user asking.',
        ].join('\n')
      )
  );

  server.registerPrompt(
    'migrate_content',
    {
      title: 'Plan a content migration',
      description: 'Turns a description of existing content (a site, files, a database export) into a plan for a Loomwork package import.',
      argsSchema: { source: z.string().min(1).describe('Where the content is now and what it looks like.') },
    },
    async ({ source }) =>
      user(
        [
          'Plan moving this content into Loomwork:',
          '',
          source,
          '',
          'Loomwork imports packages (JSON, format "loomwork-package", version 1) through the Admin UI or POST /v2/admin/import/ (modes merge, skip_existing, replace, and update_media to refresh existing media files and their references only; dry_run first). A package has page_types, collections, authors, categories, tags, pages (slug, page_type, status, versions per locale with title, fields, seo), posts (slug, author, categories, tags, versions with title, body HTML, summary, featured_image), collection_items (collection, ref, versions with fields), media (ref, filename, url or inline data) and redirects (from, to, status). Content refers to other content by slug or key, so packages move between environments.',
          'To see the exact shape, call export_content with a small selection (e.g. ["page_types", "collections"] or one page) and read the result; read loomwork://guide/backups for the format.',
          '',
          'Produce:',
          '1. A mapping table from the source types and fields to Loomwork page types, collections and posts (use describe_content_model; propose new types with model_content if needed).',
          '2. Rules for slugs, rich text (HTML), dates, media (keep URLs; upload_media for files the user provides), authors and taxonomy, and redirects from old URLs.',
          '3. A small script plan (language of the user\'s choice) that writes the package, and a dry_run import before the real one.',
          'Import into a development environment first. Do not publish or import anything without the user agreeing.',
        ].join('\n')
      )
  );

  server.registerPrompt(
    'add_form',
    {
      title: 'Design a form',
      description:
        'Turns a description into a Loomwork form definition (fields, conditional logic, steps, endings). Pass a draft definition as JSON to have it validated with @loomwork-cms/forms.',
      argsSchema: {
        description: z.string().min(1).describe('What the form should collect and do.'),
        definition: z.string().optional().describe('Optional: a draft FormDefinition as JSON, to validate.'),
      },
    },
    async ({ description, definition }) => {
      const check = definition ? checkFormDefinition(definition) : null;
      return user(
        [
          'Design a Loomwork form for this:',
          '',
          description,
          '',
          'A form definition is JSON: { "version": 1, "layout": "single" | "steps", "fields": [...], "steps"?: [...], "endings"?: [...] }.',
          '- Field: { key (lowercase snake_case), type, label, help?, placeholder?, required?, options? [{ value, label, score? }], validation? { min, max, min_length, max_length, pattern, min_choices, max_choices }, show_if?, width? ("full", "half", "third", …) }.',
          '- Input types: short_text, long_text, email, phone, url, number, date, time, single_choice, multi_choice, dropdown, yes_no, rating, nps, scale, consent, file, name, address, calculation (formula like "{guests} * 45"), hidden (source "query"). Display types: statement, heading, section (with text).',
          '- Conditions (show_if, step jumps, endings): { field, op, value } with op eq, neq, in, nin, gt, gte, lt, lte, contains, not_contains, empty, not_empty; combine with { all: [...] } or { any: [...] }.',
          '- Steps: { id, title?, fields: [keys], next?: [{ when, goto }] }. Endings: { id, title?, message?, body?, button?: { label, url }, page?, redirect_url?, when? }. After sending, an ending is shown in place of the form; or with page (a reference to a page of the site, /v2/pages/<page type>/<slug>/, * as the type of a single page) the respondent goes to that page and sees the ending at the top of it; or with redirect_url (an http(s) URL) the respondent leaves and sees no ending. Never both page and redirect_url. message is plain text. body is rich text shown instead of it (only p, br, strong, b, em, i, u, a with href, ul, ol, li, h3, h4, blockquote; no other tags or attributes; merge tags like {name} in text only, never in an href). button.url is an http(s) URL or a path starting with one /, with merge tags only in its path or query.',
          'Ask only for the personal data the purpose needs, and add a consent field when the form collects personal data for follow-up.',
          '',
          check
            ? check.ok
              ? 'The draft definition you passed is VALID according to @loomwork-cms/forms validateDefinition.'
              : `The draft definition you passed has problems (from @loomwork-cms/forms validateDefinition):\n- ${check.errors.join('\n- ')}\nFix them and validate again (call this prompt with the new definition).`
            : 'When you have a draft, validate it by calling this prompt again with the definition argument (JSON).',
          '',
          'Then show it to the user. Create the form in the Admin UI (Content, Forms: paste the JSON or use the builder), where routing, notifications and Turnstile are set; render it on the site with get_form and @loomwork-cms/forms as the starter does.',
        ].join('\n')
      );
    }
  );
}
