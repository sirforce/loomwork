import { NextResponse } from 'next/server';
import { config } from '@/lib/config';
import { MEMBER_COOKIE } from '@/lib/members';

export function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(config.siteUrl).origin) return new NextResponse('Forbidden', { status: 403 });
  const response = NextResponse.redirect(new URL('/members', config.siteUrl), 303);
  response.cookies.set({ name: MEMBER_COOKIE, value: '', path: '/', maxAge: 0 });
  return response;
}
