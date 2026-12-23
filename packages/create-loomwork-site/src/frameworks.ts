/** The starter kits and sample content sets the scaffolder knows about. */

export const FRAMEWORKS = ['nextjs', 'astro', 'nuxt', 'sveltekit', 'aspnetcore'] as const;
export type Framework = (typeof FRAMEWORKS)[number];

/** Every set in the repository's samples/ folder (a test keeps the two in step). */
export const SAMPLES = [
  'ember-and-oak',
  'wayfarer-journal',
  'harbor-table',
  'relay',
  'northlight-studio',
  'halcyon-hart',
  'volta',
  'loomwork-site',
] as const;
export type Sample = (typeof SAMPLES)[number];

/** Section families that need their own renderer to look as designed; without one they render field by field. */
export type SectionFamily = 'motion' | 'showcase';

export interface FrameworkInfo {
  label: string;
  /** Short name for sentences ("the Nuxt starter"). */
  name: string;
  /** Port the starter's dev server listens on. */
  port: number;
  runtime: 'node' | 'dotnet';
  /** The variable the starter reads for the media origin(s), when it reads one. */
  mediaVar?: 'LOOMWORK_MEDIA_ORIGINS' | 'LOOMWORK_MEDIA_ORIGIN';
  /** Whether the starter reads LOOMWORK_ADMIN_ORIGIN (CSP frame-ancestors, for the Admin UI's preview). */
  adminOrigin: boolean;
  /** Section families the starter has dedicated renderers for. */
  renders: readonly SectionFamily[];
  /** The files where the starter fetches content from the API. */
  fetchedIn: readonly string[];
}

export const FRAMEWORK_INFO: Record<Framework, FrameworkInfo> = {
  nextjs: {
    label: 'Next.js (App Router, ISR, draft preview)',
    name: 'Next.js',
    port: 4100,
    runtime: 'node',
    mediaVar: 'LOOMWORK_MEDIA_ORIGINS',
    adminOrigin: true,
    renders: ['motion'],
    fetchedIn: ['src/lib/cms.ts'],
  },
  astro: {
    label: 'Astro (static, optional Node server)',
    name: 'Astro',
    port: 4101,
    runtime: 'node',
    mediaVar: 'LOOMWORK_MEDIA_ORIGINS',
    adminOrigin: true,
    renders: ['motion'],
    fetchedIn: ['src/lib/cms.ts'],
  },
  nuxt: {
    label: 'Nuxt (server rendering, preview)',
    name: 'Nuxt',
    port: 4200,
    runtime: 'node',
    mediaVar: 'LOOMWORK_MEDIA_ORIGIN',
    adminOrigin: true,
    renders: ['showcase'],
    fetchedIn: ['server/utils/loomwork.ts', 'shared/loomwork/loader.ts'],
  },
  sveltekit: {
    label: 'SvelteKit (adapter-node, preview)',
    name: 'SvelteKit',
    port: 4201,
    runtime: 'node',
    mediaVar: 'LOOMWORK_MEDIA_ORIGIN',
    adminOrigin: true,
    renders: ['showcase'],
    fetchedIn: ['src/lib/server/loomwork/index.ts', 'src/lib/server/loomwork/loader.ts'],
  },
  aspnetcore: {
    label: 'ASP.NET Core (Razor Pages, .NET 8 and 11)',
    name: 'ASP.NET Core',
    port: 4300,
    runtime: 'dotnet',
    adminOrigin: false,
    renders: [],
    fetchedIn: ['src/Loomwork.Starter/Cms/CmsData.cs'],
  },
};

export const SAMPLE_INFO: Record<Sample, string> = {
  'ember-and-oak': 'Ember & Oak Coffee: a fictional coffee roaster with three cafés (English and French)',
  'wayfarer-journal': 'Wayfarer Journal: a fictional travel magazine',
  'harbor-table': 'Harbor Table: a fictional harbor-side restaurant',
  relay: 'Relay: a fictional team-scheduling app (SaaS marketing site)',
  'northlight-studio': 'Northlight Studio: a fictional design studio',
  'halcyon-hart': 'Halcyon Hart: a fictional event DJ (mixes with an audio player, events calendar, booking form)',
  volta: 'Volta One: a fictional electric bike launch (parallax and scroll-driven motion, pre-orders)',
  'loomwork-site': "Loomwork's own marketing website (www.loomwork.link); the one set that is real",
};

/** Sample sets built around a section family, and what a visitor sees of it. */
const SAMPLE_SECTIONS: Partial<Record<Sample, { family: SectionFamily; what: string }>> = {
  volta: { family: 'motion', what: 'motion sections (parallax hero, scroll sequences, counters)' },
  'halcyon-hart': { family: 'showcase', what: 'showcase sections (audio player, events calendar, video cases)' },
};

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''));

/**
 * One line to print when the chosen starter shows the chosen sample's special sections only generically
 * (field by field): the site works, it just doesn't look like the live demo. null when there is nothing to say.
 */
export function renderNote(framework: Framework, sample: Sample): string | null {
  const sections = SAMPLE_SECTIONS[sample];
  if (!sections || FRAMEWORK_INFO[framework].renders.includes(sections.family)) return null;
  const withRenderers = FRAMEWORKS.filter((f) => FRAMEWORK_INFO[f].renders.includes(sections.family)).map((f) => FRAMEWORK_INFO[f].name);
  return `Note: the ${FRAMEWORK_INFO[framework].name} starter renders ${sample}'s ${sections.what} field by field; the ${list(withRenderers)} starters have dedicated renderers for them.`;
}

/** Where `pnpm demo` serves the API, the Admin UI and media (scripts/demo-stack.sh). */
export const DEMO_STACK = {
  apiUrl: 'http://localhost:3960',
  adminUrl: 'http://localhost:3961',
  mediaOrigin: 'http://localhost:10160',
} as const;

/** Where `docker compose up` (the whole product, no sample content) serves them. */
export const COMPOSE_STACK = {
  apiUrl: 'http://localhost:3800',
  adminUrl: 'http://localhost:3801',
  mediaOrigin: 'http://localhost:10000',
} as const;

export const isFramework = (v: unknown): v is Framework => FRAMEWORKS.includes(v as Framework);
export const isSample = (v: unknown): v is Sample => SAMPLES.includes(v as Sample);
