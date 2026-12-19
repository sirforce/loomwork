/**
 * The Admin UI's one way to send email: password resets, email verification
 * and team invitations. Never throws. Never logs links, tokens, keys or the
 * message body in production; failures are logged (masked recipient) and
 * recorded in the audit log as `email.send_failed`.
 */
import type { AuditContext, AuditLogInput } from '@/lib/audit/audit-service';
import { emailConfig } from './config';
import { ResendError, sendWithResend } from './resend';

export type EmailKind = 'password_reset' | 'email_verification' | 'invitation' | 'magic_link' | 'two_factor_reset';

export interface EmailMessage {
  kind: EmailKind;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Tenant the email belongs to (invitations), for the audit log */
  tenantId?: string;
}

export type EmailResult =
  | { status: 'sent'; id?: string }
  | { status: 'logged' }
  | { status: 'not_configured' }
  | { status: 'failed' };

type Logger = Pick<Console, 'info' | 'warn' | 'error'>;
type AuditFn = (input: AuditLogInput, context: AuditContext) => void;

export interface SendEmailDeps {
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  logger?: Logger;
  audit?: AuditFn;
}

/** a**@example.com: enough to tell addresses apart in logs, not to read them */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const local = email.slice(0, at);
  return `${local[0]}${'*'.repeat(Math.min(Math.max(local.length - 1, 1), 8))}${email.slice(at)}`;
}

// The audit service imports the database client; load it only when needed
const defaultAudit: AuditFn = (input, context) => {
  import('@/lib/audit/audit-service')
    .then(({ audit }) => audit(input, context))
    .catch((error) => console.error('[email] could not record audit event', error instanceof Error ? error.message : error));
};

function recordFailure(audit: AuditFn, message: EmailMessage, metadata: Record<string, unknown>) {
  try {
    audit(
      {
        action: 'email.send_failed',
        category: 'SYSTEM',
        outcome: 'FAILURE',
        resourceType: 'email',
        resourceName: message.kind,
        metadata: { kind: message.kind, ...metadata },
      },
      { actorType: 'SYSTEM', ...(message.tenantId && { tenantId: message.tenantId }) }
    );
  } catch {
    // auditing never breaks sending
  }
}

export async function sendEmail(message: EmailMessage, deps: SendEmailDeps = {}): Promise<EmailResult> {
  const config = emailConfig(deps.env ?? process.env);
  const logger = deps.logger ?? console;
  const audit = deps.audit ?? defaultAudit;
  const who = maskEmail(message.to);

  try {
    if (config.provider === 'resend') {
      try {
        const { id } = await sendWithResend(
          { apiKey: config.apiKey!, apiUrl: config.apiUrl, from: config.from!, to: message.to, subject: message.subject, html: message.html, text: message.text },
          deps.fetch ?? fetch
        );
        return { status: 'sent', ...(id && { id }) };
      } catch (error) {
        const status = error instanceof ResendError ? error.status : undefined;
        const reason = error instanceof Error ? error.message : String(error);
        logger.error(`[email] ${message.kind} email to ${who} failed: ${reason}`);
        recordFailure(audit, message, { provider: 'resend', ...(status && { status }), reason: status ? 'provider_error' : 'network_error' });
        return { status: 'failed' };
      }
    }

    if (config.production) {
      // Never print links or tokens to production logs
      logger.warn(
        `[email] Email is not configured (${config.problem}): the ${message.kind} email to ${who} was not sent. ` +
          'Set RESEND_API_KEY and EMAIL_FROM on the Admin UI to send email.'
      );
      recordFailure(audit, message, { provider: 'console', reason: 'not_configured' });
      return { status: 'not_configured' };
    }

    logger.info(
      [`[email] (console, not sent: ${config.problem}) ${message.kind}`, `To: ${message.to}`, `Subject: ${message.subject}`, '', message.text].join('\n')
    );
    return { status: 'logged' };
  } catch (error) {
    logger.error(`[email] ${message.kind} email to ${who} failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    return { status: 'failed' };
  }
}
