/**
 * Where sample packages come from (spec 058 §4): a local folder (`SAMPLES_DIR`, for offline installs and the demo
 * stack) or the published index (`SAMPLES_INDEX_URL`, default https://www.loomwork.link/samples/index.json).
 * Server only.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_SAMPLES_INDEX_URL, SampleError, parseSampleIndex, type SampleEntry, type SampleIndex } from './index-format';

type Env = Record<string, string | undefined>;
type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export const DEFAULT_SAMPLES_MAX_BYTES = 64 * 1024 * 1024;
const INDEX_TIMEOUT_MS = 10_000;
const PACKAGE_TIMEOUT_MS = 120_000;
const INDEX_MAX_BYTES = 1024 * 1024;
const CACHE_TTL_MS = 5 * 60 * 1000;
const PACKAGE_SUFFIX = '.loomwork.json';
const PREVIEW_SUFFIX = '.preview.png';

/** Largest package the gallery downloads: `SAMPLES_MAX_BYTES` when a positive whole number, else 64 MiB (packages carry video and audio inline). */
export function samplesMaxBytes(env: Env = process.env): number {
  const raw = env.SAMPLES_MAX_BYTES?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_SAMPLES_MAX_BYTES;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_SAMPLES_MAX_BYTES;
}

export function samplesDir(env: Env = process.env): string | null {
  const dir = env.SAMPLES_DIR?.trim();
  return dir ? path.resolve(dir) : null;
}

export interface LoadedSampleIndex {
  source: 'dir' | 'url';
  /** The folder or index URL */
  location: string;
  index: SampleIndex;
}

const cache = new Map<string, { at: number; value: LoadedSampleIndex }>();

export function clearSampleIndexCache(): void {
  cache.clear();
}

const sha256 = (bytes: Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');
const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);

function packageCounts(pkg: Record<string, unknown>): Record<string, number> {
  return {
    pages: len(pkg.pages),
    posts: len(pkg.posts),
    items: len(pkg.collection_items),
    media: len(pkg.media),
    forms: len(pkg.forms),
    page_types: len(pkg.page_types),
    collections: len(pkg.collections),
    authors: len(pkg.authors),
    redirects: len(pkg.redirects),
  };
}

async function exists(file: string): Promise<boolean> {
  return fs.stat(file).then(
    (s) => s.isFile(),
    () => false
  );
}

/** Index entries for the packages in a folder that has no index.json. Unreadable packages are left out. */
async function entriesFromDir(dir: string): Promise<unknown[]> {
  const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(PACKAGE_SUFFIX)).sort();
  const entries: unknown[] = [];
  for (const file of names) {
    const set = file.slice(0, -PACKAGE_SUFFIX.length);
    try {
      const bytes = await fs.readFile(path.join(dir, file));
      const pkg = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
      const site = (pkg.site ?? {}) as Record<string, unknown>;
      const source = (pkg.source ?? {}) as Record<string, unknown>;
      const preview = `${set}${PREVIEW_SUFFIX}`;
      entries.push({
        name: (typeof site.name === 'string' && site.name) || (typeof source.name === 'string' && source.name) || set,
        set,
        description: typeof site.description === 'string' ? site.description : '',
        starter: null,
        counts: packageCounts(pkg),
        size: bytes.length,
        preview_image: (await exists(path.join(dir, preview))) ? preview : null,
        sha256: sha256(bytes),
        url: file,
      });
    } catch {
      // not a readable package: leave it out of the gallery
    }
  }
  return entries;
}

async function fetchWithTimeout(fetchImpl: FetchImpl, url: string, ms: number): Promise<Response> {
  try {
    return await fetchImpl(url, { signal: AbortSignal.timeout(ms), headers: { Accept: 'application/json' } });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new SampleError(502, `Couldn't reach ${url}: ${reason}`);
  }
}

/** Read a response body, stopping with a 413 once it passes `max` bytes. */
async function readLimited(res: Response, max: number, what: string): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) throw tooLarge(what, max);
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw tooLarge(what, max);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const tooLarge = (what: string, max: number) =>
  new SampleError(413, `${what} is larger than the ${mb(max)} limit (SAMPLES_MAX_BYTES).`);

