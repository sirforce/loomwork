'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface InviteInfo {
  email: string;
  role: string;
  tenant: {
    name: string;
    slug: string;
  };
  sender: {
    name: string | null;
    email: string;
  };
  expiresAt: string;
}

export default function AcceptInvitePage() {
  const params = useParams();
  const router = useRouter();
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchInvite() {
      try {
        const response = await fetch(`/api/invites/${params.token}/accept`);
        if (!response.ok) {
          const data = await response.json();
          setError(data.error || 'Invalid invite');
          return;
        }
        const data = await response.json();
        setInvite(data.invite);
      } catch {
        setError('Failed to load invite');
      } finally {
        setLoading(false);
      }
    }

    fetchInvite();
  }, [params.token]);

  async function handleAccept() {
    setAccepting(true);
    try {
      const response = await fetch(`/api/invites/${params.token}/accept`, {
        method: 'POST',
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to accept invite');
        return;
      }

      // Redirect to dashboard
      router.push('/dashboard');
    } catch {
      setError('Failed to accept invite');
    } finally {
      setAccepting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Invalid Invite</CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button onClick={() => router.push('/login')} className="w-full">
              Go to Login
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  if (!invite) {
    return null;
  }

  const senderName = invite.sender.name || invite.sender.email;
  const expiresAt = new Date(invite.expiresAt).toLocaleDateString();

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>You&apos;re Invited!</CardTitle>
          <CardDescription>
            {senderName} has invited you to join{' '}
            <strong>{invite.tenant.name}</strong>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <div className="text-sm text-muted-foreground">Invited as</div>
            <div className="font-medium capitalize">
              {invite.role.toLowerCase()}
            </div>
          </div>
          <div>
            <div className="text-sm text-muted-foreground">Email</div>
            <div className="font-medium">{invite.email}</div>
          </div>
          <div className="text-sm text-muted-foreground">
            This invite expires on {expiresAt}
          </div>
        </CardContent>
        <CardFooter className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => router.push('/login')}
            className="flex-1"
          >
            Decline
          </Button>
          <Button
            onClick={handleAccept}
            disabled={accepting}
            className="flex-1"
          >
            {accepting ? 'Accepting...' : 'Accept Invite'}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
