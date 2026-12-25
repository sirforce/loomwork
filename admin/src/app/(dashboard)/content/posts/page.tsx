'use client';

import { ScheduledBadge, TrashScheduleNote, useScheduleMarks } from '@/components/content/editor-schedule';
import { fetchAll, pageOf } from '@/lib/list-paging';
import { useState, useEffect } from 'react';
import { RestrictedBadge } from '@/components/content/access-card';
import { UnpublishedBadge } from '@/components/content/unpublished-changes';
import { OpenBugsBadge, useOpenBugs } from '@/components/content/open-bugs';
import { useRouter } from 'next/navigation';
import { Plus, Search, FileText, Trash2 } from 'lucide-react';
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
import { cmsApi, type Post, type Author, type Category } from '@/lib/cms-api';
import { CreatePostDialog } from '@/components/content/create-post-dialog';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';

export default function PostsListPage() {
  // Spec 083: which posts are scheduled, read once for the list
  const scheduled = useScheduleMarks('post');
  const router = useRouter();
  const [posts, setPosts] = useState<Post[]>([]);
  const bugs = useOpenBugs('post');
  const [authors, setAuthors] = useState<Author[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAuthor, setSelectedAuthor] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [toDelete, setToDelete] = useState<Post | null>(null);

  const pageSize = 10;

  useEffect(() => {
    fetchAuthors();
    fetchCategories();
  }, []);

  useEffect(() => {
    fetchPosts();
  }, [selectedAuthor, selectedCategory]);

  async function fetchAuthors() {
    try {
      const data = await cmsApi.listAuthors();
      setAuthors(data);
    } catch (err) {
      console.error('Failed to fetch authors:', err);
    }
  }

  async function fetchCategories() {
    try {
      const data = await cmsApi.listCategories();
      setCategories(data);
    } catch (err) {
      console.error('Failed to fetch categories:', err);
    }
  }

  async function fetchPosts() {
    setLoading(true);
    setError(null);
    try {
      // Every post of the chosen author and category: the status filter and the search below work on all of
      // them. Editors see drafts and scheduled posts too (preview uses the write key).
      const all = await fetchAll((page, page_size) =>
        cmsApi.listPosts({
          page,
          page_size,
          author_slug: selectedAuthor === 'all' ? undefined : selectedAuthor,
          category_slug: selectedCategory === 'all' ? undefined : selectedCategory,
          preview: 1,
        })
      );
      setPosts(all.rows);
    } catch (err) {
      console.error('Failed to fetch posts:', err);
      setError('Failed to load posts. Make sure the CMS API is running.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(post: Post) {
    try {
      await cmsApi.deletePost(post.slug);
      await fetchPosts();
    } catch (err) {
      console.error('Failed to delete post:', err);
      setError(`Failed to delete "${post.title}".`);
    }
  }

  const filteredPosts = posts.filter((post) => {
    if (selectedStatus === 'changes') {
      if (!post.has_unpublished_changes) return false;
    } else if (selectedStatus !== 'all' && post.status !== selectedStatus) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      if (!post.title.toLowerCase().includes(query)) return false;
    }
    return true;
  });

  const view = pageOf(filteredPosts, currentPage, pageSize);
  const totalPages = view.totalPages;

  function formatDate(dateString: string | null) {
    if (!dateString) return '';
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  return (
    <div className="container mx-auto py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Blog Posts</h1>
          <p className="text-muted-foreground">
            Manage your blog content
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Create Post
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search posts..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="pl-10"
              />
            </div>
            <Select value={selectedAuthor} onValueChange={setSelectedAuthor}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Author" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Authors</SelectItem>
                {authors.map((author) => (
                  <SelectItem key={author.slug} value={author.slug}>
                    {author.first_name} {author.last_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={selectedCategory} onValueChange={setSelectedCategory}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat.slug} value={cat.slug}>
                    {cat.name}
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
              <Button variant="outline" onClick={fetchPosts} className="mt-4">
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="text-center py-8 text-muted-foreground">
              Loading posts...
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No posts found
            </div>
          ) : (
            <div className="space-y-3">
              {view.rows.map((post) => (
                <div
                  key={post.slug}
                  className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted/50 cursor-pointer transition-colors"
                  onClick={() => router.push(`/content/posts/${post.slug}`)}
                >
                  <div className="flex items-center gap-3">
                    <FileText className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <div className="font-medium">{post.title}</div>
                      <div className="text-sm text-muted-foreground">
                        {post.author
                          ? `${post.author.first_name} ${post.author.last_name}`
                          : 'No author'}{' '}
                        · {post.categories.map((c) => c.name).join(', ') || 'Uncategorized'}{' '}
                        · {formatDate(post.published || post.created)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <OpenBugsBadge count={bugs.get(post.slug)} />
                    <UnpublishedBadge waiting={post.has_unpublished_changes} />
                    <ScheduledBadge row={scheduled.get(post.slug)} />
                    <RestrictedBadge access={post.access} />
                    <Badge
                      variant={post.status === 'published' ? 'default' : 'secondary'}
                    >
                      {post.status}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11"
                      aria-label={`Delete ${post.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setToDelete(post);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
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

      <DeleteConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        onConfirm={() => toDelete && void handleDelete(toDelete)}
        title="Delete Post"
        description={`This deletes the post "${toDelete?.title ?? ''}". Sites stop showing it, and its slug can be used again.`}
      >
        <TrashScheduleNote schedule={toDelete ? scheduled.get(toDelete.slug) : null} />
      </DeleteConfirmDialog>

      <CreatePostDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        authors={authors}
        categories={categories}
        onPostCreated={() => {
          fetchPosts();
          setCreateOpen(false);
        }}
      />
    </div>
  );
}
