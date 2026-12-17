// Plain `tsc` doesn't read .astro files (the Astro language server does); type them loosely for the tests.
declare module '*.astro' {
  import type { AstroComponentFactory } from 'astro/runtime/server/index.js';
  const Component: AstroComponentFactory;
  export default Component;
}