/** The gallery index: from SAMPLES_DIR when set, else from SAMPLES_INDEX_URL. Cached for five minutes. */
export async function loadSampleIndex(
  options: { env?: Env; fetchImpl?: FetchImpl; now?: number } = {}
): Promise<LoadedSampleIndex> {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  const dir = samplesDir(env);
  const location = dir ?? (env.SAMPLES_INDEX_URL?.trim() || DEFAULT_SAMPLES_INDEX_URL);
  const key = `${dir ? 'dir' : 'url'}:${location}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.value;

  let value: LoadedSampleIndex;
  if (dir) {
    const indexFile = path.join(dir, 'index.json');
    const base = pathToFileURL(indexFile).href;
    const doc = (await exists(indexFile))
      ? await fs.readFile(indexFile, 'utf8')
      : { version: 1, generated_at: null, samples: await entriesFromDir(dir) };
    value = { source: 'dir', location: dir, index: parseSampleIndex(doc, base) };
  } else {
    const fetchImpl = options.fetchImpl ?? (fetch as FetchImpl);
    const res = await fetchWithTimeout(fetchImpl, location, INDEX_TIMEOUT_MS);
    if (!res.ok) throw new SampleError(502, `The sample index at ${location} answered ${res.status}.`);
    const text = (await readLimited(res, INDEX_MAX_BYTES, 'The sample index')).toString('utf8');
    value = { source: 'url', location, index: parseSampleIndex(text, location) };
  }
  cache.set(key, { at: now, value });
  return value;
}

/** One sample by set, or a 404. */
export async function findSample(set: string, options: Parameters<typeof loadSampleIndex>[0] = {}): Promise<SampleEntry> {
  const { index } = await loadSampleIndex(options);
  const entry = index.samples.find((s) => s.set === set);
  if (!entry) throw new SampleError(404, `There is no sample "${set}" in the gallery.`);
  return entry;
}

/** A file URL's path when it lies inside SAMPLES_DIR, else a 400. */
export function localSamplePath(fileUrl: string, env: Env = process.env): string {
  const dir = samplesDir(env);
  if (!dir) throw new SampleError(400, 'Local sample files are only read when SAMPLES_DIR is set.');
  const file = path.resolve(fileURLToPath(fileUrl));
  if (!file.startsWith(dir + path.sep)) throw new SampleError(400, 'That sample file is outside SAMPLES_DIR.');
  return file;
}

/**
 * The package's bytes, read from SAMPLES_DIR or downloaded, after checking the size limit and the index's sha256.
 * A mismatch is a 422 and nothing should be imported.
 */
export async function fetchSamplePackage(
  entry: SampleEntry,
  options: { env?: Env; fetchImpl?: FetchImpl } = {}
): Promise<Buffer> {
  const env = options.env ?? process.env;
  const max = samplesMaxBytes(env);
  const what = `The "${entry.set}" package`;
  if (entry.size > max) throw tooLarge(what, max);

  let bytes: Buffer;
  if (entry.url.startsWith('file:')) {
    const file = localSamplePath(entry.url, env);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile()) throw new SampleError(404, `${what} is missing from SAMPLES_DIR.`);
    if (stat.size > max) throw tooLarge(what, max);
    bytes = await fs.readFile(file);
  } else {
    const fetchImpl = options.fetchImpl ?? (fetch as FetchImpl);
    const res = await fetchWithTimeout(fetchImpl, entry.url, PACKAGE_TIMEOUT_MS);
    if (!res.ok) throw new SampleError(502, `Downloading ${what.toLowerCase()} failed (${res.status}).`);
    bytes = await readLimited(res, max, what);
  }

  if (sha256(bytes) !== entry.sha256) {
    throw new SampleError(
      422,
      `${what} doesn't match its published checksum (sha256), so it may be damaged or altered. Nothing was imported.`
    );
  }
  return bytes;
}
