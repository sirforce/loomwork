import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';

const setTheme = vi.fn();
let currentTheme = 'system';
vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: currentTheme, setTheme }),
}));

import { ThemeSync } from '../../../src/components/providers/theme-sync';

describe('ThemeSync', () => {
  beforeEach(() => {
    setTheme.mockReset();
    currentTheme = 'system';
  });
  afterEach(() => vi.unstubAllGlobals());

  it("applies the signed-in user's saved colour mode", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ preferences: { colorMode: 'dark' } }))));
    render(<ThemeSync />);
    await waitFor(() => expect(setTheme).toHaveBeenCalledWith('dark'));
  });

  it('leaves the theme alone when it already matches', async () => {
    currentTheme = 'dark';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ preferences: { colorMode: 'dark' } })));
    vi.stubGlobal('fetch', fetchMock);
    render(<ThemeSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(setTheme).not.toHaveBeenCalled();
  });

  it('ignores a failed request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    render(<ThemeSync />);
    await new Promise((r) => setTimeout(r, 10));
    expect(setTheme).not.toHaveBeenCalled();
  });
});
