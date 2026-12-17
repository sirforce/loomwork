import { textResponse } from '#lib/server/loomwork/text-output';

export const GET = () => textResponse('rss', 'application/rss+xml; charset=utf-8');
