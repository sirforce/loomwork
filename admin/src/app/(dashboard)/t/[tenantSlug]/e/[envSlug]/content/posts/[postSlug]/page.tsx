'use client';

import { useParams } from 'next/navigation';
import { Newspaper, Save, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ContentBreadcrumbs } from '@/components/layout/breadcrumbs';
import { ContentActions } from '@/components/content/content-actions';

export default function PostEditorPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const envSlug = params.envSlug as string;
  const postSlug = params.postSlug as string;

  // Format post slug for display
  const postName = postSlug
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
            contentType="posts"
            itemName={postName}
          />
          <h1 className="text-2xl font-bold mt-2">{postName}</h1>
          <p className="text-muted-foreground">
            Edit blog post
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
            <Newspaper className="h-5 w-5" />
            Post Editor
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-12 text-muted-foreground">
            <p>Post editor for: {postSlug}</p>
            <p className="text-sm mt-2">
              This page demonstrates the deep-linking URL structure.
            </p>
            <p className="text-sm mt-4 font-mono bg-muted p-2 rounded">
              /t/{tenantSlug}/e/{envSlug}/content/posts/{postSlug}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
