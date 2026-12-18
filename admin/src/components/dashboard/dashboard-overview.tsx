'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileText, BookOpen, Database, Image as ImageIcon } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { proxyFetch } from '@/lib/proxy-fetch';

interface Overview {
  counts: {
    pages: { total: number; published: number };
    posts: { total: number; published: number };
    collection_items: { total: number; published: number };
    media: number;
  };
  recent: Array<{
    type: 'page' | 'post' | 'collection_item';
    id: string;
    slug: string | null;
    status: 'draft' | 'published' | 'scheduled';
    updated: string;
  }>;
}

const TYPE_LABEL = { page: 'Page', post: 'Post', collection_item: 'Collection item' } as const;

function timeAgo(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

const NO_ENVIRONMENT = 'No active environment selected';

/**
 * Live content counts and recent changes for the active environment. Right
 * after sign-in the server is still selecting a default environment, so a
 * "no active environment" answer is retried once and then shown as an empty
 * state, not as an error.
 */
export function DashboardOverview({ retryDelayMs = 800 }: { retryDelayMs?: number } = {}) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noEnvironment, setNoEnvironment] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = (attempt: number) => {
      proxyFetch('/api/cms/admin/overview/')
        .then(async (res) => {
          const body = await res.json().catch(() => ({}));
          if (cancelled) return;
          if (res.ok) {
            setNoEnvironment(false);
            setOverview(body.data);
            return;
          }
          const message: string = body.error || body.message || 'Failed to load the overview';
          if (res.status === 400 && message === NO_ENVIRONMENT) {
            if (attempt === 0) timer = setTimeout(() => load(1), retryDelayMs);
            else setNoEnvironment(true);
            return;
          }
          setError(message);
        })
        .catch((e: Error) => !cancelled && setError(e.message));
    };
    load(0);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [retryDelayMs]);

  const c = overview?.counts;
  const stats = [
    { title: 'Pages', value: c?.pages.total, sub: c && `${c.pages.published} published`, icon: FileText, href: '/content/pages' },
    { title: 'Blog Posts', value: c?.posts.total, sub: c && `${c.posts.published} published`, icon: BookOpen, href: '/content/posts' },
    { title: 'Collection items', value: c?.collection_items.total, sub: c && `${c.collection_items.published} published`, icon: Database, href: '/content/collections' },
    { title: 'Media', value: c?.media, sub: 'files', icon: ImageIcon, href: '/content/media' },
  ];

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-destructive">{error}</p>}
      {noEnvironment && (
        <p className="text-sm text-muted-foreground">
          No environment is selected yet.{' '}
          <Link href="/select-tenant" className="font-medium text-primary underline-offset-4 hover:underline">
            Choose a tenant
          </Link>{' '}
          to see its content.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {stats.map(({ title, value, sub, icon: Icon, href }) => (
          <Link key={title} href={href}>
            <Card className="transition-colors hover:border-primary/40">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{title}</CardTitle>
                <Icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="font-display text-2xl font-bold">{value ?? '–'}</div>
                <p className="text-xs text-muted-foreground">{sub ?? ' '}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>Latest changes in this environment</CardDescription>
        </CardHeader>
        <CardContent>
          {!overview?.recent.length ? (
            <p className="text-sm text-muted-foreground">No content yet</p>
          ) : (
            <ul className="divide-y">
              {overview.recent.map((item) => (
                <li key={`${item.type}-${item.id}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="text-muted-foreground">{TYPE_LABEL[item.type]}</span>
                    <span className="truncate font-medium">{item.slug ?? `#${item.id}`}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge variant={item.status === 'published' ? 'default' : 'secondary'}>{item.status}</Badge>
                    <span className="text-xs text-muted-foreground">{timeAgo(item.updated)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
