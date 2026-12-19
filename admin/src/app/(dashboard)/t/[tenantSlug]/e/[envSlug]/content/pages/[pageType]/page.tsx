'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { FileText, Plus, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ContentBreadcrumbs } from '@/components/layout/breadcrumbs';
import { ContentActions } from '@/components/content/content-actions';

export default function PageTypeListPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const envSlug = params.envSlug as string;
  const pageType = params.pageType as string;

  // Format page type for display
  const pageTypeName = pageType
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

  // Example pages for demonstration
  const examplePages = [
    { slug: 'example-page-1', title: 'Example Page 1', status: 'published' },
    { slug: 'example-page-2', title: 'Example Page 2', status: 'draft' },
  ];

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
            contentTypeName={pageTypeName}
          />
          <h1 className="text-2xl font-bold mt-2">{pageTypeName}</h1>
          <p className="text-muted-foreground">
            Manage your {pageTypeName.toLowerCase()} pages
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ContentActions />
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            New {pageTypeName}
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All {pageTypeName}</CardTitle>
          <CardDescription>
            View and edit pages of type &quot;{pageType}&quot;
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="divide-y">
            {examplePages.map((page) => (
              <Link
                key={page.slug}
                href={`/t/${tenantSlug}/e/${envSlug}/content/pages/${pageType}/${page.slug}`}
                className="flex items-center justify-between py-4 hover:bg-muted/50 px-2 -mx-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-3">
                  <FileText className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium">{page.title}</p>
                    <p className="text-sm text-muted-foreground">{page.slug}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs px-2 py-1 rounded ${
                      page.status === 'published'
                        ? 'bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/20 dark:text-amber-400'
                    }`}
                  >
                    {page.status}
                  </span>
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                </div>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
