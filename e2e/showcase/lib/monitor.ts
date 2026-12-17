/** Collects console errors, page errors and failed local requests on a page (collect, don't stop). */
import type { Page } from '@playwright/test';
import { isLocalUrl } from './sites';

export interface Problem {
  kind: 'console' | 'pageerror' | 'requestfailed' | 'http';
  text: string;
  url?: string;
}

/** Third-party noise that says nothing about the site (Cloudflare's widget talks to itself in the console). */
const IGNORE_CONSOLE = [/challenges\.cloudflare\.com/i, /Private Access Token/i];

export function monitor(page: Page) {
  const problems: Problem[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = m.location()?.url ?? '';
    const text = m.text();
    if (IGNORE_CONSOLE.some((r) => r.test(text) || r.test(loc))) return;
    // Local "Failed to load resource" lines duplicate the response tracking below; external ones are
    // requests the suite blocks on purpose (lib/fixtures.ts)
    if (/^Failed to load resource/.test(text) && (isLocalUrl(loc) || /ERR_BLOCKED_BY_CLIENT|ERR_FAILED/.test(text))) return;
    const problem: Problem = { kind: 'console', text, url: loc || undefined };
    problems.push(problem);
    // Short messages (framework error codes) carry the detail in their arguments
    if (text.length < 80 && m.args().length > 1) {
      void Promise.all(
        m.args().slice(1, 4).map((a) =>
          a.evaluate((x) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === 'object' ? JSON.stringify(x) : String(x))).catch(() => '')
        )
      ).then((parts) => {
        const more = parts.filter(Boolean).join(' ').slice(0, 400);
        if (more) problem.text = `${text} ${more}`;
      });
    }
  });
  // The first stack frames say whose script threw (ours, a framework, a third party)
  page.on('pageerror', (e) => problems.push({ kind: 'pageerror', text: `${e.name}: ${e.message}`, url: (e.stack ?? '').split('\n').slice(1, 3).map((l) => l.trim()).join(' ← ') || undefined }));
  page.on('requestfailed', (r) => {
    const url = r.url();
    if (!isLocalUrl(url)) return;
    const err = r.failure()?.errorText ?? '';
    // Aborted media/range requests and navigations away are normal
    if (/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i.test(err)) return;
    problems.push({ kind: 'requestfailed', text: `${r.method()} ${err}`, url });
  });
  page.on('response', async (r) => {
    const url = r.url();
    if (r.status() < 400 || !isLocalUrl(url)) return;
    const problem: Problem = { kind: 'http', text: `${r.request().method()} ${r.status()}`, url };
    problems.push(problem);
    // For server errors, keep the start of the body (and who answered): a proxy's error page names itself
    if (r.status() >= 500) {
      const body = await r.text().catch(() => '');
      const by = r.headers()['server'] ?? r.headers()['ngrok-error-code'] ?? '';
      problem.text += ` [${by}] ${body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)}`;
    }
  });
  return {
    problems,
    take(): Problem[] {
      return problems.splice(0, problems.length);
    },
  };
}

export const fmt = (p: Problem) => `${p.kind}: ${p.text}${p.url ? ` @ ${p.url}` : ''}`;
