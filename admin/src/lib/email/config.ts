/**
 * Email settings for the Admin UI: Resend whenever RESEND_API_KEY and EMAIL_FROM
 * are set, else the console. EMAIL_PROVIDER is informational: deploy templates
 * set it to `console` from before email worked, and that must not silently stop
 * a configured key (unset the key to turn email off). Read at send time.
 */
export type EmailProviderName = 'resend' | 'console';

export interface EmailConfig {
  provider: EmailProviderName;
  apiKey?: string;
  from?: string;
  /** Resend's API base URL; RESEND_API_URL points tests at a mock server */
  apiUrl: string;
  production: boolean;
  /** Why email falls back to the console, when it does */
  problem?: string;
}

const value = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
const noSlash = (url: string) => url.replace(/\/+$/, '');

export function emailConfig(env: NodeJS.Dict<string> = process.env): EmailConfig {
  const apiKey = value(env.RESEND_API_KEY);
  const from = value(env.EMAIL_FROM);
  const base = {
    apiUrl: noSlash(value(env.RESEND_API_URL) ?? 'https://api.resend.com'),
    production: env.NODE_ENV === 'production',
  };

  if (!apiKey) return { ...base, provider: 'console', problem: 'RESEND_API_KEY is not set' };
  if (!from) return { ...base, provider: 'console', problem: 'EMAIL_FROM is not set' };
  return { ...base, provider: 'resend', apiKey, from };
}

/** Where people open the Admin UI: links in emails start here. */
export function appUrl(env: NodeJS.ProcessEnv = process.env): string {
  return noSlash(value(env.BETTER_AUTH_URL) ?? value(env.NEXT_PUBLIC_APP_URL) ?? 'http://localhost:3801');
}
