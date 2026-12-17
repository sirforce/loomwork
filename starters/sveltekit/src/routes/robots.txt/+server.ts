import { textResponse } from '#lib/server/loomwork/text-output';

export const GET = () => textResponse('robots', 'text/plain; charset=utf-8');
