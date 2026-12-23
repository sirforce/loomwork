import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createClient, LoomworkError } from '../src/index.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('createClient', () => {
  const fetchMock = vi.fn();
  const client = () =>
    createClient({ baseUrl: 'https://cms.example/', token: 'cms_read_' + 'a'.repeat(32), fetch: fetchMock as unknown as typeof fetch });
  const url = (i = 0) => new URL(fetchMock.mock.calls[i]![0] as string);

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => json({ data: [], meta: { count: 0, previous_page: null, next_page: null } }));
  });

  it('lists pages of a type with the token, defaults and trailing slash', async () => {
    await client().pages.list('landing-page', { page: 2, pageSize: 5, levels: 3 });
    expect(url().origin + url().pathname).toBe('https://cms.example/v2/pages/landing-page/');
    // The key travels in the Authorization header, never in the URL
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer cms_read_' + 'a'.repeat(32));
    expect(Object.fromEntries(url().searchParams)).toEqual({
      page: '2',
      page_size: '5',
      levels: '3',
    });
  });

  it('gets a page and returns its data', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { slug: 'home', fields: { headline: 'Hi' } } }));
    const page = await client().pages.get<{ headline: string }>('landing-page', 'home');
    expect(page.fields.headline).toBe('Hi');
    expect(url().pathname).toBe('/v2/pages/landing-page/home/');
  });

  it('applies client-wide preview and locale, overridable per call', async () => {
    const c = createClient({ baseUrl: 'https://cms.example', token: 't', preview: true, locale: 'fr', fetch: fetchMock as unknown as typeof fetch });
    await c.posts.list();
    expect(url(0).searchParams.get('preview')).toBe('1');
    expect(url(0).searchParams.get('locale')).toBe('fr');
    await c.posts.list({ locale: 'en', preview: false });
    expect(url(1).searchParams.get('locale')).toBe('en');
    expect(url(1).searchParams.has('preview')).toBe(false);
  });

  it('filters posts and searches', async () => {
    await client().posts.list({ category: 'guides', tag: 'coffee', author: 'jane', excludeBody: true });
    expect(Object.fromEntries(url(0).searchParams)).toMatchObject({ category_slug: 'guides', tag_slug: 'coffee', author_slug: 'jane', exclude_body: 'true' });
    await client().posts.search('cold brew');
    expect(url(1).pathname).toBe('/v2/posts/search/');
    expect(url(1).searchParams.get('query')).toBe('cold brew');
  });

  it('reads collection items by key, unwrapping the keyed response', async () => {
    fetchMock.mockResolvedValueOnce(json({ meta: { count: 1, previous_page: null, next_page: null }, data: { faq: [{ meta: { id: 1 }, question: 'Q' }] } }));
    const res = await client().collections.list<{ question: string }>('faq');
    expect(url().pathname).toBe('/v2/content/faq/');
    expect(res.data[0]!.question).toBe('Q');
  });

  it('reads taxonomy and authors', async () => {
    fetchMock.mockImplementation(async () => json({ data: [] }));
    const c = client();
    await c.authors.list();
    await c.categories.get('guides');
    await c.tags.list();
    expect([0, 1, 2].map((i) => url(i).pathname)).toEqual(['/v2/authors/', '/v2/categories/guides/', '/v2/tags/']);
  });

  it('reads SEO endpoints, as JSON or text', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { name: 'Site' } }));
    fetchMock.mockResolvedValueOnce(new Response('User-agent: *\nAllow: /', { status: 200 }));
    fetchMock.mockResolvedValueOnce(json({ data: [{ from: '/old', to: '/new', status: 301 }] }));
    const c = client();
    expect(await c.seo.site()).toEqual({ name: 'Site' });
    expect(await c.seo.robots()).toBe('User-agent: *\nAllow: /');
    expect(await c.seo.redirects()).toEqual([{ from: '/old', to: '/new', status: 301 }]);
    expect(url(1).pathname).toBe('/v2/seo/robots.txt');
  });

  it('asks for every banner (spec 061) only in preview', async () => {
    fetchMock.mockImplementation(async () => json({ data: { banners: [] } }));
    await client().seo.site();
    expect(url(0).searchParams.has('preview')).toBe(false);
    await createClient({ baseUrl: 'https://cms.example', token: "cms_write_" + "b".repeat(32), preview: true, fetch: fetchMock as unknown as typeof fetch }).seo.site();
    expect(url(1).searchParams.get('preview')).toBe('1');
    await client().seo.site({ preview: true });
    expect(url(2).searchParams.get('preview')).toBe('1');
  });

  it('throws LoomworkError with the status and API message', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 404, code: 'NOT_FOUND', message: 'Page not found' }, 404));
    const err = await client().pages.get('landing-page', 'missing').catch((e) => e);
    expect(err).toBeInstanceOf(LoomworkError);
    expect(err).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'Page not found' });
  });

  it('returns null from getOrNull for a missing item', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'nope' }, 404));
    expect(await client().posts.getOrNull('missing')).toBeNull();
  });

  it('requires a base URL and token', () => {
    expect(() => createClient({ baseUrl: '', token: 't' })).toThrow(/baseUrl/);
    expect(() => createClient({ baseUrl: 'https://x', token: '' })).toThrow(/token/);
  });

  it('lists media', async () => {
    fetchMock.mockResolvedValueOnce(json({ meta: { count: 1, previous_page: null, next_page: null }, data: [{ id: 'm1', url: 'u' }] }));
    const res = await client().media.list({ page: 1, pageSize: 24, type: 'image' });
    expect(url().pathname).toBe('/v2/media/');
    expect(url().searchParams.get('type')).toBe('image');
    expect(res.data[0]).toMatchObject({ id: 'm1' });
  });

  it('lists page type schemas (read key)', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'p', slug: 'guide', name: 'Guide', schema: { fields: [] }, page_count: 2 }] }));
    const types = await client().schema.pageTypes();
    expect(url().pathname).toBe('/v2/admin/page-types/');
    expect(types[0]).toMatchObject({ slug: 'guide' });
  });

  it('lists the component library (read key)', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ key: 'hero', name: 'Hero', description: null, fields: [], version: 2, used_by: ['guide'], differs_in: [] }] }));
    const parts = await client().schema.components();
    expect(url().pathname).toBe('/v2/admin/components/');
    expect(parts[0]).toMatchObject({ key: 'hero', version: 2, used_by: ['guide'] });
  });

  it('lists collection schemas (read key)', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'c', key: 'faqs', name: 'FAQs', schema: { fields: [] }, item_count: 3 }] }));
    const cols = await client().schema.collections();
    expect(url().pathname).toBe('/v2/admin/collections/');
    expect(cols[0]).toMatchObject({ key: 'faqs' });
  });

  it('submits a form with a POST body and returns received', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { received: true } }, 202));
    const res = await client().forms.submit('contact', { name: 'Ada', email: 'ada@example.com', message: 'Hi', turnstile_token: 't' });
    expect(url().pathname).toBe('/v2/forms/contact/submissions/');
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(init.body as string)).toMatchObject({ email: 'ada@example.com', turnstile_token: 't' });
    expect(res).toEqual({ received: true });
  });

  it('surfaces form errors with their code and field details', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 403, code: 'TURNSTILE_FAILED', message: 'The spam check did not pass.' }, 403));
    const err = await client().forms.submit('contact', { email: 'a@b.test', message: 'm' }).catch((e) => e);
    expect(err).toBeInstanceOf(LoomworkError);
    expect(err.code).toBe('TURNSTILE_FAILED');
  });

  it('returns the rich content and the button of an ending (spec 080)', async () => {
    const ending = { id: 'e', title: 'Thanks', message: 'm', redirect_url: null, body_html: '<p>Hello <strong>Ada</strong></p>', button: { label: 'See our work', url: '/work' } };
    fetchMock.mockResolvedValueOnce(json({ data: { received: true, ending } }, 202));
    const res = await client().forms.submit('contact', { answers: { name: 'Ada' } });
    const html: string | null | undefined = res.ending?.body_html;
    const button: { label: string; url: string } | null | undefined = res.ending?.button;
    expect(html).toBe('<p>Hello <strong>Ada</strong></p>');
    expect(button).toEqual({ label: 'See our work', url: '/work' });
    fetchMock.mockResolvedValueOnce(json({ data: { received: true, ending: { ...ending, page: { path: '/thank-you', title: 'Thank you' } } } }, 202));
    const onPage = await client().forms.submit('contact', { answers: { name: 'Ada' } });
    const page: { path: string; title: string } | null | undefined = onPage.ending?.page;
    expect(page).toEqual({ path: '/thank-you', title: 'Thank you' });
    expect(res.ending?.page).toBeUndefined();
    const withPage: import('../src/index.js').FormEndingDefinition = { id: 'e', page: '/v2/pages/landing-page/thank-you/' };
    expect(withPage.page).toContain('/v2/pages/');
    const inDefinition: import('../src/index.js').FormEndingDefinition = { id: 'e', body: '<p>Hello {name}</p>', button: { label: 'Go', url: '/work' } };
    expect(inDefinition.body).toContain('{name}');
  });

  describe('forms.uploadFile (spec 081)', () => {
    const uploaded = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: 'cv.pdf', size: 9, type: 'application/pdf', url: 'https://media.example/o/form-uploads/f/0f8fad5b-d9cb-469f-a165-70867728950e/cv.pdf' };
    const pdf = () => new Blob(['%PDF-1.4\n'], { type: 'application/pdf' });

    it('sends one multipart part named file, the field in the query and the key in a header, and returns the upload', async () => {
      fetchMock.mockResolvedValueOnce(json({ data: uploaded }, 201));
      const res = await client().forms.uploadFile('job application', 'resume', pdf(), { filename: 'my cv.pdf' });
      expect(res).toEqual(uploaded);
      expect(url().origin + url().pathname).toBe('https://cms.example/v2/forms/job%20application/files/');
      expect(Object.fromEntries(url().searchParams)).toEqual({ field: 'resume' });
      const init = fetchMock.mock.calls[0]![1] as RequestInit;
      expect(init.method).toBe('POST');
      const headers = new Headers(init.headers);
      expect(headers.get('authorization')).toBe('Bearer cms_read_' + 'a'.repeat(32));
      // The boundary is the runtime's to write: no Content-Type is set by hand
      expect(headers.has('content-type')).toBe(false);
      expect(init.body).toBeInstanceOf(FormData);
      const parts = [...(init.body as FormData).entries()];
      expect(parts).toHaveLength(1);
      expect(parts[0]![0]).toBe('file');
      const part = parts[0]![1] as File;
      expect(part.name).toBe('my cv.pdf');
      expect(part.type).toBe('application/pdf');
      expect(await part.text()).toBe('%PDF-1.4\n');
      // The request really is multipart once the runtime serializes it
      expect(new Request('https://cms.example/', { method: 'POST', body: init.body as FormData }).headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
    });

    it('takes the name of a File, and "file" for a Blob without one', async () => {
      fetchMock.mockImplementation(async () => json({ data: uploaded }, 201));
      await client().forms.uploadFile('contact', 'resume', new File(['x'], 'photo.png', { type: 'image/png' }));
      await client().forms.uploadFile('contact', 'resume', pdf());
      await client().forms.uploadFile('contact', 'resume', new File(['x'], 'photo.png'), { filename: 'other.png' });
      const name = (i: number) => (((fetchMock.mock.calls[i]![1] as RequestInit).body as FormData).get('file') as File).name;
      expect([name(0), name(1), name(2)]).toEqual(['photo.png', 'file', 'other.png']);
    });

    it('sends the headers the client was created with and the visitor it is given, and never a forced Content-Type', async () => {
      fetchMock.mockImplementation(async () => json({ data: uploaded }, 201));
      const c = createClient({
        baseUrl: 'https://cms.example',
        token: 't',
        fetch: fetchMock as unknown as typeof fetch,
        requestInit: { headers: { 'X-Loomwork-Visitor-IP': '203.0.113.9', 'Content-Type': 'application/json', 'X-Site': 'www' }, cache: 'no-store' },
      });
      await c.forms.uploadFile('contact', 'resume', pdf());
      const first = fetchMock.mock.calls[0]![1] as RequestInit;
      expect(new Headers(first.headers).get('x-loomwork-visitor-ip')).toBe('203.0.113.9');
      expect(new Headers(first.headers).get('x-site')).toBe('www');
      expect(new Headers(first.headers).has('content-type')).toBe(false);
      expect(first.cache).toBe('no-store');

      await c.forms.uploadFile('contact', 'resume', pdf(), { visitorIp: '198.51.100.7', visitorUserAgent: 'Browser/1' });
      const second = new Headers((fetchMock.mock.calls[1]![1] as RequestInit).headers);
      expect(second.get('x-loomwork-visitor-ip')).toBe('198.51.100.7');
      expect(second.get('x-forwarded-for')).toBe('198.51.100.7');
      expect(second.get('x-loomwork-visitor-user-agent')).toBe('Browser/1');
      // Other calls still send JSON
      fetchMock.mockResolvedValueOnce(json({ data: { received: true } }, 202));
      await c.forms.submit('contact', { answers: {} });
      expect(new Headers((fetchMock.mock.calls[2]![1] as RequestInit).headers).get('content-type')).toBe('application/json');
    });

    it('sends visitor claims as the other calls do', async () => {
      fetchMock.mockResolvedValueOnce(json({ data: uploaded }, 201));
      await client().withVisitor('claims.sig').forms.uploadFile('contact', 'resume', pdf());
      expect(new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers).get('x-loomwork-visitor-claims')).toBe('claims.sig');
    });

    it.each([
      [413, undefined, 'Request failed (413)', {}],
      [422, 'VALIDATION_ERROR', 'Validation failed', { status: 422, code: 'VALIDATION_ERROR', message: 'Validation failed', details: { errors: { file: ['Files can be up to 10 MB'] } } }],
      [429, 'RATE_LIMITED', 'Too many requests', { status: 429, code: 'RATE_LIMITED', message: 'Too many requests' }],
      [500, 'INTERNAL_ERROR', 'File uploads are not available: storage is not configured', { status: 500, code: 'INTERNAL_ERROR', message: 'File uploads are not available: storage is not configured' }],
    ])('throws a LoomworkError for %i', async (status, code, message, body) => {
      fetchMock.mockResolvedValueOnce(status === 413 ? new Response('Payload Too Large', { status }) : json(body, status));
      const err = await client().forms.uploadFile('contact', 'resume', pdf()).catch((e) => e);
      expect(err).toBeInstanceOf(LoomworkError);
      expect(err.status).toBe(status);
      expect(err.code).toBe(code);
      expect(err.message).toBe(message);
      expect(err.body).toEqual(body);
    });
  });

  it('gets a published form definition', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { key: 'contact', name: 'Contact', definition: { fields: [] }, settings: { turnstile: true, closed: false }, started_token: 's' } }));
    const form = await client().forms.get('contact');
    expect(url().pathname).toBe('/v2/forms/contact/');
    expect(form.started_token).toBe('s');
    fetchMock.mockResolvedValueOnce(json({ status: 404, code: 'NOT_FOUND' }, 404));
    expect(await client().forms.getOrNull('missing')).toBeNull();
  });

  it('submits answers and returns the ending; records events', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { received: true, ending: { id: 'e', title: 'Thanks', message: 'm', redirect_url: null } } }, 202));
    const res = await client().forms.submit('contact', { answers: { name: 'Ada' }, hidden: { src: 'x' }, started_token: 's' });
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toMatchObject({ answers: { name: 'Ada' } });
    expect(res.ending?.id).toBe('e');
    // An API older than spec 080 answers no body_html and no button
    expect(res.ending?.body_html).toBeUndefined();
    expect(res.ending?.button).toBeUndefined();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }));
    await client().forms.event('contact', 'view');
    expect(url(1).pathname).toBe('/v2/forms/contact/events/');
    expect(JSON.parse((fetchMock.mock.calls[1]![1] as RequestInit).body as string)).toEqual({ type: 'view' });
  });

  it('forwards the visitor (address and browser) with a submission from a site server', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { received: true } }, 202));
    await client().forms.submit('contact', { answers: { name: 'Ada' } }, { visitorIp: '203.0.113.9', visitorUserAgent: 'Mozilla/5.0 Firefox/128.0' });
    const headers = new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers);
    expect(headers.get('x-loomwork-visitor-ip')).toBe('203.0.113.9');
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.9');
    expect(headers.get('x-loomwork-visitor-user-agent')).toBe('Mozilla/5.0 Firefox/128.0');
    fetchMock.mockResolvedValueOnce(json({ data: { received: true } }, 202));
    await client().forms.submit('contact', { answers: { name: 'Ada' } });
    expect(new Headers((fetchMock.mock.calls[1]![1] as RequestInit).headers).get('x-loomwork-visitor-user-agent')).toBeNull();
  });

  describe('docs', () => {
    it('reads workspaces, a version\'s tree and a page by its path', async () => {
      fetchMock.mockImplementation(() => Promise.resolve(json({ data: {} })));
      await client().docs.workspaces();
      expect(url().pathname).toBe('/v2/docs/');
      await client().docs.workspace('api');
      expect(url(1).pathname).toBe('/v2/docs/api/');
      await client().docs.tree('api');
      expect(url(2).pathname).toBe('/v2/docs/api/latest/');
      await client().docs.tree('api', '2.0', { locale: 'de' });
      expect(url(3).pathname).toBe('/v2/docs/api/2.0/');
      expect(url(3).searchParams.get('locale')).toBe('de');
      await client().docs.page('api', 'latest', 'guides/install/linux');
      expect(url(4).pathname).toBe('/v2/docs/api/latest/guides/install/linux/');
      await client().docs.page('api', '2.0', ['guides', 'a b', ''], { preview: true });
      expect(url(5).pathname).toBe('/v2/docs/api/2.0/guides/a%20b/');
      expect(url(5).searchParams.get('preview')).toBe('1');
      fetchMock.mockResolvedValueOnce(json({ status: 404, code: 'NOT_FOUND' }, 404));
      expect(await client().docs.pageOrNull('api', 'latest', 'gone')).toBeNull();
    });

    it('carries a visitor\'s claims, for members-only pages', async () => {
      fetchMock.mockImplementation(() => Promise.resolve(json({ data: {} })));
      await client().withVisitor('claims.sig').docs.page('api', 'latest', 'internals');
      expect(new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers).get('x-loomwork-visitor-claims')).toBe('claims.sig');
    });
  });

  describe('commerce', () => {
    it('lists products with filters and gets one product', async () => {
      await client().commerce.products({ category: 'single-origin', page: 2, pageSize: 10 });
      expect(url().pathname).toBe('/v2/commerce/products/');
      expect(Object.fromEntries(url().searchParams)).toEqual({ category: 'single-origin', page: '2', page_size: '10' });
      fetchMock.mockResolvedValueOnce(json({ data: { slug: 'ethiopia-guji', variants: [] } }));
      expect((await client().commerce.product('ethiopia-guji')).slug).toBe('ethiopia-guji');
      expect(url(1).pathname).toBe('/v2/commerce/products/ethiopia-guji/');
      fetchMock.mockResolvedValueOnce(json({ status: 404, code: 'NOT_FOUND' }, 404));
      expect(await client().commerce.productOrNull('gone')).toBeNull();
    });

    it('quotes with the visitor IP forwarded', async () => {
      fetchMock.mockResolvedValueOnce(json({ data: { currency: 'USD', subtotal: 3600, lines: [], problems: [], providers: ['stripe'], test_mode: true } }));
      const q = await client().commerce.quote([{ sku: 'EO-1', quantity: 2 }], { visitorIp: '203.0.113.9' });
      expect(q.subtotal).toBe(3600);
      const init = fetchMock.mock.calls[0]![1] as RequestInit;
      expect(url().pathname).toBe('/v2/commerce/quote/');
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body as string)).toEqual({ lines: [{ sku: 'EO-1', quantity: 2 }] });
      expect(new Headers(init.headers).get('x-loomwork-visitor-ip')).toBe('203.0.113.9');
      expect(new Headers(init.headers).get('x-forwarded-for')).toBe('203.0.113.9');
      expect(new Headers(init.headers).get('authorization')).toMatch(/^Bearer /);
    });

    it('starts a checkout and surfaces QUOTE_CHANGED problems', async () => {
      fetchMock.mockResolvedValueOnce(json({ data: { order_id: 'o1', token: 't', provider: 'stripe', redirect_url: 'https://checkout.stripe.com/x' } }, 201));
      const s = await client().commerce.checkout({ provider: 'stripe', lines: [{ sku: 'EO-1', quantity: 1 }], success_url: 'https://s/{ORDER_ID}', cancel_url: 'https://s/cart' });
      expect(s.redirect_url).toBe('https://checkout.stripe.com/x');
      expect(url().pathname).toBe('/v2/commerce/checkout/');
      fetchMock.mockResolvedValueOnce(json({ status: 409, code: 'QUOTE_CHANGED', message: 'The cart changed', details: { problems: [{ sku: 'EO-1', code: 'OUT_OF_STOCK' }] } }, 409));
      const err = await client().commerce.checkout({ provider: 'stripe', lines: [], success_url: 'x', cancel_url: 'y' }).catch((e) => e);
      expect(err).toBeInstanceOf(LoomworkError);
      expect(err.code).toBe('QUOTE_CHANGED');
      expect(err.body.details.problems[0].code).toBe('OUT_OF_STOCK');
    });

    it('captures PayPal orders and reads order status', async () => {
      fetchMock.mockResolvedValueOnce(json({ data: { status: 'paid', test_mode: true } }));
      expect(await client().commerce.capturePayPal('o1', 'tok')).toEqual({ status: 'paid', test_mode: true });
      expect(url().pathname).toBe('/v2/commerce/checkout/paypal/capture/');
      expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({ order_id: 'o1', token: 'tok' });
      fetchMock.mockResolvedValueOnce(json({ data: { status: 'pending', test_mode: true } }));
      expect((await client().commerce.orderStatus('o1', 'tok')).status).toBe('pending');
      expect(url(1).pathname).toBe('/v2/commerce/orders/o1/status/');
      expect(url(1).searchParams.get('token')).toBe('tok');
    });
  });
});
