'use client';

import { useParams } from 'next/navigation';
import { FileText, Save, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ContentBreadcrumbs } from '@/components/layout/breadcrumbs';
import { ContentActions } from '@/components/content/content-actions';

export default function PageEditorPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const envSlug = params.envSlug as string;
  const pageType = params.pageType as string;
  const pageSlug = params.pageSlug as string;

  // Format page slug for display
  const pageName = pageSlug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <ContentBreadcrumbs
            tenantSlug={tenantSlug}
            tenantName={tenantSlug}
            envSlug={envSlug}
            envName={envSlug}
            contentType="pages"
            contentTypeName={pageType}
            itemName={pageName}
          />
          <h1 className="text-2xl font-bold mt-2">{pageName}</h1>
          <p className="text-muted-foreground">
            Page Type: {pageType}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ContentActions />
          <Button variant="outline">
            <Eye className="h-4 w-4 mr-2" />
            Preview
          </Button>
          <Button>
            <Save className="h-4 w-4 mr-2" />
            Save
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Page Editor
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-12 text-muted-foreground">
            <p>Page editor for: {pageSlug}</p>
            <p className="text-sm mt-2">
              This page demonstrates the deep-linking URL structure.
            </p>
            <p className="text-sm mt-4 font-mono bg-muted p-2 rounded">
              /t/{tenantSlug}/e/{envSlug}/content/pages/{pageType}/{pageSlug}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
