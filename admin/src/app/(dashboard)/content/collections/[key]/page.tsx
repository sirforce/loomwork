'use client';

import { ScheduledBadge, useScheduleMarks } from '@/components/content/editor-schedule';
import { fetchAll, pageOf } from '@/lib/list-paging';
import { useState, useEffect } from 'react';
import { RestrictedBadge } from '@/components/content/access-card';
import { UnpublishedBadge } from '@/components/content/unpublished-changes';
import { OpenBugsBadge, useOpenBugs } from '@/components/content/open-bugs';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { cmsApi, CMSApiError, type Collection, type CollectionItem } from '@/lib/cms-api';
import { CreateCollectionItemDialog } from '@/components/content/create-collection-item-dialog';

export default function CollectionItemsPage() {
  const params = useParams();
  const router = useRouter();
  const collectionKey = params.key as string;
  // Spec 083: which items are scheduled, read once for the list
  const scheduled = useScheduleMarks('collection_item');

  const [collection, setCollection] = useState<Collection | null>(null);
  const [items, setItems] = useState<CollectionItem[]>([]);
  const bugs = useOpenBugs('collection_item');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const pageSize = 10;

  useEffect(() => {
    // Look the collection up first: a missing one (e.g. the commerce catalog not installed yet) is a normal state
    fetchCollection().then((found) => {
      if (found) fetchItems();
    });
  }, [collectionKey]);

  async function fetchCollection(): Promise<boolean> {
    try {
      const data = await cmsApi.getCollection(collectionKey);
      setCollection(data);
      setNotFound(false);
      return true;
    } catch (err) {
      if (err instanceof CMSApiError && err.status === 404) {
        setNotFound(true);
        setLoading(false);
        return false;
      }
      console.error('Failed to fetch collection:', err);
      return true;
    }
  }

  async function fetchItems() {
    setLoading(true);
    setError(null);
    try {
      // Every item: the search below works on all of them. The editor's list has draft items too.
      const all = await fetchAll((page, page_size) => cmsApi.listCollectionItems(collectionKey, { page, page_size, preview: 1 }));
      setItems(all.rows);
      setTotalCount(all.rows.length);
    } catch (err) {
      console.error('Failed to fetch items:', err);
      setError('Failed to load collection items.');
    } finally {
      setLoading(false);
    }
  }

  const filteredItems = items.filter((item) => {
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const name = String(item.name || item.title || '').toLowerCase();
      if (!name.includes(query)) return false;
    }
    return true;
  });

  const view = pageOf(filteredItems, currentPage, pageSize);
  const totalPages = view.totalPages;

  // Get display columns from first item or collection fields
  function getDisplayValue(item: CollectionItem, key: string): string {
    const value = item[key];
    if (value === null || value === undefined) return '-';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  const displayFields = collection?.fields?.slice(0, 3) || [];

  if (notFound) {
    const commerce = collectionKey === 'products' || collectionKey === 'product-categories';
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-2xl font-bold">{commerce ? 'Products' : collectionKey}</h1>
        {commerce ? (
          <>
            <p className="mt-3 text-muted-foreground">
              The commerce catalog isn&apos;t installed in this environment yet. Install it to add products, variants and prices.
            </p>
            <Button asChild className="mt-6">
              <Link href="/settings/commerce">Go to Settings → Commerce</Link>
            </Button>
          </>
        ) : (
          <>
            <p className="mt-3 text-muted-foreground">There&apos;s no collection called “{collectionKey}” in this environment.</p>
            <Button asChild variant="outline" className="mt-6">
              <Link href="/content/collections">All collections</Link>
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8">
      <div className="mb-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/content/collections')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Collections
        </Button>

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">
              {collection?.name || collectionKey}
            </h1>
            <p className="text-muted-foreground">
              {totalCount} items in this collection
            </p>
          </div>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add Item
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search items..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="pl-10"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {error ? (
            <div className="text-center py-8">
              <p className="text-destructive">{error}</p>
              <Button variant="outline" onClick={fetchItems} className="mt-4">
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="text-center py-8 text-muted-foreground">
              Loading items...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No items found
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-3 px-4 font-medium">ID</th>
                    {displayFields.map((field) => (
                      <th key={field.key} className="text-left py-3 px-4 font-medium">
                        {field.name}
                      </th>
                    ))}
                    <th className="text-right py-3 px-4 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((item) => (
                    <tr
                      key={item.meta.id}
                      className="border-b hover:bg-muted/50 cursor-pointer"
                      onClick={() =>
                        router.push(
                          `/content/collections/${collectionKey}/${item.meta.id}`
                        )
                      }
                    >
                      <td className="py-3 px-4">
                        <span className="flex items-center gap-2">
                          <Badge variant="outline">{item.meta.id}</Badge>
                          <OpenBugsBadge count={bugs.get(`${collectionKey}/${item.meta.id}`)} />
                          <UnpublishedBadge waiting={item.meta.has_unpublished_changes} />
                    <ScheduledBadge row={scheduled.get(`${collectionKey}/${item.meta.id}`)} />
                          <RestrictedBadge access={item.meta.access} />
                        </span>
                      </td>
                      {displayFields.map((field) => (
                        <td key={field.key} className="py-3 px-4">
                          {getDisplayValue(item, field.key)}
                        </td>
                      ))}
                      <td className="py-3 px-4 text-right">
                        <Button variant="ghost" size="sm">
                          Edit
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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

      {collection && (
        <CreateCollectionItemDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          collection={collection}
          onItemCreated={() => {
            fetchItems();
            setCreateOpen(false);
          }}
        />
      )}
    </div>
  );
}
