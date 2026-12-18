import { draftMode } from 'next/headers';
import { redirect } from 'next/navigation';
import { config } from '@/lib/config';
import { isPlaceholderSecret, secretsEqual } from '@/lib/loomwork/security';
import { safeRedirectPath } from '@/lib/loomwork/urls';

/**
 * Turn on draft mode: /api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about
 * While it's on, pages fetch drafts with the preview (write) key on the server.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const secret = url.searchParams.get('secret');
  if (
    !config.previewSecret ||
    !config.previewToken ||
    isPlaceholderSecret(config.previewSecret) ||
    !secretsEqual(secret, config.previewSecret)
  ) {
    return new Response('Invalid preview secret', { status: 401 });
  }
  const path = url.searchParams.get('path') ?? url.searchParams.get('slug') ?? '/';
  (await draftMode()).enable();
  redirect(safeRedirectPath(path, config.siteUrl));
}
