/**
 * Spec 068, the two things a review needs from outside the pipeline:
 *  - sending a response back to its respondent (a resume link that reopens the form with their answers);
 *  - asking the Admin UI which reviewers can decide in an environment (only it knows who is a member).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cleanText } from '@loomwork-cms/forms';
import { prisma } from '../../shared/database/client.js';
import { outboundRequest } from '../../shared/net/index.js';
import { assertAutoreplyRecipient } from './autoreply-limit.js';
import { sendEmail } from './resend.js';
import { hashResumeToken, newResumeToken } from './tokens.js';
import { changesUnavailable } from './review.service.js';
import { runnerIo } from './runner.js';
import type { FormsEnv } from './forms.service.js';

type Sub = { id: string; email: string | null; pageUrl: string | null; answers: unknown; hidden: unknown };

/**
 * Email the respondent the reviewer's comment and a link that reopens the form with their answers. The link is
 * a save-and-continue draft that belongs to the response; sending the form again with it replaces the answers
 * of that response (public.service.ts).
 */
export async function sendBackToRespondent(
  organizationId: string,
  form: { id: string; name: string },
  submission: Sub,
  input: { step: string; comment: string; by: string; days: number },
  env: FormsEnv = runnerIo.env()
): Promise<{ sent: true } | { sent: false; reason: string }> {
  const unavailable = await changesUnavailable(organizationId, submission);
  if (unavailable) return { sent: false, reason: unavailable };
  if (!env.resendApiKey || !env.from) return { sent: false, reason: 'email is not configured on this server (RESEND_API_KEY and FORMS_FROM)' };
  try {
    assertAutoreplyRecipient(submission.email!);
  } catch {
    return { sent: false, reason: 'too many emails were sent to this address recently' };
  }
  const token = newResumeToken();
  const expiresAt = new Date(Date.now() + input.days * 86_400_000);
  // One live link per response: an older one stops working
  await prisma.formDraft.deleteMany({ where: { submissionId: submission.id } });
  const draft = await prisma.formDraft.create({
    data: { formId: form.id, tokenHash: hashResumeToken(token), answers: submission.answers ?? {}, hidden: submission.hidden ?? {}, submissionId: submission.id, expiresAt },
  });
  const url = new URL(submission.pageUrl!);
  url.searchParams.set('resume', token);
  try {
    await sendEmail(
      {
        apiKey: env.resendApiKey,
        from: env.from,
        to: submission.email!,
        subject: `Changes needed: your ${cleanText(form.name, true).slice(0, 100)} response`,
        text: [
          'Thank you for your response. Before it can go further, something needs to change:',
          '',
          cleanText(input.comment),
          '',
          `Open your response, change it and send it again (the link works until ${expiresAt.toISOString().slice(0, 10)}):`,
          url.toString(),
        ].join('\n'),
      },
      runnerIo.fetch
    );
  } catch (error) {
    await prisma.formDraft.deleteMany({ where: { id: draft.id } });
    return { sent: false, reason: `the email could not be sent (${(error instanceof Error ? error.message : 'error').slice(0, 120)})` };
  }
  return { sent: true };
}

/** `t=<seconds>,v1=<HMAC-SHA256 of "reviewers:<t>:<environment id>:<body>">` with the provisioning secret */
export function signReviewersQuestion(environmentId: string, body: string, secret: string, now = Date.now()): string {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`reviewers:${t}:${environmentId}:${body}`).digest('hex')}`;
}

/** Whether an answer is the Admin UI's answer to this question: `v1=<HMAC of "reviewers-answer:<question signature>:<body>">` */
export function verifyReviewersAnswer(header: string | undefined, questionSignature: string, answer: string, secret: string): boolean {
  const match = /^v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!match) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`reviewers-answer:${questionSignature}:${answer}`).digest('hex'));
  const given = Buffer.from(match[1]!);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Ask the Admin UI which of these addresses belong to members who can decide in an environment (Editor or
 * above), and who its Admins are. Null when it cannot be asked (no address for the Admin UI, no shared secret,
 * no answer): the review then goes ahead unchecked, as it did before this spec.
 */
export async function askAdminAboutReviewers(environmentId: string, emails: string[], env: Record<string, string | undefined> = process.env): Promise<{ can: string[]; admins: string[] } | null> {
  const base = (env.ADMIN_INTERNAL_URL || env.ADMIN_PUBLIC_URL || env.ADMIN_URL || '').replace(/\/+$/, '');
  const secret = env.PROVISIONING_SECRET;
  if (!base || !secret || emails.length === 0) return null;
  const body = JSON.stringify({ environment_id: environmentId, emails: emails.slice(0, 50) });
  const signature = signReviewersQuestion(environmentId, body, secret);
  try {
    const res = await outboundRequest(`${base}/api/internal/reviewers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Loomwork-Signature': signature },
      body,
      timeoutMs: 5000,
      maxResponseBytes: 64 * 1024,
      maxRedirects: 0,
      // The Admin UI is this installation's own service, usually on a private address
      policy: { enforce: false, hosts: [], suffixes: [], cidrs: [] },
      fetch: runnerIo.fetch,
    });
    if (res.status !== 200) return null;
    // Whoever answers on that address is believed only with the Admin UI's signature over this very question
    const text = res.body.toString('utf8');
    if (!verifyReviewersAnswer(res.headers['x-loomwork-signature'], signature, text, secret)) return null;
    const answer = JSON.parse(text) as { can?: unknown; admins?: unknown };
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 320).slice(0, 100) : []);
    return { can: list(answer.can), admins: list(answer.admins) };
  } catch {
    return null;
  }
}
