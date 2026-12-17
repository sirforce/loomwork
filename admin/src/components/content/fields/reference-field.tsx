'use client';

import { useState, useEffect } from 'react';
import { X, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cmsApi } from '@/lib/cms-api';
import type { FieldProps } from './types';

interface ReferenceValue {
  type: string;
  slug?: string;
  id?: number;
  title?: string;
}

export function ReferenceField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<{ slug?: string; id?: number; title: string }>
  >([]);
  const [loading, setLoading] = useState(false);

  const referenceValue = value as ReferenceValue | null;
  const referenceType = field.reference || 'pages';

  useEffect(() => {
    if (isDialogOpen && searchQuery.length >= 2) {
      searchContent();
    }
  }, [searchQuery, isDialogOpen]);

  async function searchContent() {
    setLoading(true);
    try {
      if (referenceType === 'pages') {
        const response = await cmsApi.listPages(undefined, { page_size: 20 });
        const filtered = response.data.filter((p) =>
          p.name?.toLowerCase().includes(searchQuery.toLowerCase())
        );
        setSearchResults(
          filtered.map((p) => ({
            slug: p.slug,
            title: p.name || p.slug,
          }))
        );
      } else if (referenceType === 'posts') {
        const response = await cmsApi.listPosts({ page_size: 20 });
        const filtered = response.data.filter((p) =>
          p.title?.toLowerCase().includes(searchQuery.toLowerCase())
        );
        setSearchResults(
          filtered.map((p) => ({
            slug: p.slug,
            title: p.title,
          }))
        );
      } else {
        // Collection reference
        const response = await cmsApi.listCollectionItems(referenceType, {
          page_size: 20,
        });
        setSearchResults(
          response.data.map((item) => ({
            id: item.meta.id,
            title: String(item.name || item.title || `Item ${item.meta.id}`),
          }))
        );
      }
    } catch (err) {
      console.error('Failed to search content:', err);
    } finally {
      setLoading(false);
    }
  }

  function handleSelect(item: { slug?: string; id?: number; title: string }) {
    onChange({
      type: referenceType,
      slug: item.slug,
      id: item.id,
      title: item.title,
    });
    setIsDialogOpen(false);
    setSearchQuery('');
  }

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-500 ml-1">*</span>}
      </Label>

      {referenceValue ? (
        <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/30">
          <div>
            <div className="font-medium">{referenceValue.title}</div>
            <div className="text-sm text-muted-foreground">
              {referenceType} /{' '}
              {referenceValue.slug || referenceValue.id}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onChange(null)}
            disabled={disabled}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <Button
          variant="outline"
          className="w-full justify-start"
          onClick={() => setIsDialogOpen(true)}
          disabled={disabled}
        >
          <Search className="mr-2 h-4 w-4" />
          Select {referenceType}
        </Button>
      )}

      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Select {referenceType}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Input
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />

            <div className="max-h-[300px] overflow-y-auto space-y-2">
              {loading ? (
                <div className="text-center py-4 text-muted-foreground">
                  Loading...
                </div>
              ) : searchResults.length > 0 ? (
                searchResults.map((item) => (
                  <button
                    key={item.slug || item.id}
                    className="w-full text-left p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                    onClick={() => handleSelect(item)}
                  >
                    <div className="font-medium">{item.title}</div>
                    <div className="text-sm text-muted-foreground">
                      {item.slug || item.id}
                    </div>
                  </button>
                ))
              ) : searchQuery.length >= 2 ? (
                <div className="text-center py-4 text-muted-foreground">
                  No results found
                </div>
              ) : (
                <div className="text-center py-4 text-muted-foreground">
                  Type at least 2 characters to search
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
