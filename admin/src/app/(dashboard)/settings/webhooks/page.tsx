'use client';

import { useState, useEffect } from 'react';
import { Plus, Trash2, Play, RefreshCw, AlertCircle, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DeleteConfirmDialog } from '@/components/shared/delete-confirm-dialog';

interface Webhook {
  id: string;
  name: string;
  url: string;
  events: string[];
  is_active: boolean;
  last_delivery_at: string | null;
  created_at: string;
}

interface Delivery {
  id: string;
  event: string;
  status_code: number | null;
  created_at: string;
  delivered_at: string | null;
}

const WEBHOOK_EVENTS = [
  { value: 'page.published', label: 'Page Published' },
  { value: 'page.draft', label: 'Page Draft Saved' },
  { value: 'page.unpublished', label: 'Page Unpublished' },
  { value: 'page.deleted', label: 'Page Deleted' },
  { value: 'page.all', label: 'All Page Events' },
  { value: 'post.published', label: 'Post Published' },
  { value: 'post.draft', label: 'Post Draft Saved' },
  { value: 'post.deleted', label: 'Post Deleted' },
  { value: 'post.all', label: 'All Post Events' },
  { value: 'collection_item.published', label: 'Collection Item Published' },
  { value: 'collection_item.draft', label: 'Collection Item Draft' },
  { value: 'collection_item.unpublished', label: 'Collection Item Unpublished' },
  { value: 'collection_item.deleted', label: 'Collection Item Deleted' },
  { value: 'collection_item.all', label: 'All Collection Events' },
];

