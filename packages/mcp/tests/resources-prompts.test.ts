import { describe, expect, it } from 'vitest';
import { MODEL, connect } from './helpers.js';
import { GUIDE_PAGES } from '../src/generated/guide.js';
import { checkFormDefinition, FRAMEWORKS, STARTER_RECIPES } from '../src/prompts.js';

const guide = [
  { id: 'index', title: 'Guide', description: 'Start here.', body: 'Welcome.' },
  { id: 'preview', title: 'Preview', description: 'Drafts on your site.', body: '## How\n\nUse a write key.' },
];

const text = (r: { contents: Array<{ text?: string; blob?: string }> }) => r.contents[0]!.text!;

describe('resources', () => {
  it('lists guide pages, schemas and the OpenAPI document', async () => {
    const { client } = await connect(MODEL, { guide });
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);
    expect(uris).toEqual(
      expect.arrayContaining([
        'loomwork://guide/llms-full',
        'loomwork://guide/index',
        'loomwork://guide/preview',
        'loomwork://schema/page-types/service',
        'loomwork://schema/collections/team',
        'loomwork://openapi',
      ])
    );
    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((t) => t.uriTemplate).sort()).toEqual([
      'loomwork://guide/{page}',
      'loomwork://schema/collections/{key}',
      'loomwork://schema/page-types/{slug}',
    ]);
  });

  it('reads a guide page and the whole guide as Markdown', async () => {
    const { client } = await connect({}, { guide });
    const page = await client.readResource({ uri: 'loomwork://guide/preview' });
    expect(page.contents[0]!.mimeType).toBe('text/markdown');
    expect(text(page)).toContain('# Preview');
    expect(text(page)).toContain('URL: https://loomwork.link/docs/preview/');
    const full = text(await client.readResource({ uri: 'loomwork://guide/llms-full' }));
    expect(full).toContain('# Loomwork developer guide');
    expect(full).toContain('## Guide');
    expect(full).toContain('Use a write key.');
    await expect(client.readResource({ uri: 'loomwork://guide/nope' })).rejects.toThrow(/No guide page/);
  });

  it('reads schemas from the API', async () => {
    const { client } = await connect(MODEL);
    const pt = JSON.parse(text(await client.readResource({ uri: 'loomwork://schema/page-types/service' })));
    expect(pt.schema.fields[0].key).toBe('title');
    const col = JSON.parse(text(await client.readResource({ uri: 'loomwork://schema/collections/team' })));
    expect(col.key).toBe('team');
    await expect(client.readResource({ uri: 'loomwork://schema/collections/nope' })).rejects.toThrow(/No collection/);
  });

  it('reads the OpenAPI document from /openapi.json', async () => {
    const { client, calls } = await connect({ 'GET /openapi.json': { openapi: '3.1.0', paths: {} } });
    const doc = JSON.parse(text(await client.readResource({ uri: 'loomwork://openapi' })));
    expect(doc.openapi).toBe('3.1.0');
    expect(calls[0]!.path).toBe('/openapi.json');
  });

  it('bundles the developer guide from the website docs', () => {
    const ids = GUIDE_PAGES.map((p) => p.id);
    expect(ids[0]).toBe('index');
    expect(ids).toEqual(expect.arrayContaining(['quick-start', 'content-modeling', 'delivery-api', 'preview', 'backups']));
    for (const p of GUIDE_PAGES) {
      expect(p.title).not.toBe('');
      expect(p.body).not.toMatch(/^---/);
    }
  });
});

describe('prompts', () => {
  it('lists the four prompts', async () => {
    const { client } = await connect({});
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual(['add_form', 'implement_page_type', 'migrate_content', 'model_content']);
  });

  it('implement_page_type embeds the schema and the starter recipe', async () => {
    const { client } = await connect(MODEL);
    const r = await client.getPrompt({ name: 'implement_page_type', arguments: { framework: 'astro', page_type: 'service' } });
    const t = (r.messages[0]!.content as { text: string }).text;
    expect(t).toContain('"slug": "service"');
    expect(t).toContain(STARTER_RECIPES.astro);
    expect(t).toContain('AGENTS.md');
  });

  it('implement_page_type still works when the type does not exist yet', async () => {
    const { client } = await connect(MODEL);
    const r = await client.getPrompt({ name: 'implement_page_type', arguments: { framework: 'nextjs', page_type: 'nope' } });
    expect((r.messages[0]!.content as { text: string }).text).toMatch(/not found.*create_page_type/);
  });

  it('has a recipe for every framework', () => {
    for (const f of FRAMEWORKS) expect(STARTER_RECIPES[f].length).toBeGreaterThan(200);
  });

  it('model_content and migrate_content tell the agent to ask before writing', async () => {
    const { client } = await connect({});
    const m = await client.getPrompt({ name: 'model_content', arguments: { description: 'A coffee shop with locations and a menu' } });
    const mt = (m.messages[0]!.content as { text: string }).text;
    expect(mt).toContain('A coffee shop with locations and a menu');
    expect(mt).toMatch(/wait for the user to agree/);
    const g = await client.getPrompt({ name: 'migrate_content', arguments: { source: 'A folder of Markdown files' } });
    const gt = (g.messages[0]!.content as { text: string }).text;
    expect(gt).toContain('loomwork-package');
    expect(gt).toMatch(/dry_run/);
  });

  it('add_form validates a draft definition with @loomwork-cms/forms', async () => {
    const { client } = await connect({});
    const good = JSON.stringify({ fields: [{ key: 'email', type: 'email', label: 'Email', required: true }] });
    const bad = JSON.stringify({ fields: [{ key: 'Email', type: 'nope' }] });
    const ok = await client.getPrompt({ name: 'add_form', arguments: { description: 'Newsletter', definition: good } });
    expect((ok.messages[0]!.content as { text: string }).text).toContain('is VALID');
    const no = await client.getPrompt({ name: 'add_form', arguments: { description: 'Newsletter', definition: bad } });
    const nt = (no.messages[0]!.content as { text: string }).text;
    expect(nt).toContain('has problems');
    expect(nt).toContain('unknown type "nope"');
    const none = await client.getPrompt({ name: 'add_form', arguments: { description: 'Newsletter' } });
    expect((none.messages[0]!.content as { text: string }).text).toMatch(/validate it by calling this prompt again/);
  });

  it('checkFormDefinition reports invalid JSON', () => {
    expect(checkFormDefinition('{').ok).toBe(false);
    expect(checkFormDefinition('{').errors[0]).toMatch(/not valid JSON/);
  });
});
