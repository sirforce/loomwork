import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const push = vi.fn();
let params: Record<string, string> = {};
vi.mock('next/navigation', () => ({
  useParams: () => params,
  useRouter: () => ({ push, back: vi.fn(), refresh: vi.fn() }),
}));
// The rich text editor needs a real browser; a textarea stands in for it
vi.mock('@/components/content/fields/wysiwyg-field', () => ({
  WysiwygField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea aria-label="Body" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import { CreatePostDialog } from '@/components/content/create-post-dialog';
import PostEditorPage from '@/app/(dashboard)/content/posts/[slug]/page';
import PostsListPage from '@/app/(dashboard)/content/posts/page';

type Handler = (url: URL, init: RequestInit) => unknown;
function mockFetch(routes: Record<string, Handler | unknown>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${(init.method ?? 'GET').toUpperCase()} ${url.pathname}`;
    const route = routes[key];
    if (route === undefined) return new Response(JSON.stringify({ error: `no route ${key}` }), { status: 404 });
    const body = typeof route === 'function' ? (route as Handler)(url, init) : route;
    if (body instanceof Response) return body;
    if (body === null) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
const calls = (fn: ReturnType<typeof mockFetch>, method: string, path: string) =>
  fn.mock.calls.filter((c) => ((c[1] as RequestInit | undefined)?.method ?? 'GET') === method && new URL(String(c[0]), 'http://x').pathname === path);
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

const author = { slug: 'jane', first_name: 'Jane', last_name: 'Doe' };
const draft = {
  slug: 'my-draft',
  title: 'My draft',
  body: '<p>Hi</p>',
  summary: '',
  status: 'draft',
  created: '2026-12-16T10:00:00Z',
  updated: '2026-12-16T10:00:00Z',
  published: null,
  featured_image: null,
  featured_image_alt: '',
  author,
  categories: [{ slug: 'news', name: 'News' }],
  tags: [{ slug: 'coffee', name: 'Coffee' }],
};
const common = {
  'GET /api/cms/authors/': { data: [author] },
  'GET /api/cms/categories/': { data: [{ slug: 'news', name: 'News' }] },
  'GET /api/cms/tags/': { data: [{ slug: 'coffee', name: 'Coffee' }, { slug: 'guides', name: 'Guides' }] },
};

beforeEach(() => {
  push.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('CreatePostDialog', () => {
  it('sends author and categories as the API expects, with the first author chosen for you', async () => {
    const fetch = mockFetch({ 'POST /api/cms/posts/': { status: 'accepted' } });
    const onCreated = vi.fn();
    render(<CreatePostDialog open onOpenChange={vi.fn()} authors={[author] as never} categories={[]} onPostCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText('Post Title'), { target: { value: 'Cold brew at home' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Post' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const body = bodyOf(calls(fetch, 'POST', '/api/cms/posts/')[0]!);
    expect(body).toEqual({ title: 'Cold brew at home', slug: 'cold-brew-at-home', status: 'draft', author: 'jane' });
    expect(push).toHaveBeenCalledWith('/content/posts/cold-brew-at-home');
  });

  it("shows the API's reason when the post can't be created", async () => {
    mockFetch({
      'POST /api/cms/posts/': new Response(JSON.stringify({ status: 409, code: 'ALREADY_EXISTS', message: "Post with slug 'x' already exists" }), { status: 409 }),
    });
    render(<CreatePostDialog open onOpenChange={vi.fn()} authors={[author] as never} categories={[]} />);
    fireEvent.change(screen.getByLabelText('Post Title'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Post' }));
    expect(await screen.findByText(/Post with slug 'x' already exists/)).toBeTruthy();
  });

  it('explains that posts need an author when there are none', () => {
    mockFetch({});
    render(<CreatePostDialog open onOpenChange={vi.fn()} authors={[]} categories={[]} />);
    expect(screen.getByText(/needs an author/i)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create Post' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Post editor', () => {
  beforeEach(() => {
    params = { slug: 'my-draft' };
  });

  it('opens a draft (read in preview)', async () => {
    const fetch = mockFetch({ ...common, 'GET /api/cms/posts/my-draft/': (url: URL) => (url.searchParams.get('preview') === '1' ? { data: draft } : new Response('{}', { status: 404 })) });
    render(<PostEditorPage />);
    expect(await screen.findByDisplayValue('My draft')).toBeTruthy();
    expect(screen.queryByText(/failed to load post/i)).toBeNull();
    expect(calls(fetch, 'GET', '/api/cms/posts/my-draft/').length).toBeGreaterThan(0);
  });

  it('edits tags and saves author, categories and tags with the names the API accepts', async () => {
    const fetch = mockFetch({ ...common, 'GET /api/cms/posts/my-draft/': { data: draft }, 'PATCH /api/cms/posts/my-draft/': { status: 'accepted' } });
    render(<PostEditorPage />);
    await screen.findByDisplayValue('My draft');
    expect(screen.getByText('Coffee')).toBeTruthy();
    const tagInput = screen.getByLabelText('Add a tag');
    fireEvent.change(tagInput, { target: { value: 'Cold Brew' } });
    fireEvent.keyDown(tagInput, { key: 'Enter' });
    expect(screen.getByText('Cold Brew')).toBeTruthy(); // named as the API will name it
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(calls(fetch, 'PATCH', '/api/cms/posts/my-draft/').length).toBeGreaterThan(0));
    const body = bodyOf(calls(fetch, 'PATCH', '/api/cms/posts/my-draft/').at(-1)!);
    expect(body).toMatchObject({ author: 'jane', categories: ['news'], tags: ['coffee', 'cold-brew'] });
    expect(body).not.toHaveProperty('author_slug');
    expect(body).not.toHaveProperty('category_slugs');
  });

  it('removes a tag', async () => {
    mockFetch({ ...common, 'GET /api/cms/posts/my-draft/': { data: draft } });
    render(<PostEditorPage />);
    await screen.findByDisplayValue('My draft');
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Coffee' }));
    expect(screen.queryByText('Coffee')).toBeNull();
  });

  it('deletes the post after confirmation and goes back to the list', async () => {
    const fetch = mockFetch({ ...common, 'GET /api/cms/posts/my-draft/': { data: draft }, 'DELETE /api/cms/posts/my-draft/': null });
    render(<PostEditorPage />);
    await screen.findByDisplayValue('My draft');
    fireEvent.click(screen.getByRole('button', { name: /delete/i }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /delete/i }));
    await waitFor(() => expect(calls(fetch, 'DELETE', '/api/cms/posts/my-draft/')).toHaveLength(1));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/content/posts'));
  });
});

describe('Posts list', () => {
  const list = (url: URL) => ({
    meta: { count: 2, previous_page: null, next_page: null },
    data: url.searchParams.get('preview') === '1' ? [draft, { ...draft, slug: 'live', title: 'Live post', status: 'published' }] : [],
  });

  it('lists drafts and published posts (reads in preview)', async () => {
    mockFetch({ ...common, 'GET /api/cms/posts/': list });
    render(<PostsListPage />);
    expect(await screen.findByText('My draft')).toBeTruthy();
    expect(screen.getByText('Live post')).toBeTruthy();
  });

  it('opens and deletes a post from its row', async () => {
    const fetch = mockFetch({ ...common, 'GET /api/cms/posts/': list, 'DELETE /api/cms/posts/my-draft/': null });
    render(<PostsListPage />);
    await screen.findByText('My draft');
    fireEvent.click(screen.getByText('My draft'));
    expect(push).toHaveBeenCalledWith('/content/posts/my-draft');
    fireEvent.click(screen.getByRole('button', { name: 'Delete My draft' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /delete/i }));
    await waitFor(() => expect(calls(fetch, 'DELETE', '/api/cms/posts/my-draft/')).toHaveLength(1));
  });
});
