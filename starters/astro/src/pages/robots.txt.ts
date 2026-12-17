import { textResponse } from '@/lib/text-endpoint';

/** robots.txt from the API (environment noindex, AI crawler rules, sitemap URL). */
export const GET = () => textResponse('/seo/robots.txt');
