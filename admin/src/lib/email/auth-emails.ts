/**
 * BetterAuth's email callbacks (src/lib/auth.ts). Sending runs in the
 * background so the forgot-password answer takes the same time whether or
 * not the account exists, and a failed send never changes the answer.
 */
import { sendEmail, type EmailMessage } from './send';
import { magicLinkEmail, passwordResetEmail, verificationEmail } from './templates';

interface AuthUser {
  email: string;
  name?: string | null;
}

/** Start sending, don't wait; sendEmail never rejects, the catch is belt and braces. */
function sendInBackground(message: EmailMessage): void {
  void sendEmail(message).catch(() => {});
}

export const RESET_PASSWORD_EXPIRES_IN_SECONDS = 60 * 60;

export async function sendResetPasswordEmail({ user, url }: { user: AuthUser; url: string }): Promise<void> {
  sendInBackground({
    kind: 'password_reset',
    to: user.email,
    ...passwordResetEmail({ url, name: user.name, expiresInMinutes: RESET_PASSWORD_EXPIRES_IN_SECONDS / 60 }),
  });
}

export async function sendVerificationEmail({ user, url }: { user: AuthUser; url: string }, request?: Request): Promise<void> {
  // Accounts made on the server (bootstrap, showcase visitor, scripts) call the API without a
  // request; they are verified by those scripts, so they get no email.
  if (!request) return;
  sendInBackground({ kind: 'email_verification', to: user.email, ...verificationEmail({ url, name: user.name }) });
}

/**
 * Spec 069: a sign-in link. Called for every request, whether or not the address has an account: the lookup and
 * the email both run in the background, so the answer takes the same time either way, and nothing is sent to an
 * address that has no active account (a link never makes one) or to the shared demo visitor.
 */
export function sendMagicLinkEmail(
  input: { email: string; url: string },
  findUser: (email: string) => Promise<{ name: string | null; isActive: boolean; isDemoVisitor: boolean; emailVerified: boolean } | null>,
  expiresInMinutes: number
): void {
  void findUser(input.email.trim().toLowerCase())
    .then((user) => {
      if (!user || !user.isActive || user.isDemoVisitor) return;
      // Not to an account whose address was never confirmed: for one of those the library treats a link as the
      // proof of the address and removes the password (and any linked sign-in) that was set before it.
      if (!user.emailVerified) return;
      return sendEmail({ kind: 'magic_link', to: input.email, ...magicLinkEmail({ url: input.url, name: user.name, expiresInMinutes }) });
    })
    .catch(() => {});
}

/** Spread into betterAuth({ emailAndPassword, emailVerification }) */
export const authEmailOptions = {
  emailAndPassword: {
    resetPasswordTokenExpiresIn: RESET_PASSWORD_EXPIRES_IN_SECONDS,
    sendResetPassword: sendResetPasswordEmail,
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail,
  },
};
