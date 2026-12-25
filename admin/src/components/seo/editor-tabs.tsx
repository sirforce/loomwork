'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const TALL = 'min-h-11 px-4';

/** Content, SEO (spec 039) and History (spec 083) tabs for the content editors. */
export function EditorTabs({ children, seo, history }: { children: ReactNode; seo: ReactNode; history?: ReactNode }) {
  return (
    <Tabs defaultValue="content" className="space-y-6">
      {/* Taller than the shared tabs: these are pressed on a phone, in the middle of a long page (44 px) */}
      <TabsList className="h-auto">
        <TabsTrigger value="content" className={TALL}>Content</TabsTrigger>
        <TabsTrigger value="seo" className={TALL}>SEO</TabsTrigger>
        {history && <TabsTrigger value="history" className={TALL}>History</TabsTrigger>}
      </TabsList>
      <TabsContent value="content">{children}</TabsContent>
      <TabsContent value="seo">{seo}</TabsContent>
      {/* Asked for when the tab is opened, and again each time: it shows what is saved now */}
      {history && <TabsContent value="history">{history}</TabsContent>}
    </Tabs>
  );
}