export default function WebhooksPage() {
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cmsApiUrl, setCmsApiUrl] = useState<string | null>(null);

  // Create dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newSecret, setNewSecret] = useState('');
  const [newEvents, setNewEvents] = useState<string[]>([]);

  // Delete dialog state
  const [deleteWebhook, setDeleteWebhook] = useState<Webhook | null>(null);

  // Deliveries dialog state
  const [selectedWebhook, setSelectedWebhook] = useState<Webhook | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loadingDeliveries, setLoadingDeliveries] = useState(false);

  // Testing state
  const [testingId, setTestingId] = useState<string | null>(null);

  useEffect(() => {
    // Same-origin proxy: authenticates the session and adds the active environment's API key
    const apiUrl = '/api/cms';
    setCmsApiUrl(apiUrl);
    fetchWebhooks(apiUrl);
  }, []);

  async function fetchWebhooks(apiUrl: string) {
    try {
      setLoading(true);
      const response = await fetch(`${apiUrl}/admin/webhooks`, {
        credentials: 'include',
      });

      if (!response.ok) {
        if (response.status === 401) {
          setError('Your session has expired. Please sign in again.');
          return;
        }
        if (response.status === 400) {
          setError('Select a tenant and environment to manage its webhooks.');
          return;
        }
        if (response.status === 403) {
          setError('This environment needs an active write API key to manage webhooks.');
          return;
        }
        throw new Error('Failed to fetch webhooks');
      }

      const data = await response.json();
      setWebhooks(data.data || []);
    } catch {
      setError('Failed to load webhooks. Make sure the CMS API is running.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCreate() {
    if (!cmsApiUrl || !newName || !newUrl || newEvents.length === 0) return;

    setCreating(true);
    try {
      const response = await fetch(`${cmsApiUrl}/admin/webhooks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: newName,
          url: newUrl,
          events: newEvents,
          secret: newSecret || undefined,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to create webhook');
      }

      await fetchWebhooks(cmsApiUrl);
      setCreateOpen(false);
      resetForm();
    } catch {
      setError('Failed to create webhook');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete() {
    if (!cmsApiUrl || !deleteWebhook) return;

    try {
      const response = await fetch(`${cmsApiUrl}/admin/webhooks/${deleteWebhook.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to delete webhook');
      }

      await fetchWebhooks(cmsApiUrl);
    } catch {
      setError('Failed to delete webhook');
    } finally {
      setDeleteWebhook(null);
    }
  }

  async function handleToggleActive(webhook: Webhook) {
    if (!cmsApiUrl) return;

    try {
      const response = await fetch(`${cmsApiUrl}/admin/webhooks/${webhook.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ is_active: !webhook.is_active }),
      });

      if (!response.ok) {
        throw new Error('Failed to update webhook');
      }

      await fetchWebhooks(cmsApiUrl);
    } catch {
      setError('Failed to update webhook');
    }
  }

  async function handleTest(webhook: Webhook) {
    if (!cmsApiUrl) return;

    setTestingId(webhook.id);
    try {
      const response = await fetch(`${cmsApiUrl}/admin/webhooks/${webhook.id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ event: webhook.events[0] || 'page.published' }),
      });

      if (!response.ok) {
        throw new Error('Failed to send test webhook');
      }

      // Refresh to see updated delivery
      await fetchWebhooks(cmsApiUrl);
    } catch {
      setError('Failed to send test webhook');
    } finally {
      setTestingId(null);
    }
  }

  async function fetchDeliveries(webhook: Webhook) {
    if (!cmsApiUrl) return;

    setSelectedWebhook(webhook);
    setLoadingDeliveries(true);
    try {
      const response = await fetch(`${cmsApiUrl}/admin/webhooks/${webhook.id}/deliveries`, {
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to fetch deliveries');
      }

      const data = await response.json();
      setDeliveries(data.data || []);
    } catch {
      setError('Failed to load delivery history');
    } finally {
      setLoadingDeliveries(false);
    }
  }

  function resetForm() {
    setNewName('');
    setNewUrl('');
    setNewSecret('');
    setNewEvents([]);
  }

  function toggleEvent(event: string) {
    setNewEvents((prev) =>
      prev.includes(event)
        ? prev.filter((e) => e !== event)
        : [...prev, event]
    );
  }

  if (loading) {
    return (
      <div className="container mx-auto py-8">
        <div className="text-muted-foreground">Loading webhooks...</div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Webhooks</h1>
          <p className="text-muted-foreground">
            Receive notifications when content changes
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Create Webhook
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

      {webhooks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="font-medium mb-2">No webhooks configured</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Create a webhook to receive notifications when content changes
            </p>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Create Webhook
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {webhooks.map((webhook) => (
            <Card key={webhook.id}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <div className="flex items-center gap-3">
                  <div>
                    <CardTitle className="text-base">{webhook.name}</CardTitle>
                    <CardDescription className="font-mono text-xs">
                      {webhook.url}
                    </CardDescription>
                  </div>
                  {webhook.is_active ? (
                    <Badge variant="default" className="gap-1">
                      <CheckCircle2 className="h-3 w-3" />
                      Active
                    </Badge>
                  ) : (
                    <Badge variant="secondary">Inactive</Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={webhook.is_active}
                    onCheckedChange={() => handleToggleActive(webhook)}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleTest(webhook)}
                    disabled={testingId === webhook.id}
                  >
                    {testingId === webhook.id ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fetchDeliveries(webhook)}
                  >
                    History
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteWebhook(webhook)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-1">
                  {webhook.events.map((event) => (
                    <Badge key={event} variant="outline" className="text-xs">
                      {event}
                    </Badge>
                  ))}
                </div>
                {webhook.last_delivery_at && (
                  <p className="text-xs text-muted-foreground mt-2">
                    Last delivery: {new Date(webhook.last_delivery_at).toLocaleString()}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Webhook</DialogTitle>
            <DialogDescription>
              Configure a webhook to receive notifications when content changes
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Production Cache Invalidation"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="url">Endpoint URL</Label>
              <Input
                id="url"
                type="url"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://example.com/webhooks/cms"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="secret">Secret (optional)</Label>
              <Input
                id="secret"
                type="password"
                value={newSecret}
                onChange={(e) => setNewSecret(e.target.value)}
                placeholder="Min 16 characters for signature verification"
              />
            </div>
            <div className="space-y-2">
              <Label>Events</Label>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto border rounded-md p-2">
                {WEBHOOK_EVENTS.map((event) => (
                  <label
                    key={event.value}
                    className="flex items-center gap-2 text-sm cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={newEvents.includes(event.value)}
                      onChange={() => toggleEvent(event.value)}
                      className="rounded"
                    />
                    {event.label}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={creating || !newName || !newUrl || newEvents.length === 0}
            >
              {creating ? 'Creating...' : 'Create Webhook'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delivery History Dialog */}
      <Dialog open={!!selectedWebhook} onOpenChange={() => setSelectedWebhook(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Delivery History</DialogTitle>
            <DialogDescription>
              Recent webhook deliveries for {selectedWebhook?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-96 overflow-y-auto">
            {loadingDeliveries ? (
              <div className="text-muted-foreground py-8 text-center">
                Loading...
              </div>
            ) : deliveries.length === 0 ? (
              <div className="text-muted-foreground py-8 text-center">
                No deliveries yet
              </div>
            ) : (
              <div className="space-y-2">
                {deliveries.map((delivery) => (
                  <div
                    key={delivery.id}
                    className="flex items-center justify-between p-3 border rounded-md"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        {delivery.status_code && delivery.status_code < 400 ? (
                          <CheckCircle2 className="h-4 w-4 text-green-500" />
                        ) : (
                          <XCircle className="h-4 w-4 text-red-500" />
                        )}
                        <Badge variant="outline">{delivery.event}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {new Date(delivery.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right">
                      {delivery.status_code ? (
                        <Badge
                          variant={delivery.status_code < 400 ? 'default' : 'destructive'}
                        >
                          {delivery.status_code}
                        </Badge>
                      ) : (
                        <Badge variant="secondary">Pending</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <DeleteConfirmDialog
        open={!!deleteWebhook}
        onOpenChange={() => setDeleteWebhook(null)}
        onConfirm={handleDelete}
        title="Delete Webhook"
        description={`Are you sure you want to delete the webhook "${deleteWebhook?.name}"? This action cannot be undone.`}
      />
    </div>
  );
}
