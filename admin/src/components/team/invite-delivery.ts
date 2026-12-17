/**
 * Tell the inviter what happened to the invitation email. When it wasn't sent
 * (email not configured, or the provider failed), offer the accept link to
 * share another way; the inviter is allowed to see it.
 */
import { toast } from '@/components/ui/toaster';

export interface InviteDeliveryInfo {
  email: string;
  token: string;
  emailDelivery?: 'sent' | 'logged' | 'not_configured' | 'failed';
}

export function announceInviteDelivery(invite: InviteDeliveryInfo, origin: string = window.location.origin): void {
  const link = `${origin}/invite/${encodeURIComponent(invite.token)}`;
  if (invite.emailDelivery === 'sent' || invite.emailDelivery === undefined) {
    toast.success(`Invitation sent to ${invite.email}`);
    return;
  }
  const why =
    invite.emailDelivery === 'logged'
      ? 'Email is in console mode (development): the message is in the server log.'
      : invite.emailDelivery === 'not_configured'
        ? "Email isn't configured on this server."
        : 'The email provider refused or failed.';
  toast.error(`Invitation created, but the email wasn't sent`, {
    description: `${why} Share the invite link with ${invite.email} yourself.`,
    action: { label: 'Copy invite link', onClick: () => void navigator.clipboard?.writeText(link) },
    duration: 15000,
  });
}
