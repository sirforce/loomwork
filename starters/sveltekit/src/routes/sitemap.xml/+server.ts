import { textResponse } from '#lib/server/loomwork/text-output';

export const GET = () => textResponse('sitemap', 'application/xml; charset=utf-8');
