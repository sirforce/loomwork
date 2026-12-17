'use client';

import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { exportContent, downloadPackage } from '@/lib/transfer-client';
import { canExportContent, useViewerAccess } from '@/lib/viewer-access';

/**
 * Downloads one item as a Loomwork package (with its page type or collection,
 * author, taxonomy and media), importable into any environment.
 * Selectors: page:<type>/<slug>, post:<slug>, collection_item:<key>/<id>.
 */
export function ExportItemButton({ selector, label = 'Export' }: { selector: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Hidden where the server would refuse it: the demo visitor and roles below Admin
  const allowed = canExportContent(useViewerAccess());

  async function handleExport() {
    setBusy(true);
    setError(null);
    try {
      downloadPackage(await exportContent({ items: [selector], includeMedia: 'inline' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) return null;

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="outline" onClick={handleExport} disabled={busy} title={error ?? 'Download this item as a Loomwork package'}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
        {label}
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </span>
  );
}
