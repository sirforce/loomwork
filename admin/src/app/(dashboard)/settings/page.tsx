import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/auth-server';
import { isDemoVisitor } from '@/lib/demo-visitor';

// The header's Settings link points here; there is no overview page, so
// open the first section of the sidebar's Settings group. The read-only demo
// visitor can't open environment settings (spec 058), so it gets the theme.
export default async function SettingsIndex() {
  const session = await getServerSession();
  redirect((await isDemoVisitor(session?.user?.id)) ? '/settings/theme' : '/settings/environments');
}
