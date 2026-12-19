import { LoginForm } from './login-form';

/** Notice when a read-only demo visitor is configured for this deployment. */
function demoVisitorNotice(): string | null {
  const email = process.env.SHOWCASE_VISITOR_EMAIL?.trim();
  if (!email) return null;
  const password = process.env.SHOWCASE_VISITOR_PASSWORD_DISPLAY?.trim();
  if (password) {
    return `This is a read-only demo. Sign in as ${email} with password ${password}. Changes are not saved.`;
  }
  return `This is a read-only demo. Sign in as ${email} (password is in the showcase setup for this deployment). Changes are not saved.`;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Spec 069: a sign-in link that has expired or was used comes back here with `link=invalid` (and the library's `error`)
  const params = await searchParams;
  return <LoginForm demoNotice={demoVisitorNotice()} linkInvalid={params.link === 'invalid' || params.error !== undefined} />;
}
