'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Upload,
  Trash2,
  Image as ImageIcon,
  Video,
  FileText,
  Search,
  Grid,
  List,
  AlertCircle,
  Copy,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';
import { MediaCreditsForm } from '@/components/media/media-credits-form';
import { mediaCreditsAccess, type MediaCredits } from '@/lib/media/credits';
import { useSession } from '@/lib/auth-client';
import { proxyFetch } from '@/lib/proxy-fetch';

interface MediaAsset {
  id: string;
  filename: string;
  mime_type: string;
  size: number;
  url: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  created_at: string;
  /** Spec 063: credit and licence */
  credit?: string | null;
  creator?: string | null;
  creator_url?: string | null;
  license?: string | null;
  license_url?: string | null;
  acquire_license_page?: string | null;
}

type MediaType = 'image' | 'video' | 'document';
type ViewMode = 'grid' | 'list';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getMediaType(mimeType: string): MediaType {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  return 'document';
}

function getMediaIcon(type: MediaType) {
  switch (type) {
    case 'image':
      return ImageIcon;
    case 'video':
      return Video;
    default:
      return FileText;
  }
}

export default function MediaLibraryPage() {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cmsApiUrl, setCmsApiUrl] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<MediaType | 'all'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  // Pagination
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const pageSize = 24;

  // Upload state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadUrl, setUploadUrl] = useState('');

  // Detail view
  const [selectedAsset, setSelectedAsset] = useState<MediaAsset | null>(null);

  // Delete state
  const [deleteAsset, setDeleteAsset] = useState<MediaAsset | null>(null);

  // Drag and drop
  const [isDragging, setIsDragging] = useState(false);

  // Who may edit credits (spec 063): editors and above
  const { data: session } = useSession();
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/session/context')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => !cancelled && setRole(data?.role ?? null))
      .catch(() => !cancelled && setRole(null));
    return () => {
      cancelled = true;
    };
  }, []);
  const sessionUser = (session?.user ?? {}) as { isSuperAdmin?: boolean; isDemoVisitor?: boolean };
  const creditsAccess = mediaCreditsAccess({ role, isSuperAdmin: sessionUser.isSuperAdmin === true, isDemoVisitor: sessionUser.isDemoVisitor === true });

  async function saveCredits(asset: MediaAsset, patch: MediaCredits) {
    if (!cmsApiUrl) return;
    const response = await proxyFetch(`${cmsApiUrl}/media/${asset.id}/`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error?.message ?? body?.error ?? 'Saving failed');
    const updated = { ...asset, ...(body?.data ?? patch) } as MediaAsset;
    setAssets((list) => list.map((a) => (a.id === updated.id ? updated : a)));
    setSelectedAsset(updated);
  }

  useEffect(() => {
    // Same-origin proxy: authenticates the session and adds the active environment's API key
    const apiUrl = '/api/cms';
    setCmsApiUrl(apiUrl);
    fetchAssets(apiUrl);
  }, [page, search, typeFilter]);

  async function fetchAssets(apiUrl: string) {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: page.toString(),
        page_size: pageSize.toString(),
      });
      if (search) params.set('search', search);
      if (typeFilter !== 'all') params.set('type', typeFilter);

      const response = await proxyFetch(`${apiUrl}/media/?${params}`, {
        credentials: 'include',
      });

      if (!response.ok) {
        if (response.status === 401) {
          setError('Your session has expired. Please sign in again.');
          return;
        }
        if (response.status === 400) {
          setError('Select a tenant and environment to view its media.');
          return;
        }
        throw new Error('Failed to fetch media');
      }

      const data = await response.json();
      setAssets(data.data || []);
      setTotalCount(data.meta?.count || 0);
    } catch {
      setError('Failed to load media. Make sure the CMS API is running.');
    } finally {
      setLoading(false);
    }
  }

  async function handleUploadFile(file: File) {
    if (!cmsApiUrl) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await proxyFetch(`${cmsApiUrl}/media/`, {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to upload file');
      }

      await fetchAssets(cmsApiUrl);
      setUploadOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload file');
    } finally {
      setUploading(false);
    }
  }

  async function handleUploadUrl() {
    if (!cmsApiUrl || !uploadUrl) return;

    setUploading(true);
    try {
      const response = await proxyFetch(`${cmsApiUrl}/media/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ url: uploadUrl }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to upload from URL');
      }

      await fetchAssets(cmsApiUrl);
      setUploadOpen(false);
      setUploadUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload from URL');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete() {
    if (!cmsApiUrl || !deleteAsset) return;

    try {
      const response = await proxyFetch(`${cmsApiUrl}/media/${deleteAsset.id}/`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to delete asset');
      }

      await fetchAssets(cmsApiUrl);
      if (selectedAsset?.id === deleteAsset.id) {
        setSelectedAsset(null);
      }
    } catch {
      setError('Failed to delete asset');
    } finally {
      setDeleteAsset(null);
    }
  }

  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text);
  }

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      handleUploadFile(files[0]);
    }
  }, [cmsApiUrl]);

  const totalPages = Math.ceil(totalCount / pageSize);

  if (loading && assets.length === 0) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-muted-foreground">Loading media library...</div>
      </div>
    );
  }

  return (
    <div
      className="container mx-auto py-8"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag overlay */}
      {isDragging && (
        <div className="fixed inset-0 bg-primary/10 border-4 border-dashed border-primary z-50 flex items-center justify-center">
          <div className="text-center">
            <Upload className="h-16 w-16 mx-auto text-primary mb-4" />
            <p className="text-xl font-medium">Drop file to upload</p>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Media Library</h1>
          <p className="text-muted-foreground">
            {totalCount} asset{totalCount !== 1 ? 's' : ''}
          </p>
        </div>
        <Button onClick={() => setUploadOpen(true)}>
          <Upload className="h-4 w-4 mr-2" />
          Upload
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 p-3 rounded-md mb-6">
          <AlertCircle className="h-4 w-4" />
          {error}
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => setError(null)}
          >
            Dismiss
          </Button>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-4 mb-6">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search files..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-10"
          />
        </div>
        <Select
          value={typeFilter}
          onValueChange={(value) => {
            setTypeFilter(value as MediaType | 'all');
            setPage(1);
          }}
        >
          <SelectTrigger className="w-40">
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="image">Images</SelectItem>
            <SelectItem value="video">Videos</SelectItem>
            <SelectItem value="document">Documents</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex border rounded-md">
          <Button
            variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
            size="icon"
            onClick={() => setViewMode('grid')}
          >
            <Grid className="h-4 w-4" />
          </Button>
          <Button
            variant={viewMode === 'list' ? 'secondary' : 'ghost'}
            size="icon"
            onClick={() => setViewMode('list')}
          >
            <List className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Asset Grid/List */}
      {assets.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <ImageIcon className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="font-medium mb-2">No media found</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Upload files or drag and drop to get started
            </p>
            <Button onClick={() => setUploadOpen(true)}>
              <Upload className="h-4 w-4 mr-2" />
              Upload
            </Button>
          </CardContent>
        </Card>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {assets.map((asset) => {
            const type = getMediaType(asset.mime_type);
            const Icon = getMediaIcon(type);

            return (
              <Card
                key={asset.id}
                className="cursor-pointer hover:ring-2 hover:ring-primary transition-all overflow-hidden"
                onClick={() => setSelectedAsset(asset)}
              >
                <div className="aspect-square relative bg-muted flex items-center justify-center">
                  {type === 'image' ? (
                    <img
                      src={asset.url}
                      alt={asset.filename}
                      className="object-cover w-full h-full"
                    />
                  ) : (
                    <Icon className="h-12 w-12 text-muted-foreground" />
                  )}
                </div>
                <CardContent className="p-2">
                  <p className="text-xs font-medium truncate">{asset.filename}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatFileSize(asset.size)}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {assets.map((asset) => {
            const type = getMediaType(asset.mime_type);
            const Icon = getMediaIcon(type);

            return (
              <Card
                key={asset.id}
                className="cursor-pointer hover:bg-muted/50 transition-colors"
                onClick={() => setSelectedAsset(asset)}
              >
                <CardContent className="flex items-center gap-4 p-3">
                  <div className="w-12 h-12 bg-muted rounded flex items-center justify-center overflow-hidden">
                    {type === 'image' ? (
                      <img
                        src={asset.url}
                        alt={asset.filename}
                        className="object-cover w-full h-full"
                      />
                    ) : (
                      <Icon className="h-6 w-6 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{asset.filename}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatFileSize(asset.size)} • {new Date(asset.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <Badge variant="outline">{type}</Badge>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-6">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
          >
            Next
          </Button>
        </div>
      )}

      {/* Upload Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload Media</DialogTitle>
            <DialogDescription>
              Upload a file or provide a URL to import
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="border-2 border-dashed rounded-lg p-8 text-center">
              <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground mb-2">
                Drag and drop or click to select
              </p>
              <input
                type="file"
                className="hidden"
                id="file-upload"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadFile(file);
                }}
              />
              <Button variant="outline" asChild>
                <label htmlFor="file-upload" className="cursor-pointer">
                  Select File
                </label>
              </Button>
            </div>
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">
                  Or import from URL
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <Input
                placeholder="https://example.com/image.jpg"
                value={uploadUrl}
                onChange={(e) => setUploadUrl(e.target.value)}
              />
              <Button
                onClick={handleUploadUrl}
                disabled={uploading || !uploadUrl}
              >
                Import
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Asset Detail Dialog */}
      <Dialog open={!!selectedAsset} onOpenChange={() => setSelectedAsset(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {selectedAsset?.filename}
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => window.open(selectedAsset?.url, '_blank', 'noopener,noreferrer')}
              >
                <ExternalLink className="h-4 w-4" />
              </Button>
            </DialogTitle>
          </DialogHeader>
          {selectedAsset && (
            <div className="space-y-4">
              <div className="bg-muted rounded-lg overflow-hidden flex items-center justify-center max-h-96">
                {getMediaType(selectedAsset.mime_type) === 'image' ? (
                  <img
                    src={selectedAsset.url}
                    alt={selectedAsset.filename}
                    className="max-w-full max-h-96 object-contain"
                  />
                ) : getMediaType(selectedAsset.mime_type) === 'video' ? (
                  <video
                    src={selectedAsset.url}
                    controls
                    className="max-w-full max-h-96"
                  />
                ) : (
                  <FileText className="h-24 w-24 text-muted-foreground" />
                )}
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Type:</span>{' '}
                  {selectedAsset.mime_type}
                </div>
                <div>
                  <span className="text-muted-foreground">Size:</span>{' '}
                  {formatFileSize(selectedAsset.size)}
                </div>
                {selectedAsset.width && selectedAsset.height && (
                  <div>
                    <span className="text-muted-foreground">Dimensions:</span>{' '}
                    {selectedAsset.width} x {selectedAsset.height}
                  </div>
                )}
                <div>
                  <span className="text-muted-foreground">Uploaded:</span>{' '}
                  {new Date(selectedAsset.created_at).toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={selectedAsset.url}
                  readOnly
                  className="font-mono text-xs"
                />
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => copyToClipboard(selectedAsset.url)}
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <MediaCreditsForm
                asset={selectedAsset}
                canEdit={creditsAccess.canEdit}
                readOnlyReason={creditsAccess.reason}
                onSave={(patch) => saveCredits(selectedAsset, patch)}
              />
            </div>
          )}
          <DialogFooter>
            <Button
              variant="destructive"
              onClick={() => {
                setDeleteAsset(selectedAsset);
              }}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <DeleteConfirmDialog
        open={!!deleteAsset}
        onOpenChange={() => setDeleteAsset(null)}
        onConfirm={handleDelete}
        title="Delete Media"
        description={`Are you sure you want to delete "${deleteAsset?.filename}"? This action cannot be undone.`}
      />
    </div>
  );
}
