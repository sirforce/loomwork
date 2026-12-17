/** Minimal Resend client (REST, no SDK) for form notifications (spec 052). */
export interface EmailMessage {
  apiKey: string;
  from: string;
  /** One address, a comma-separated list, or a list. */
  to: string | string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
}

export async function sendEmail(m: EmailMessage, fetchImpl: typeof fetch = fetch): Promise<void> {
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${m.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: m.from,
      to: (Array.isArray(m.to) ? m.to : m.to.split(',')).map((t) => t.trim()).filter(Boolean),
      ...(m.cc?.length && { cc: m.cc }),
      ...(m.replyTo && { reply_to: m.replyTo }),
      subject: m.subject,
      text: m.text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`Resend returned ${res.status}: ${detail}`);
  }
}
