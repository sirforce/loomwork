'use client';

import { useEffect, useState } from 'react';
import { useSession } from '@/lib/auth-client';
import { socialAccess } from '@/lib/social/access';
import { SocialSettings } from '@/components/social/social-settings';

/** Settings → Social (spec 062): social profiles and share buttons, saved to `settings.site.social` and `.sharing`. */
export default function SocialSettingsPage() {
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
  const access = socialAccess({ role, isSuperAdmin: user.isSuperAdmin === true, isDemoVisitor: user.isDemoVisitor === true });
  return <SocialSettings canEdit={access.canEdit} readOnlyReason={access.reason} />;
}
