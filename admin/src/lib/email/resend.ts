/**
 * Minimal Resend client (REST, no SDK), like the API's form notifications
 * (api/src/modules/forms/resend.ts), with an HTML part.
 */
export interface ResendMessage {
  apiKey: string;
  apiUrl: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

export class ResendError extends Error {
  constructor(readonly status: number, detail: string) {
    super(`Resend returned ${status}${detail ? `: ${detail}` : ''}`);
    this.name = 'ResendError';
  }
}

export async function sendWithResend(m: ResendMessage, fetchImpl: typeof fetch = fetch): Promise<{ id?: string }> {
  const res = await fetchImpl(`${m.apiUrl}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${m.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // Resend's error body is a short JSON message; keep it short and on one line
    const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    throw new ResendError(res.status, detail);
  }
  const body = (await res.json().catch(() => ({}))) as { id?: unknown };
  return typeof body.id === 'string' ? { id: body.id } : {};
}
