import { test } from '../lib/fixtures';
import { check, attempt } from '../lib/record';
import { API_URL } from '../lib/sites';

test.describe('API', () => {
  test('health, docs and OpenAPI', async ({ page, request }) => {
    const h = await request.get(`${API_URL}/health`);
    const body = await h.json().catch(() => ({}));
    check('api', 'api', 'GET /health is 200 with status ok', h.status() === 200 && body.status === 'ok', `${h.status()} ${JSON.stringify(body).slice(0, 200)}`, `${API_URL}/health`);

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const docs = await page.goto(`${API_URL}/docs/`);
    check('api', 'api', '/docs/ responds 200', docs?.status() === 200, `status ${docs?.status()}`, `${API_URL}/docs/`);
    await attempt('api', 'api', '/docs/ renders the API reference (operations listed)', async () => {
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForFunction(() => (document.body.innerText || '').length > 500, null, { timeout: 20_000 });
      const text = await page.locator('body').innerText();
      if (!/forms/i.test(text)) throw new Error('no "forms" text in the rendered reference');
    }, `${API_URL}/docs/`);
    check('api', 'api', '/docs/ has no console or page errors', errors.length === 0, errors.join(' | '), `${API_URL}/docs/`);

    const o = await request.get(`${API_URL}/openapi.json`);
    let spec: { openapi?: string; paths?: Record<string, unknown> } = {};
    let parsed = false;
    try {
      spec = await o.json();
      parsed = true;
    } catch {
      /* reported below */
    }
    check('api', 'api', '/openapi.json parses as JSON (OpenAPI 3.x)', o.status() === 200 && parsed && /^3\./.test(spec.openapi ?? ''), `status ${o.status()} openapi=${spec.openapi}`, `${API_URL}/openapi.json`);
    const paths = Object.keys(spec.paths ?? {});
    for (const p of ['/v2/forms/{form}/', '/v2/forms/{form}/submissions/', '/v2/admin/forms/', '/v2/commerce/products/', '/v2/commerce/quote/', '/v2/commerce/checkout/', '/v2/admin/commerce/orders/']) {
      check('api', 'api', `OpenAPI lists ${p}`, paths.includes(p), `${paths.length} paths`, `${API_URL}/openapi.json`);
    }
  });
});
