'use client';

/**
 * Tells the person when another tab switched the session to a different tenant or environment than this tab shows:
 * after a proxy refused a request (409 ENVIRONMENT_CHANGED, see lib/proxy-fetch), and when the tab gets focus or
 * becomes visible and the session's environment is no longer the one on screen. It never reloads by itself, so
 * unsaved input isn't lost; "Not now" closes it to copy that input first.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ENVIRONMENT_CHANGED_EVENT, type EnvironmentChangedDetail } from '@/lib/proxy-fetch';

export interface DisplayedEnvironment {
  environmentId: string;
  /** "Tenant / Environment", as the header shows it */
  label: string;
}

interface SessionContextBody {
  tenant?: { name?: string } | null;
  environment?: { id?: string; name?: string } | null;
}

const switchedMessage = (label: string) => `You switched to ${label} in another tab. Reload to continue.`;

export function EnvironmentChangedNotice({
  displayed,
  onReload = () => window.location.reload(),
}: {
  displayed: DisplayedEnvironment | null;
  onReload?: () => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const displayedRef = useRef(displayed);
  displayedRef.current = displayed;

  // A proxy refused a request
  useEffect(() => {
    const onRefused = (event: Event) => {
      const detail = (event as CustomEvent<EnvironmentChangedDetail>).detail;
      setMessage(detail?.message || 'The environment changed in another tab. Reload to continue.');
    };
    window.addEventListener(ENVIRONMENT_CHANGED_EVENT, onRefused);
    return () => window.removeEventListener(ENVIRONMENT_CHANGED_EVENT, onRefused);
  }, []);

  // Back in this tab: has the session moved on?
  const check = useCallback(async () => {
    const shown = displayedRef.current;
    if (!shown) return;
    try {
      const res = await fetch('/api/session/context', { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as SessionContextBody;
      const now = body.environment;
      if (!now?.id || now.id === displayedRef.current?.environmentId) return;
      const label = [body.tenant?.name, now.name].filter(Boolean).join(' / ') || 'another environment';
      setMessage(switchedMessage(label));
    } catch {
      // Offline or signed out: the next request says so
    }
  }, []);

  useEffect(() => {
    const onFocus = () => void check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [check]);

  return (
    <AlertDialog open={message !== null} onOpenChange={(open) => !open && setMessage(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>The environment changed in another tab</AlertDialogTitle>
          <AlertDialogDescription>{message}</AlertDialogDescription>
        </AlertDialogHeader>
        {displayed && (
          <p className="text-sm text-muted-foreground">
            This tab still shows <span className="font-medium text-foreground">{displayed.label}</span>, and changes made here
            are refused until you reload. Copy anything you haven&apos;t saved first.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-[44px]">Not now</AlertDialogCancel>
          <AlertDialogAction className="min-h-[44px]" onClick={onReload}>
            Reload
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
