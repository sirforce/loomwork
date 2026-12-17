/** What the pages load: CMS pages with the collections their sections list, posts and quick starts. */
import { LOOMWORK_LINK_ORIGINS } from 'astro:env/server';
import { parseLinkOrigins, rewriteOrigin } from '../link-origins';
import { getItems, getPage, getPages, getPost, getPosts } from './index';
import {
  demoView,
  faqView,
  featureView,
  frameworkView,
  pageView,
  postView,
  quickStartView,
  refId,
  sortItems,
  videoView,
  type DemoView,
  type FaqView,
  type FeatureView,
  type FrameworkView,
  type PageLike,
  type PageView,
  type PostView,
  type QuickStartView,
  type Section,
  type VideoView,
} from './model';
import { CMS_ROUTES, QUICK_START_TYPE } from '../routes';
import { postNeighbours, type PostNav, type PostNavLink } from '../loomwork/post-nav';

export interface SectionData {
  features: FeatureView[];
  frameworks: FrameworkView[];
  demos: DemoView[];
  faqs: FaqView[];
  videos: VideoView[];
}

export const EMPTY_DATA: SectionData = { features: [], frameworks: [], demos: [], faqs: [], videos: [] };

/** The product videos (collection `videos`); none when the collection doesn't exist yet. */
export const loadVideos = async (): Promise<VideoView[]> =>
  sortItems(await getItems('videos').catch(() => [])).flatMap((i) => videoView(i) ?? []);
/** Features, with the video each one shows on /features/ when `videos` are given. */
export const loadFeatures = async (videos: VideoView[] = []) => sortItems(await getItems('features')).map((i) => featureView(i, videos));
export const loadFrameworks = async () => sortItems(await getItems('frameworks')).map(frameworkView);
export async function loadDemos(): Promise<DemoView[]> {
  const [demos, frameworks] = await Promise.all([getItems('demos'), getItems('frameworks')]);
  return sortItems(demos).map((d) => localDemo(demoView(d, frameworks)));
}

/** Demo links go to the local showcase's ports when LOOMWORK_LINK_ORIGINS maps their hosts (see link-origins.ts). */
function localDemo(d: DemoView): DemoView {
  return { ...d, url: rewriteOrigin(d.url, parseLinkOrigins(LOOMWORK_LINK_ORIGINS)) };
}
export const loadFaqs = async () => sortItems(await getItems('faqs')).map(faqView);

/** The collections a page's sections show (only those it needs). */
export async function sectionData(sections: Section[], extra: Array<keyof SectionData> = []): Promise<SectionData> {
  const need = new Set<string>(extra);
  for (const s of sections) {
    if (s.type === 'collection_list' && typeof s.fields.collection === 'string') need.add(s.fields.collection);
    if (s.type === 'faq_list') need.add('faqs');
    if (s.type === 'video') need.add('videos');
    // The detailed feature list shows each feature's video
    if (s.type === 'collection_list' && s.fields.collection === 'features' && s.fields.layout === 'detailed') need.add('videos');
  }
  const videos = need.has('videos') ? await loadVideos() : [];
  const [features, frameworks, demos, faqs] = await Promise.all([
    need.has('features') ? loadFeatures(videos) : [],
    need.has('frameworks') ? loadFrameworks() : [],
    need.has('demos') ? loadDemos() : [],
    need.has('faqs') ? loadFaqs() : [],
  ]);
  return { features, frameworks, demos, faqs, videos };
}

/** The FAQs a faq_list section picks, in its order (references by id or expanded). */
export function pickFaqs(refs: unknown, faqs: FaqView[]): FaqView[] {
  const list = Array.isArray(refs) ? refs : refs ? [refs] : [];
  return list.map((r) => faqs.find((f) => f.id === refId(r))).filter((f): f is FaqView => !!f);
}

/** A marketing route's CMS page and its section data; null when the page isn't in the CMS. */
export async function loadRoute(path: string, extra: Array<keyof SectionData> = []): Promise<{ page: PageView; data: SectionData } | null> {
  const route = CMS_ROUTES[path];
  if (!route) return null;
  const raw = await getPage(route.type, route.slug);
  if (!raw) return null;
  const page = pageView(raw as unknown as PageLike);
  return { page, data: await sectionData(page.sections, extra) };
}

export async function loadPosts(): Promise<PostView[]> {
  return (await getPosts()).map((p) => postView(p as never));
}

export async function loadPost(slug: string): Promise<PostView | null> {
  const p = await getPost(slug);
  return p ? postView(p as never) : null;
}

const navDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Previous (older) and next (newer) post for the links at the bottom of a post; none when the list fails. */
export async function loadPostNav(slug: string): Promise<PostNav> {
  const posts = await getPosts().catch(() => []);
  const { previous, next } = postNeighbours(posts, slug);
  const link = (p: (typeof posts)[number] | null): PostNavLink | null => {
    if (!p) return null;
    const v = postView(p as never);
    return { href: v.path, title: v.title, date: navDate(v.published), iso: v.published.toISOString(), image: v.image ? { src: v.image.light, alt: v.image.alt } : null };
  };
  return { previous: link(previous), next: link(next) };
}

export async function loadQuickStart(slug: string): Promise<QuickStartView | null> {
  const raw = await getPage(QUICK_START_TYPE, slug);
  if (!raw) return null;
  const [frameworks, demos] = await Promise.all([getItems('frameworks'), getItems('demos')]);
  const q = quickStartView(raw as unknown as PageLike, frameworks, demos);
  return q.demo ? { ...q, demo: localDemo(q.demo) } : q;
}

export async function loadQuickStarts(): Promise<Array<{ slug: string; title: string; description: string; updated: Date | null }>> {
  return (await getPages(QUICK_START_TYPE)).map((p) => {
    const v = pageView(p as unknown as PageLike);
    return { slug: p.slug, title: v.title, description: v.description, updated: v.updated };
  });
}

export type { DemoView, FaqView, FeatureView, FrameworkView, PageView, PostView, QuickStartView, Section, VideoView };
