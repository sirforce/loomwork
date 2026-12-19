/**
 * The auth library's plugins for two-factor sign-in, magic links and the sign-in captcha, configured as spec 069
 * says. Used by src/lib/auth.ts, and by the tests that run the real library on an in-memory database.
 */
import { captcha, magicLink, twoFactor } from 'better-auth/plugins';
import { authSecret, backupCodeStorage } from './codes';

export const MAGIC_LINK_EXPIRES_IN_SECONDS = 15 * 60;

export type CaptchaProvider = 'turnstile' | 'recaptcha' | 'hcaptcha';
export interface CaptchaConfig {
  provider: CaptchaProvider;
  siteKey: string;
  secretKey: string;
}

const PROVIDERS: Record<CaptchaProvider, 'cloudflare-turnstile' | 'google-recaptcha' | 'hcaptcha'> = {
  turnstile: 'cloudflare-turnstile',
  recaptcha: 'google-recaptcha',
  hcaptcha: 'hcaptcha',
};

/** The captcha for the sign-in pages: on only when the provider, the site key and the secret are all set */
export function captchaConfig(env: Record<string, string | undefined> = process.env): CaptchaConfig | null {
  const provider = (env.AUTH_CAPTCHA_PROVIDER ?? '').trim().toLowerCase();
  const siteKey = (env.AUTH_CAPTCHA_SITE_KEY ?? '').trim();
  const secretKey = (env.AUTH_CAPTCHA_SECRET_KEY ?? '').trim();
  if (!(provider in PROVIDERS) || !siteKey || !secretKey) return null;
  return { provider: provider as CaptchaProvider, siteKey, secretKey };
}

/** The endpoints a captcha answer is asked for */
export const CAPTCHA_ENDPOINTS = ['/sign-in/email', '/sign-in/magic-link', '/request-password-reset', '/forget-password', '/sign-up/email'];

export interface SecurityPluginOptions {
  /** Called for every request for a link, whether or not the address has an account; must not wait for the email */
  sendMagicLink(input: { email: string; url: string }): Promise<void>;
  captcha?: CaptchaConfig | null;
  secret?: () => string;
}

export function securityPlugins(options: SecurityPluginOptions) {
  return [
    twoFactor({
      issuer: 'Loomwork',
      // An account without a password (Google only) can still turn it on, with its session
      allowPasswordless: true,
      totpOptions: { digits: 6, period: 30 },
      backupCodeOptions: { amount: 10, length: 10, storeBackupCodes: backupCodeStorage(options.secret ?? authSecret) },
    }),
    magicLink({
      expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
      // A link signs in someone who has an account. It never makes one, whatever ADMIN_SIGNUP says.
      disableSignUp: true,
      storeToken: 'hashed',
      sendMagicLink: async ({ email, url }) => options.sendMagicLink({ email, url }),
    }),
    ...(options.captcha
      ? [
          captcha({
            provider: PROVIDERS[options.captcha.provider],
            secretKey: options.captcha.secretKey,
            ...(options.captcha.provider === 'hcaptcha' && { siteKey: options.captcha.siteKey }),
            endpoints: CAPTCHA_ENDPOINTS,
          } as Parameters<typeof captcha>[0]),
        ]
      : []),
  ];
}
