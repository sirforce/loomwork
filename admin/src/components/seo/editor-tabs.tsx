'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/** Content and SEO tabs for the content editors (spec 039). */
export function EditorTabs({ children, seo }: { children: ReactNode; seo: ReactNode }) {
  return (
    <Tabs defaultValue="content" className="space-y-6">
      <TabsList>
        <TabsTrigger value="content">Content</TabsTrigger>
        <TabsTrigger value="seo">SEO</TabsTrigger>
      </TabsList>
      <TabsContent value="content">{children}</TabsContent>
      <TabsContent value="seo">{seo}</TabsContent>
    </Tabs>
  );
}
