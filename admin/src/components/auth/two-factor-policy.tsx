'use client';

/** Spec 069, Settings → Team: whether this tenant requires two-factor sign-in of its members */
import { useEffect, useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

interface Policy {
  required: boolean;
  canEdit: boolean;
  members: { total: number; enrolled: number };
}

export function TwoFactorPolicy({ tenantId }: { tenantId: string }) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/tenants/${tenantId}/two-factor`, { credentials: 'include' })
      .then(async (res) => (res.ok ? ((await res.json()) as Policy) : null))
      .then((answer) => alive && setPolicy(answer))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tenantId]);

  // Members below Admin do not see the tenant's sign-in settings
  if (!policy) return null;
  const without = policy.members.total - policy.members.enrolled;

  const change = async (required: boolean) => {
    setBusy(true);
    const res = await fetch(`/api/tenants/${tenantId}/two-factor`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ required }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast.error('The setting could not be changed');
    setPolicy({ ...policy, required });
    toast.success(required ? 'Two-factor sign-in is now required' : 'Two-factor sign-in is no longer required', {
      ...(required && without > 0 && { description: `${without} ${without === 1 ? 'member is' : 'members are'} asked to set it up the next time they open this tenant.` }),
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Two-factor sign-in</CardTitle>
        <CardDescription>
          {policy.members.enrolled} of {policy.members.total} {policy.members.total === 1 ? 'member has' : 'members have'} two-factor sign-in on.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-start gap-3">
        <Switch id="require-two-factor" checked={policy.required} disabled={!policy.canEdit || busy} onCheckedChange={(on) => void change(on)} />
        <div className="space-y-1">
          <Label htmlFor="require-two-factor">Require two-factor sign-in for this tenant</Label>
          <p className="text-sm text-muted-foreground">
            A member without it is asked to set it up before they see anything here, however they signed in. {policy.canEdit ? '' : 'Only an owner can change this.'}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
