'use client';

import { useParams } from 'next/navigation';
import { Newspaper, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ContentBreadcrumbs } from '@/components/layout/breadcrumbs';
import { ContentActions } from '@/components/content/content-actions';

export default function PostsListPage() {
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
            contentType="posts"
          />
          <h1 className="text-2xl font-bold mt-2">Blog Posts</h1>
          <p className="text-muted-foreground">
            Manage your blog posts
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ContentActions />
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            New Post
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All Posts</CardTitle>
          <CardDescription>
            View and edit your blog posts
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-center py-12 text-muted-foreground">
            <Newspaper className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No posts yet</p>
            <p className="text-sm">Create your first post to get started</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
