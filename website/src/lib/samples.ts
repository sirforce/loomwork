/**
 * The sample packages published under /samples/ (written before each build by scripts/prepare-samples.mjs).
 */
import index from '../generated/samples.json';

export interface SampleEntry {
  name: string;
  set: string;
  description: string;
  starter: string | null;
  fictional: boolean;
  counts: Record<string, number>;
  size: number;
  url: string;
  preview_image: string | null;
  sha256: string;
}

export const SAMPLES: SampleEntry[] = (index as { samples: SampleEntry[] }).samples;
export const hasSample = (set: string) => SAMPLES.some((s) => s.set === set);
export const formatSize = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
