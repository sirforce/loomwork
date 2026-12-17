import crypto from 'crypto';

/**
 * Generate HMAC-SHA256 signature for webhook payload
 */
export function generateSignature(
  payload: string,
  timestamp: number,
  secret: string
): string {
  const signedPayload = `${timestamp}.${payload}`;
  return crypto
    .createHmac('sha256', secret)
    .update(signedPayload)
    .digest('hex');
}

/**
 * Verify webhook signature
 */
export function verifySignature(
  payload: string,
  timestamp: number,
  signature: string,
  secret: string
): boolean {
  const expectedSignature = generateSignature(payload, timestamp, secret);
  const expected = `sha256=${expectedSignature}`;

  // Use timing-safe comparison to prevent timing attacks
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected),
      Buffer.from(signature)
    );
  } catch {
    return false;
  }
}

/**
 * Check if timestamp is within acceptable window (5 minutes)
 */
export function isTimestampValid(timestamp: number, windowSeconds: number = 300): boolean {
  const now = Math.floor(Date.now() / 1000);
  const diff = Math.abs(now - timestamp);
  return diff <= windowSeconds;
}

/**
 * Generate webhook headers for delivery
 */
export function generateWebhookHeaders(
  payload: string,
  event: string,
  secret: string | null,
  deliveryId?: string
): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-CMS-Event': event,
    'X-CMS-Timestamp': timestamp.toString(),
    'X-Loomwork-Event': event,
    'X-Loomwork-Timestamp': timestamp.toString(),
    'User-Agent': 'CMS-Webhook/1.0',
  };
  if (deliveryId) headers['X-Loomwork-Delivery'] = deliveryId;

  if (secret) {
    const signature = generateSignature(payload, timestamp, secret);
    headers['X-CMS-Signature'] = `sha256=${signature}`;
    headers['X-Loomwork-Signature'] = `sha256=${signature}`;
  }

  return headers;
}
