import { TwoFactorChallenge } from './challenge';

export const dynamic = 'force-dynamic';

/** Spec 069: the second factor, after a password, a Google sign-in or a sign-in link */
export default function TwoFactorPage() {
  return <TwoFactorChallenge />;
}
