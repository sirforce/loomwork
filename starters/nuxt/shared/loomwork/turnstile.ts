/**
 * Cloudflare Turnstile in the browser. The script loads only when a form with a site key reaches its last
 * step (never when TURNSTILE_SITE_KEY is unset), and widgets are rendered explicitly so they work in
 * step-by-step forms and after client-side navigation. Browser only.
 */
import { TURNSTILE_SCRIPT } from './site';

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id?: string): void;
  remove(id: string): void;
}

let loading: Promise<TurnstileApi> | null = null;

function load(): Promise<TurnstileApi> {
  const w = window as unknown as { turnstile?: TurnstileApi };
  if (w.turnstile) return Promise.resolve(w.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${TURNSTILE_SCRIPT}?render=explicit`;
    s.async = true;
    s.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error('Turnstile did not load')));
    s.onerror = () => {
      loading = null;
      reject(new Error('Turnstile did not load'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** Render a widget; `onToken` gets each new token ('' when it expires). Returns a remover. */
export async function renderTurnstile(el: HTMLElement, siteKey: string, onToken: (token: string) => void): Promise<{ reset(): void; remove(): void }> {
  const api = await load();
  const id = api.render(el, {
    sitekey: siteKey,
    callback: (t: string) => onToken(t),
    'expired-callback': () => onToken(''),
    'error-callback': () => onToken(''),
  });
  return { reset: () => api.reset(id), remove: () => api.remove(id) };
}
