// ESLint 9 flat configuration for the Admin UI. `next lint` was removed in Next.js 16; this runs the same rules.
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'next-env.d.ts', 'src/generated/**'] },
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],

      // Backlog. `next lint` stopped working with Next.js 16, and the React Compiler rules that arrived with it
      // found patterns in existing components (state set in effects, refs read during render). Changing those is
      // component work with its own testing, not a lint repair. They are warnings, and `pnpm lint` allows exactly
      // the number there are today (--max-warnings), so the count can only go down.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/static-components': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
  {
    // Mocks are typed loosely on purpose
    files: ['tests/**', 'e2e/**'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
];

export default config;
