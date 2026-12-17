/** The starter kits and sample content sets the scaffolder knows about. */

export const FRAMEWORKS = ['nextjs', 'astro', 'nuxt', 'sveltekit', 'aspnetcore'] as const;
export type Framework = (typeof FRAMEWORKS)[number];

export const SAMPLES = ['ember-and-oak', 'wayfarer-journal', 'harbor-table', 'relay', 'northlight-studio', 'volta', 'loomwork-site'] as const;
export type Sample = (typeof SAMPLES)[number];

export interface FrameworkInfo {
  label: string;
  /** Port the starter's dev server listens on. */
  port: number;
  runtime: 'node' | 'dotnet';
}

export const FRAMEWORK_INFO: Record<Framework, FrameworkInfo> = {
  nextjs: { label: 'Next.js (App Router, ISR, draft preview)', port: 4100, runtime: 'node' },
  astro: { label: 'Astro (static, optional Node server)', port: 4101, runtime: 'node' },
  nuxt: { label: 'Nuxt (server rendering, preview)', port: 4200, runtime: 'node' },
  sveltekit: { label: 'SvelteKit (adapter-node, preview)', port: 4201, runtime: 'node' },
  aspnetcore: { label: 'ASP.NET Core (Razor Pages, .NET 8 and 11)', port: 4300, runtime: 'dotnet' },
};

export const SAMPLE_INFO: Record<Sample, string> = {
  'ember-and-oak': 'Ember & Oak Coffee: a fictional coffee roaster with three cafés (English and French)',
  'wayfarer-journal': 'Wayfarer Journal: a fictional travel magazine',
  'harbor-table': 'Harbor Table: a fictional harbor-side restaurant',
  relay: 'Relay: a fictional team-scheduling app (SaaS marketing site)',
  'northlight-studio': 'Northlight Studio: a fictional design studio',
  volta: 'Volta One: a fictional electric bike launch (parallax and scroll-driven motion, pre-orders)',
  'loomwork-site': "Loomwork's own marketing website (www.loomwork.link)",
};

/** Where `pnpm demo` serves the API, the Admin UI and media (scripts/demo-stack.sh). */
export const DEMO_STACK = {
  apiUrl: 'http://localhost:3960',
  adminUrl: 'http://localhost:3961',
  mediaOrigin: 'http://localhost:10160',
} as const;

export const isFramework = (v: unknown): v is Framework => FRAMEWORKS.includes(v as Framework);
export const isSample = (v: unknown): v is Sample => SAMPLES.includes(v as Sample);
