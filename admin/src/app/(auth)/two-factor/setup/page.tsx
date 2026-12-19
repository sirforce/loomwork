import { TwoFactorSetup } from './setup';

export const dynamic = 'force-dynamic';

/** Spec 069: turning two-factor sign-in on (asked for, or required before entering a tenant) */
export default function TwoFactorSetupPage() {
  return <TwoFactorSetup />;
}
