/**
 * Sample downloads for www.loomwork.link/samples/ (spec 058 §4): copies the built sample packages
 * (samples/dist/*.loomwork.json, from `pnpm samples:build`) into the site with a preview image each and an
 * index.json the Admin UI's "Sample content" gallery reads (SAMPLES_INDEX_URL).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The starter each sample set is deployed with on loomwork.link. */
export const STARTER_FOR = {
  'ember-and-oak': 'nextjs',
  'wayfarer-journal': 'astro',
  'harbor-table': 'nuxt',
  relay: 'sveltekit',
  'northlight-studio': 'aspnetcore',
  'halcyon-hart': 'sveltekit',
  volta: 'astro',
  'loomwork-site': 'astro',
};

const COUNTED = ['page_types', 'collections', 'pages', 'posts', 'collection_items', 'media', 'forms'];

/** The media file to preview a package with: og-home.png, else the site's default share image. */
function previewMedia(pkg) {
  const media = Array.isArray(pkg.media) ? pkg.media : [];
  return media.find((m) => m.ref === 'og-home.png') ?? media.find((m) => m.url && m.url === pkg.site?.default_og_image) ?? null;
}

const previewExt = (m) => (/\.(png|jpe?g|webp)$/i.exec(m?.ref ?? '')?.[0] ?? '.png').toLowerCase();

/** An index.json entry for one package (`json` is the package file's text). */
export function describePackage({ slug, json, meta = {} }) {
  const pkg = JSON.parse(json);
  const counts = Object.fromEntries(COUNTED.map((k) => [k, Array.isArray(pkg[k]) ? pkg[k].length : 0]));
  return {
    name: meta.name ?? pkg.site?.name ?? slug,
    set: slug,
    description: meta.description ?? '',
    starter: STARTER_FOR[slug] ?? null,
    fictional: meta.fictional !== false,
    counts,
    size: Buffer.byteLength(json),
    url: `/samples/${slug}.loomwork.json`,
    preview_image: previewMedia(pkg)?.data ? `/samples/${slug}${previewExt(previewMedia(pkg))}` : null,
    sha256: createHash('sha256').update(json).digest('hex'),
    format: pkg.format,
    version: pkg.version,
  };
}

/** Copy every package and its preview into `outDir` and write `outDir/index.json`. Returns the index. */
export function prepareSamples({ distDir, setsDir, outDir, generatedAt = new Date().toISOString() }) {
  const files = existsSync(distDir) ? readdirSync(distDir).filter((f) => f.endsWith('.loomwork.json')).sort() : [];
  if (!files.length) throw new Error(`No sample packages in ${distDir}: run \`pnpm samples:build\` first.`);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const samples = files.map((file) => {
    const slug = file.replace(/\.loomwork\.json$/, '');
    const json = readFileSync(join(distDir, file), 'utf8');
    const packFile = join(setsDir, slug, 'content', 'pack.json');
    const meta = existsSync(packFile) ? JSON.parse(readFileSync(packFile, 'utf8')) : {};
    const entry = describePackage({ slug, json, meta });
    copyFileSync(join(distDir, file), join(outDir, file));
    const preview = previewMedia(JSON.parse(json));
    if (preview?.data) writeFileSync(join(outDir, `${slug}${previewExt(preview)}`), Buffer.from(preview.data, 'base64'));
    return entry;
  });
  const index = { format: 'loomwork-samples-index', version: 1, generated_at: generatedAt, samples };
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 2));
  return index;
}
