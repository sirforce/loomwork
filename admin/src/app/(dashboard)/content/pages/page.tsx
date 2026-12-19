'use client';

import { useState, useEffect } from 'react';
import { RestrictedBadge } from '@/components/content/access-card';
import { OpenBugsBadge, useOpenBugs } from '@/components/content/open-bugs';
import { useRouter } from 'next/navigation';
import { Plus, Search, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cmsApi, type Page, type PageType } from '@/lib/cms-api';
import { CreatePageDialog } from '@/components/content/create-page-dialog';

export default function PagesListPage() {
  const router = useRouter();
  const [pages, setPages] = useState<Page[]>([]);
  const bugs = useOpenBugs('page');
  const [pageTypes, setPageTypes] = useState<PageType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPageType, setSelectedPageType] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const pageSize = 10;

  useEffect(() => {
    fetchPageTypes();
  }, []);

  useEffect(() => {
    fetchPages();
  }, [selectedPageType, currentPage]);

  async function fetchPageTypes() {
    try {
      const types = await cmsApi.listPageTypes();
      setPageTypes(types);
    } catch (err) {
      console.error('Failed to fetch page types:', err);
    }
  }

  async function fetchPages() {
    setLoading(true);
    setError(null);
    try {
      const pageType =
        selectedPageType === 'all' ? undefined : selectedPageType;
      const response = await cmsApi.listPages(pageType, {
        page: currentPage,
        page_size: pageSize,
        // Editors see every page, drafts too (preview uses the write key)
        preview: 1,
      });
      setPages(response.data);
      setTotalCount(response.meta.count);
    } catch (err) {
      console.error('Failed to fetch pages:', err);
      setError('Failed to load pages. Make sure the CMS API is running.');
    } finally {
      setLoading(false);
    }
  }

  const filteredPages = pages.filter((page) => {
    const status = page.status ?? (page.published ? 'published' : 'draft');
    if (selectedStatus !== 'all' && status !== selectedStatus) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const name = (page.name || page.slug).toLowerCase();
      if (!name.includes(query)) return false;
    }
    return true;
  });

  const totalPages = Math.ceil(totalCount / pageSize);

  function formatDate(dateString: string | null) {
    if (!dateString) return 'Never';
    const date = new Date(dateString);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    if (hours < 1) return 'Less than an hour ago';
    if (hours < 24) return `${hours} hours ago`;
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days} days ago`;
    return date.toLocaleDateString();
  }

  return (
    <div className="container mx-auto py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Pages</h1>
          <p className="text-muted-foreground">
            Manage your content pages
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Create Page
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search pages..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={selectedPageType} onValueChange={setSelectedPageType}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Page Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="*">Single Pages</SelectItem>
                {pageTypes.map((pt) => (
                  <SelectItem key={pt.slug} value={pt.slug}>
                    {pt.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="published">Published</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {error ? (
            <div className="text-center py-8">
              <p className="text-destructive">{error}</p>
              <Button variant="outline" onClick={fetchPages} className="mt-4">
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="text-center py-8 text-muted-foreground">
              Loading pages...
            </div>
          ) : filteredPages.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No pages found
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPages.map((page) => (
                <div
                  key={`${page.page_type || '*'}-${page.slug}`}
                  className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted/50 cursor-pointer transition-colors"
                  onClick={() =>
                    router.push(
                      `/content/pages/${page.page_type || '*'}/${page.slug}`
                    )
                  }
                >
                  <div className="flex items-center gap-3">
                    <FileText className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <div className="font-medium">
                        {page.name || page.slug}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {page.page_type || 'Single Page'} · Updated{' '}
                        {formatDate(page.updated)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <OpenBugsBadge count={bugs.get(`${page.page_type || '*'}/${page.slug}`)} />
                    <RestrictedBadge access={page.access} />
                    <Badge
                      variant={page.status === 'published' ? 'default' : 'secondary'}
                    >
                      {page.status || (page.published ? 'Published' : 'Draft')}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-6 pt-4 border-t">
              <div className="text-sm text-muted-foreground">
                Showing {(currentPage - 1) * pageSize + 1}-
                {Math.min(currentPage * pageSize, totalCount)} of {totalCount}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <CreatePageDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        pageTypes={pageTypes}
        onPageCreated={() => {
          fetchPages();
          setCreateOpen(false);
        }}
      />
    </div>
  );
}
