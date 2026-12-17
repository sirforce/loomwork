import { textResponse } from '@/lib/text-endpoint';

/** llms.txt: the site summary and links to key pages, for AI agents. */
export const GET = () => textResponse('/seo/llms.txt');
