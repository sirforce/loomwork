import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { readFile } from 'node:fs/promises';
import { publicChangelog } from './lib/changelog';

/** The developer guide: Markdown in the repository, versioned with the code (never in the CMS). */
const docs = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/docs' }),
  schema: z.object({
    title: z.string(),
    /** Shown in the sidebar when shorter than the title. */
    nav: z.string().optional(),
    description: z.string().max(170),
    updated: z.coerce.date().optional(),
  }),
});

/** The repository's CHANGELOG.md, rendered at /changelog/ at build time. */
const changelog = defineCollection({
  loader: {
    name: 'changelog',
    /** One entry: the file without its own title and its contributor process section (see lib/changelog.ts). */
    load: async ({ store, config, renderMarkdown, generateDigest }) => {
      const body = publicChangelog(await readFile(new URL('../CHANGELOG.md', config.root), 'utf8'));
      store.clear();
      store.set({ id: 'changelog', data: {}, body, rendered: await renderMarkdown(body), digest: generateDigest(body) });
    },
  },
});

/** The specifications (specs/*.md pending, specs/implemented/*.md done), for the roadmap's status table. */
const specs = defineCollection({
  loader: glob({ pattern: ['*.md', 'implemented/*.md'], base: '../specs' }),
});

export const collections = { docs, changelog, specs };
