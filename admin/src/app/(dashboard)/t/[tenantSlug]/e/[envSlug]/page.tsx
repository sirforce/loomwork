import { redirect } from 'next/navigation';

interface DeepLinkIndexProps {
  params: Promise<{
    tenantSlug: string;
    envSlug: string;
  }>;
}

export default async function DeepLinkIndex({ params }: DeepLinkIndexProps) {
  const { tenantSlug, envSlug } = await params;

  // Redirect to content pages by default
  redirect(`/t/${tenantSlug}/e/${envSlug}/content/pages`);
}
