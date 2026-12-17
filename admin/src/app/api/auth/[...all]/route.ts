import { auth } from '@/lib/auth';
import { toNextJsHandler } from 'better-auth/next-js';

const handler = toNextJsHandler(auth);

export const GET = handler.GET;

export async function POST(request: Request) {
  try {
    return await handler.POST(request);
  } catch (error) {
    console.error('[Auth Error]', error);
    throw error;
  }
}
