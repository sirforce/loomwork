import { draftMode } from 'next/headers';
import { redirect } from 'next/navigation';
import { config } from '@/lib/config';
import { safeRedirectPath } from '@/lib/loomwork/urls';

/** Turn draft mode off and go back to the published page. */
export async function GET(request: Request) {
  (await draftMode()).disable();
  const path = new URL(request.url).searchParams.get('path') ?? '/';
  redirect(safeRedirectPath(path, config.siteUrl));
}
