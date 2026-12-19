'use client';

/**
 * The sign-in captcha (spec 069): the provider's own widget, when one is configured on the server. Renders
 * nothing otherwise. The answer goes along with the request as the `x-captcha-response` header.
 */
import { useEffect, useRef, useState } from 'react';

export type CaptchaProvider = 'turnstile' | 'recaptcha' | 'hcaptcha';
export interface AuthConfig {
  captcha: { provider: CaptchaProvider; siteKey: string } | null;
  magicLink: boolean;
}

/** What the sign-in pages need to know before anyone is signed in. Null while it is being read. */
export function useAuthConfig(): AuthConfig | null {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/auth-config')
      .then(async (res) => (res.ok ? ((await res.json()) as AuthConfig) : { captcha: null, magicLink: false }))
      .catch(() => ({ captcha: null, magicLink: false }) as AuthConfig)
      .then((answer) => alive && setConfig(answer));
    return () => {
      alive = false;
    };
  }, []);
  return config;
}

/** Headers for an auth request that carries the captcha answer */
export const captchaHeaders = (token: string | null): Record<string, string> => (token ? { 'x-captcha-response': token } : {});

interface Api {
  render(el: HTMLElement, options: Record<string, unknown>): string | number;
  reset(id?: string | number): void;
  ready?(run: () => void): void;
}
const SOURCES: Record<CaptchaProvider, { src: string; global: string }> = {
  turnstile: { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', global: 'turnstile' },
  recaptcha: { src: 'https://www.google.com/recaptcha/api.js?render=explicit', global: 'grecaptcha' },
  hcaptcha: { src: 'https://js.hcaptcha.com/1/api.js?render=explicit', global: 'hcaptcha' },
};

function loadApi(provider: CaptchaProvider): Promise<Api> {
  const { src, global } = SOURCES[provider];
  const found = () => (window as unknown as Record<string, Api | undefined>)[global];
  return new Promise((resolve, reject) => {
    const ready = () => {
      const api = found();
      if (!api?.render) return false;
      if (api.ready) api.ready(() => resolve(api));
      else resolve(api);
      return true;
    };
    if (ready()) return;
    if (!document.querySelector(`script[src="${src}"]`)) {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.defer = true;
      script.onerror = () => reject(new Error('The captcha could not be loaded'));
      document.head.appendChild(script);
    }
    const started = Date.now();
    const timer = setInterval(() => {
      if (ready()) clearInterval(timer);
      else if (Date.now() - started > 15_000) {
        clearInterval(timer);
        reject(new Error('The captcha could not be loaded'));
      }
    }, 100);
  });
}

interface Props {
  config: AuthConfig['captcha'];
  /** The answer, or null when there is none (not solved yet, expired, or used) */
  onToken(token: string | null): void;
  /** Change this to ask again: an answer works for one request */
  attempt?: number;
}

export function Captcha({ config, onToken, attempt = 0 }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: Api; id: string | number } | null>(null);
  const report = useRef(onToken);
  useEffect(() => {
    report.current = onToken;
  }, [onToken]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!config || !holder.current) return;
    let alive = true;
    const el = holder.current;
    loadApi(config.provider)
      .then((api) => {
        if (!alive || widget.current) return;
        const id = api.render(el, {
          sitekey: config.siteKey,
          callback: (token: string) => report.current(token),
          'expired-callback': () => report.current(null),
          'error-callback': () => report.current(null),
        });
        widget.current = { api, id };
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [config]);

  useEffect(() => {
    if (attempt === 0 || !widget.current) return;
    report.current(null);
    widget.current.api.reset(widget.current.id);
  }, [attempt]);

  if (!config) return null;
  return (
    <div>
      <div ref={holder} data-testid="captcha" />
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          The check that you are a person could not be loaded. Reload the page, or allow this site to load it.
        </p>
      )}
    </div>
  );
}
