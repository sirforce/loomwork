/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// Unit tests for the website's own modules, and .astro render tests through Astro's Vite config (the container
// API). The built-site checks are tests/*.test.mjs.
export default getViteConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
