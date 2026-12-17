import { textResponse } from '#lib/server/loomwork/text-output';

export const GET = () => textResponse('llms-full', 'text/plain; charset=utf-8');
