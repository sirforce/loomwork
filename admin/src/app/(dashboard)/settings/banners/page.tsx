'use client';

import { useEffect, useState } from 'react';
import { useSession } from '@/lib/auth-client';
import { bannerAccess } from '@/lib/banners/access';
import { BannerSettings } from '@/components/banners/banner-settings';

/** Settings → Banners (spec 061): notification banners, saved to `settings.site.banners`. */
export default function BannerSettingsPage() {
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
  const access = bannerAccess({ role, isSuperAdmin: user.isSuperAdmin === true, isDemoVisitor: user.isDemoVisitor === true });
  return <BannerSettings canEdit={access.canEdit} readOnlyReason={access.reason} />;
}
