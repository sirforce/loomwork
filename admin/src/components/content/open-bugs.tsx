'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { contentNotesApi, openBugs } from '@/lib/content-notes';

/** Open review bugs per item of one kind, keyed as `summaryKey` does. Empty while loading and when it fails. */
export function useOpenBugs(type: 'page' | 'post' | 'collection_item'): Map<string, number> {
  const [bugs, setBugs] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let current = true;
    contentNotesApi.summary(type).then(
      (rows) => {
        if (current) setBugs(openBugs(rows));
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [type]);
  return bugs;
}

/** "2 bugs" beside an item's status in a content list (spec 071). Nothing when there are none. */
export function OpenBugsBadge({ count }: { count: number | undefined }) {
  if (!count) return null;
  return (
    <Badge variant="destructive" title="Open review notes of type Bug">
      {count} {count === 1 ? 'bug' : 'bugs'}
    </Badge>
  );
}
