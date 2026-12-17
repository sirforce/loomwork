'use client';

import { useEffect, useRef } from 'react';
import type { MotionSectionView } from '@/lib/loomwork/motion';
import { motionSectionHtml } from '@/lib/loomwork/motion-html';
import { mountMotion } from '@/lib/loomwork/motion-dom';

/**
 * A motion section (spec 059): parallax hero, pinned sequence, exploded view, image-sequence scrubber, counters,
 * horizontal story band, colour switcher or feature spotlight. The markup comes from the shared core
 * (`motion-html.ts`, rendered on the server); `motion-dom.ts` adds the scroll and pointer behaviour once mounted.
 * The wrapper uses `display: contents`, so sticky stages and full-bleed layouts behave as if it weren't there.
 */
export function MotionSection({ section }: { section: MotionSectionView }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = motionSectionHtml(section);
  useEffect(() => (ref.current ? mountMotion(ref.current) : undefined), [html]);
  return <div ref={ref} className="lw-motion-host" dangerouslySetInnerHTML={{ __html: html }} />;
}
