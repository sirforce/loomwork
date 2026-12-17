'use client';

/**
 * Settings → Commerce (spec 057): the test-only banner, the catalog install, and
 * one card per payment provider. Settings are per environment; credentials are
 * write-only and never reach the browser.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, FlaskConical, Loader2, PackagePlus, ShieldAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { commerceApi, CommerceApiError } from '@/lib/commerce/api';
import type { CommerceSettings as Settings, ProviderSettings } from '@/lib/commerce/types';
import { ProviderCard } from './provider-card';
import { useEnvironmentId } from './use-environment-id';


export function CommerceSettings() {
  const environmentId = useEnvironmentId();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [installing, setInstalling] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setSettings(await commerceApi.settings());
    } catch (e) {
      setError({ status: e instanceof CommerceApiError ? e.status : 0, message: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    setSettings(null);
    void load();
  }, [load, environmentId]);

  const updateProvider = (next: ProviderSettings) =>
    setSettings((s) => s && { ...s, providers: s.providers.map((p) => (p.provider === next.provider ? { ...p, ...next, webhookUrl: next.webhookUrl ?? p.webhookUrl } : p)) });

  async function installCatalog() {
    setInstalling(true);
    try {
      await commerceApi.installCatalog();
      toast.success('Commerce catalog installed', { description: 'Products and product categories are ready under Collections.' });
      await load();
    } catch (e) {
      toast.error('Could not install the catalog', { description: (e as Error).message });
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Commerce</h1>
        <p className="text-muted-foreground">
          Payment providers for this environment. Checkout happens on the provider’s hosted page; card data never touches Loomwork.
        </p>
      </div>

      {error ? (
        error.status === 403 ? (
          <Alert>
            <ShieldAlert className="h-4 w-4" />
            <AlertTitle>Admin role needed</AlertTitle>
            <AlertDescription>Commerce settings and provider credentials are managed by environment admins and owners. You can still work orders under Commerce → Orders.</AlertDescription>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Could not load commerce settings</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{error.message}</p>
              <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => void load()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )
      ) : !settings ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading commerce settings">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-64 w-full" />
          ))}
        </div>
      ) : (
        <>
          {settings.testOnly && (
            <Alert variant="warning">
              <FlaskConical className="h-4 w-4" />
              <AlertTitle>Test-only environment</AlertTitle>
              <AlertDescription>
                This server runs commerce in test-only mode: it refuses live credentials, so checkout uses provider sandboxes and no real payment is possible.
              </AlertDescription>
            </Alert>
          )}

          {!settings.catalogInstalled && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <PackagePlus className="h-5 w-5" aria-hidden /> Commerce catalog
                </CardTitle>
                <CardDescription>
                  Products and variants are managed as content. Install the catalog template to add the
                  {settings.catalogMissing.length ? ` ${settings.catalogMissing.join(' and ')} ` : ' products and product categories '}
                  collections to this environment.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button type="button" className="min-h-[44px]" onClick={() => void installCatalog()} disabled={installing}>
                  {installing && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  Install commerce catalog
                </Button>
              </CardContent>
            </Card>
          )}

          {settings.catalogInstalled && (
            <p className="text-sm text-muted-foreground">
              The catalog is installed. Edit products under{' '}
              <Link href="/content/collections/products" className="text-primary hover:underline">
                Collections → Products
              </Link>
              .
            </p>
          )}

          <div className="space-y-6">
            {settings.providers.map((p) => (
              <ProviderCard key={p.provider} settings={p} testOnly={settings.testOnly} onChange={updateProvider} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
