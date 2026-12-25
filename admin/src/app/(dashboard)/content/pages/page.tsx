'use client';

import { ScheduledBadge, useScheduleMarks } from '@/components/content/editor-schedule';
import { useState, useEffect } from 'react';
import { RestrictedBadge } from '@/components/content/access-card';
import { UnpublishedBadge } from '@/components/content/unpublished-changes';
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
import Link from 'next/link';
import { cmsApi, type Page, type PageType } from '@/lib/cms-api';
import { fetchAll, pageOf } from '@/lib/list-paging';

import { CreatePageDialog } from '@/components/content/create-page-dialog';

export default function PagesListPage() {
  // Spec 083: which pages are scheduled, read once for the list
  const scheduled = useScheduleMarks('page');
  const router = useRouter();
  const [pages, setPages] = useState<Page[]>([]);
  const bugs = useOpenBugs('page');
  const [pageTypes, setPageTypes] = useState<PageType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  // A link from Settings → Content model names the type whose pages it wants: ?type=<slug>
  const [selectedPageType, setSelectedPageType] = useState<string>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('type')) ?? 'all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  const pageSize = 10;

  useEffect(() => {
    fetchPageTypes();
  }, []);

  useEffect(() => {
    fetchPages();
  }, [selectedPageType]);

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
      // Every page of the chosen type: the status filter and the search below work on all of them, not on
      // the ten that happen to be on screen. Editors see drafts too (preview uses the write key).
      const all = await fetchAll((page, page_size) => cmsApi.listPages(pageType, { page, page_size, preview: 1 }));
      setPages(all.rows);
    } catch (err) {
      console.error('Failed to fetch pages:', err);
      setError('Failed to load pages. Make sure the CMS API is running.');
    } finally {
      setLoading(false);
    }
  }

  const filteredPages = pages.filter((page) => {
    const status = page.status ?? (page.published ? 'published' : 'draft');
    // "Unpublished changes": live pages with a saved draft that is not on the site yet
    if (selectedStatus === 'changes') {
      if (!page.has_unpublished_changes) return false;
    } else if (selectedStatus !== 'all' && status !== selectedStatus) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const name = (page.name || page.slug).toLowerCase();
      if (!name.includes(query)) return false;
    }
    return true;
  });

  const view = pageOf(filteredPages, currentPage, pageSize);
  const totalPages = view.totalPages;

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
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="pl-10"
              />
            </div>
            <Select
              value={selectedPageType}
              onValueChange={(value) => {
                setSelectedPageType(value);
                setCurrentPage(1);
              }}
            >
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
            <Select
              value={selectedStatus}
              onValueChange={(value) => {
                setSelectedStatus(value);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="published">Published</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="changes">Unpublished changes</SelectItem>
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
              {pageTypes.length === 0 ? (
                <p>Pages are made from page types, and there are none yet. Make one under <Link href="/settings/content-model" className="font-medium underline">Settings → Content model</Link>.</p>
              ) : 'No pages found'}
            </div>
          ) : (
            <div className="space-y-3">
              {view.rows.map((page) => (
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
                    <UnpublishedBadge waiting={page.has_unpublished_changes} />
                    <ScheduledBadge row={scheduled.get(`${page.page_type || '*'}/${page.slug}`)} />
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
                Showing {view.from}-{view.to} of {view.total}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={view.page === 1}
                  onClick={() => setCurrentPage(view.page - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={view.page === totalPages}
                  onClick={() => setCurrentPage(view.page + 1)}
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
