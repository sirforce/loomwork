/**
 * Spec 069: GET → what the sign-in pages need to know before anyone is signed in: which captcha to show (its
 * public site key, read at run time so that it is not compiled into the image) and whether sign-in links can be
 * sent. Nothing secret.
 */
import { NextResponse } from 'next/server';
import { captchaConfig } from '@/lib/two-factor/plugins';
import { emailSendingConfigured } from '@/lib/signup-mode';

export const dynamic = 'force-dynamic';

export async function GET() {
  const captcha = captchaConfig();
  return NextResponse.json(
    { captcha: captcha ? { provider: captcha.provider, siteKey: captcha.siteKey } : null, magicLink: emailSendingConfigured() },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
