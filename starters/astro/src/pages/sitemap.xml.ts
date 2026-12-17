import { textResponse } from '@/lib/text-endpoint';

/** The sitemap index; its children are /sitemaps/<name>.xml. */
export const GET = () => textResponse('/seo/sitemap.xml');
