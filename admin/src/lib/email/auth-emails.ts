/**
 * BetterAuth's email callbacks (src/lib/auth.ts). Sending runs in the
 * background so the forgot-password answer takes the same time whether or
 * not the account exists, and a failed send never changes the answer.
 */
import { sendEmail, type EmailMessage } from './send';
import { passwordResetEmail, verificationEmail } from './templates';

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
