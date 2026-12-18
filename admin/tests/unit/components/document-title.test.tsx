import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';

let pathname = '/settings/seo';
let tenant = { name: 'Ember & Oak' };
let environment = { name: 'Production' };
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('@/lib/tenant-context', () => ({ useTenant: () => ({ currentTenant: tenant, currentEnvironment: environment }) }));

import { DocumentTitle } from '@/components/layout/document-title';

describe('DocumentTitle', () => {
  afterEach(cleanup);

  it('sets the tab title, and follows the page, the environment and the tenant', () => {
    const { rerender } = render(<DocumentTitle />);
    expect(document.title).toBe('SEO | Production | Ember & Oak | Loomwork');
    environment = { name: 'Development' };
    rerender(<DocumentTitle />);
    expect(document.title).toBe('SEO | Development | Ember & Oak | Loomwork');
    tenant = { name: 'Harbor Table' };
    pathname = '/content/pages/home';
    rerender(<DocumentTitle />);
    expect(document.title).toBe('Pages | Development | Harbor Table | Loomwork');
  });

  it('puts the title back when something else resets it', async () => {
    render(<DocumentTitle />);
    const el = document.querySelector('title') ?? document.head.appendChild(document.createElement('title'));
    el.textContent = 'Loomwork';
    await waitFor(() => expect(document.title).toBe('Pages | Development | Harbor Table | Loomwork'));
  });
});
