'use client';

import { useParams } from 'next/navigation';
import { Database, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ContentBreadcrumbs } from '@/components/layout/breadcrumbs';
import { ContentActions } from '@/components/content/content-actions';

export default function CollectionsListPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const envSlug = params.envSlug as string;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <ContentBreadcrumbs
            tenantSlug={tenantSlug}
            tenantName={tenantSlug}
            envSlug={envSlug}
            envName={envSlug}
            contentType="collections"
          />
          <h1 className="text-2xl font-bold mt-2">Collections</h1>
          <p className="text-muted-foreground">
            Manage your content collections
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ContentActions />
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            New Collection
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All Collections</CardTitle>
          <CardDescription>
            View and edit your content collections
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-center py-12 text-muted-foreground">
            <Database className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No collections yet</p>
            <p className="text-sm">Create your first collection to get started</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
