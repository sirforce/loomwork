import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { svgToPng } from '../lib/og';

export const prerender = true;

/** 512px app icon from the brand kit, for Organization.logo in JSON-LD. */
export const GET: APIRoute = async () => {
  const svg = readFileSync(join(process.cwd(), 'public', 'favicon.svg'), 'utf8');
  return new Response(new Uint8Array(await svgToPng(svg, 512)), { headers: { 'Content-Type': 'image/png' } });
};
