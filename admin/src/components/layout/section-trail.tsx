'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { activeNav } from './sidebar';

/** "batch-brewer" from /content/pages/brew-guide/batch-brewer: what is open inside a section, when something is */
function detailOf(pathname: string, sectionHref: string): string | null {
  const path = pathname.replace(/^\/t\/[^/]+\/e\/[^/]+/, '');
  const rest = path.slice(sectionHref.length).split('/').filter(Boolean);
  const last = rest[rest.length - 1];
  if (!last) return null;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Where the person is: the section's name, for the header (and, on a phone, the only label there is room for) */
export function useSection(): { group: string; title: string; href: string; detail: string | null } | null {
  const pathname = usePathname();
  const active = activeNav(pathname);
  if (!active || !pathname) return null;
  return { group: active.group, title: active.item.title, href: active.item.href, detail: detailOf(pathname, active.item.href) };
}

/**
 * Breadcrumbs under the header on wider screens: group, section, and what is open in it. Each part that is a
 * place is a link; the last is where the person is.
 */
export function SectionTrail() {
  const section = useSection();
  if (!section) return null;
  return (
    <nav aria-label="Breadcrumb" className="hidden border-b bg-background px-4 md:block lg:px-6">
      <ol className="flex min-h-10 items-center gap-1.5 text-sm text-muted-foreground">
        <li>{section.group}</li>
        <li aria-hidden>
          <ChevronRight className="h-3.5 w-3.5" />
        </li>
        <li>
          {section.detail ? (
            <Link href={section.href} className="rounded-sm hover:text-foreground hover:underline">
              {section.title}
            </Link>
          ) : (
            <span aria-current="page" className="font-medium text-foreground">
              {section.title}
            </span>
          )}
        </li>
        {section.detail && (
          <>
            <li aria-hidden>
              <ChevronRight className="h-3.5 w-3.5" />
            </li>
            <li aria-current="page" className="max-w-[40ch] truncate font-medium text-foreground">
              {section.detail}
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}
