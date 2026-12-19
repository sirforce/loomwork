import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageRenderer } from '@/components/PageRenderer';
import { formFor, loadContent } from '@/lib/content-route';
import { toMetadata } from '@/lib/metadata';
import { activeMember, loadMemberContent } from '@/lib/members-content';

type Params = { lang: string; path?: string[] };

/**
 * The site for a signed-in member. `src/proxy.ts` sends a request here, in place of the cached page, when it
 * carries a member's cookie. Rendered for each request and never cached: the content depends on who is asking.
 * A cookie that is no longer good (expired, edited), or one whose token the API refuses (the signing secret was
 * replaced or removed), gets the public page, as anyone would: it must not turn the site into a wall of 404s.
 */
const load = async (lang: string, path: string[] | undefined) => ((await activeMember()) ? loadMemberContent(lang, path) : loadContent(lang, path));

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { lang, path } = await params;
  const model = await load(lang, path);
  return model ? toMetadata(model.seo) : {};
}

export default async function MemberPage({ params }: { params: Promise<Params> }) {
  const { lang, path } = await params;
  const model = await load(lang, path);
  if (!model) notFound();
  return <PageRenderer model={model} form={await formFor(model)} />;
}
