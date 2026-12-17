import { textResponse } from '#lib/server/loomwork/text-output';

export const GET = () => textResponse('llms', 'text/plain; charset=utf-8');
