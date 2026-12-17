'use client';

import { useEffect, useState } from 'react';
import { useSession } from '@/lib/auth-client';
import { themeAccess } from '@/lib/theme/access';
import { ThemeSettings } from '@/components/theme/theme-settings';

/** Settings → Theme (spec 060): the site's look and feel, saved to `settings.site.theme`. */
export default function ThemeSettingsPage() {
  const { data: session } = useSession();
  const [role, setRole] = useState<string | null | undefined>(undefined);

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

  if (role === undefined || !session) return <p className="text-muted-foreground">Loading…</p>;

  const user = session.user as { isSuperAdmin?: boolean; isDemoVisitor?: boolean };
  const access = themeAccess({ role, isSuperAdmin: user.isSuperAdmin === true, isDemoVisitor: user.isDemoVisitor === true });
  return <ThemeSettings canEdit={access.canEdit} readOnlyReason={access.reason} />;
}
