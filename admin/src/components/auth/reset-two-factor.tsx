'use client';

/** Spec 069, for super admins: turn off someone's two-factor sign-in when they have lost their phone and codes */
import { useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { Button } from '@/components/ui/button';

export function ResetTwoFactor({ userId, email, onDone }: { userId: string; email: string; onDone?: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = async () => {
    setBusy(true);
    const res = await fetch(`/api/admin/users/${userId}/two-factor/reset`, { method: 'POST', credentials: 'include' }).catch(() => null);
    setBusy(false);
    setConfirming(false);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      return toast.error('Two-factor sign-in was not reset', { description: body?.error });
    }
    toast.success('Two-factor sign-in was reset', { description: `${email} was signed out everywhere and emailed.` });
    onDone?.();
  };

  if (!confirming) {
    return (
      <Button variant="outline" onClick={() => setConfirming(true)}>
        Reset two-factor sign-in
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm the reset">
      <span className="text-sm">Turn off two-factor sign-in for {email} and sign them out everywhere?</span>
      <Button variant="destructive" disabled={busy} onClick={() => void reset()}>
        {busy ? 'Resetting...' : 'Yes, reset it'}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </div>
  );
}
