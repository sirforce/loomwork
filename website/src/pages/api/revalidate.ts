import type { APIRoute } from 'astro';
import { LOOMWORK_WEBHOOK_SECRET } from 'astro:env/server';
import { cache } from '../../lib/cms';
import { handleRevalidate } from '../../lib/cms/revalidate';

/** Loomwork webhook: verify the signature (LOOMWORK_WEBHOOK_SECRET) and clear the content cache. */
export const POST: APIRoute = ({ request }) => handleRevalidate(request, { secret: LOOMWORK_WEBHOOK_SECRET, invalidate: () => cache.invalidate() });
