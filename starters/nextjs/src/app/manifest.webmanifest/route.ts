import { getPublishedIndex } from '@/lib/cms';
import { resolveTheme, themeManifest } from '@/lib/loomwork/theme';

/** The web app manifest: the site's name and its theme's colours (spec 060). */
export const dynamic = 'force-dynamic';
export async function GET() {
  const index = await getPublishedIndex().catch(() => null);
  const body = themeManifest(resolveTheme(index?.site.theme), { name: index?.name ?? 'Loomwork site', icon: index?.logo ?? null });
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}
