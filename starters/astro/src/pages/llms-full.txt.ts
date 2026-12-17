import { textResponse } from '@/lib/text-endpoint';

/** llms-full.txt: every page and post as Markdown. */
export const GET = () => textResponse('/seo/llms-full.txt');
