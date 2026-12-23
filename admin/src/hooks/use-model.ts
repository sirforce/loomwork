'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from '@/lib/auth-client';
import { loadModel, type Model } from '@/lib/content-model/client';
import { useTenant } from '@/lib/tenant-context';

/** The content model of the environment that is shown, and whether this person may change it (Admins and Owners). */
export function useModel() {
  const { currentEnvironment } = useTenant();
  const { data: session } = useSession();
  const [role, setRole] = useState<string | null | undefined>(undefined);
  const [model, setModel] = useState<Model | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** Counts up with every load, so that an editor starts over with what is saved */
  const [loads, setLoads] = useState(0);
  const environmentId = currentEnvironment?.id;

  const reload = useCallback(() => loadModel().then((loaded) => {
    setModel(loaded);
    setLoads((n) => n + 1);
    setError(null);
  }, setError), []);
  // Only once the environment is known: a load before that is made again when it arrives, and the editor would start
  // over under the hands of whoever had begun to type
  useEffect(() => { if (environmentId) void reload(); }, [reload, environmentId]);
  /**
   * Components made since the model was loaded (in another tab, on the way to a field that needs one), without
   * starting the editor over. What is here already stays as it was loaded: its version is what a save is checked by.
   */
  const refreshLibrary = useCallback(() => loadModel().then((loaded) => {
    setModel((had) => {
      if (!had) return had;
      const fresh = loaded.components.filter((c) => !had.components.some((x) => x.key === c.key));
      return fresh.length ? { ...had, components: [...had.components, ...fresh] } : had;
    });
  }, () => undefined), []);
  useEffect(() => {
    const onFocus = () => void refreshLibrary();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshLibrary]);
  useEffect(() => {
    let alive = true;
    fetch('/api/session/context').then((r) => (r.ok ? (r.json() as Promise<{ role?: string }>) : null)).then((d) => alive && setRole(d?.role ?? null), () => alive && setRole(null));
    return () => { alive = false; };
  }, [environmentId]);

  const user = session?.user as { isSuperAdmin?: boolean; isDemoVisitor?: boolean } | undefined;
  const canEdit = user?.isDemoVisitor !== true && (user?.isSuperAdmin === true || role === 'ADMIN' || role === 'OWNER');
  return { model, error, loads, reload, canEdit, visitor: user?.isDemoVisitor === true, known: role !== undefined && !!session, environment: currentEnvironment ? { name: currentEnvironment.name, type: currentEnvironment.type } : null };
}
