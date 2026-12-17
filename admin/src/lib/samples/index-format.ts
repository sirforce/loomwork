/**
 * The sample gallery index (spec 058 §4), as written by `pnpm samples:index` and published at
 * https://www.loomwork.link/samples/index.json and on GitHub releases.
 */
import { z } from 'zod';

export const DEFAULT_SAMPLES_INDEX_URL = 'https://www.loomwork.link/samples/index.json';

/** A problem with the gallery, with the HTTP status the Admin routes answer with. */
export class SampleError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'SampleError';
  }
}

export interface SampleEntry {
  name: string;
  set: string;
  description: string;
  starter: string | null;
  counts: Record<string, number>;
  size: number;
  /** Absolute URL (http(s) or file) or null */
  preview_image: string | null;
  /** Lowercase hex */
  sha256: string;
  /** Absolute URL (http(s) or file) */
  url: string;
}

export interface SampleIndex {
  version: 1;
  generated_at: string | null;
  samples: SampleEntry[];
}

/** What the browser gets: no file paths, previews it can load. */
export interface PublicSample extends Omit<SampleEntry, 'url'> {
  download_url: string | null;
}

const SET = /^[a-z0-9][a-z0-9-]{0,99}$/;
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'file:']);

const entrySchema = z.object({
  name: z.string().trim().min(1).max(200),
  set: z.string().regex(SET),
  description: z.string().max(2000).optional().nullable(),
  starter: z.string().max(50).optional().nullable(),
  counts: z.record(z.string(), z.number().int().nonnegative()).optional().nullable(),
  size: z.number().int().nonnegative(),
  preview_image: z.string().max(2000).optional().nullable(),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  url: z.string().min(1).max(2000),
});

const indexSchema = z.object({
  version: z.literal(1),
  generated_at: z.string().optional().nullable(),
  samples: z.array(z.unknown()),
});

function resolve(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    return ALLOWED_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Validate an index document. Relative `url` and `preview_image` values resolve against `baseUrl` (the index's own
 * URL). Invalid entries, and later entries for a set already listed, are dropped; a document that isn't a version 1
 * index throws a 502 SampleError.
 */
export function parseSampleIndex(json: unknown, baseUrl: string): SampleIndex {
  let doc = json;
  if (typeof json === 'string') {
    try {
      doc = JSON.parse(json);
    } catch {
      throw new SampleError(502, 'The sample index is not valid JSON.');
    }
  }
  const parsed = indexSchema.safeParse(doc);
  if (!parsed.success) throw new SampleError(502, 'The sample index is not a version 1 Loomwork sample index.');

  const samples: SampleEntry[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.data.samples) {
    const e = entrySchema.safeParse(raw);
    if (!e.success || seen.has(e.data.set)) continue;
    const url = resolve(e.data.url, baseUrl);
    if (!url) continue;
    const preview = e.data.preview_image ? resolve(e.data.preview_image, baseUrl) : null;
    seen.add(e.data.set);
    samples.push({
      name: e.data.name,
      set: e.data.set,
      description: e.data.description ?? '',
      starter: e.data.starter ?? null,
      counts: e.data.counts ?? {},
      size: e.data.size,
      preview_image: preview,
      sha256: e.data.sha256.toLowerCase(),
      url,
    });
  }
  return { version: 1, generated_at: parsed.data.generated_at ?? null, samples };
}

/** The browser's view of an entry: file previews go through the Admin, file paths stay on the server. */
export function toPublicSample(entry: SampleEntry): PublicSample {
  const { url, ...rest } = entry;
  const isFile = (u: string | null) => !!u && u.startsWith('file:');
  return {
    ...rest,
    preview_image: isFile(entry.preview_image) ? `/api/samples/${entry.set}/preview` : entry.preview_image,
    download_url: isFile(url) ? null : url,
  };
}
