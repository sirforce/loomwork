import { sourceUrl } from '@/lib/source';

/**
 * At the bottom of every screen: what this is, its licence, and where its source is (AGPL-3.0 section 13: the
 * people who use it over a network are offered the source).
 */
export function AppFooter() {
  return (
    <footer className="mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-1 pt-4 text-xs text-muted-foreground">
      <span>Loomwork · AGPL-3.0</span>
      <a href={sourceUrl()} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium hover:text-foreground hover:underline">
        Source code
      </a>
    </footer>
  );
}
