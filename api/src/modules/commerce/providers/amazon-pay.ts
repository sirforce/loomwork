/**
 * Amazon Pay Checkout v2 (spec 057).
 *
 * - The site renders the Amazon Pay button with a payload and signature from the API (`signButtonPayload`).
 *   The payload asks for checkoutMode ProcessOrder, so the shopper pays on Amazon and returns to Loomwork's
 *   return endpoint with `amazonCheckoutSessionId`.
 * - The API then completes the checkout session (POST /checkoutSessions/{id}/complete), a signed request.
 * - IPNs (Amazon SNS messages) report charge and refund state changes; each is verified with the SNS signing
 *   certificate before the API reads the object's state with a signed GET.
 *
 * Signing is Amazon Pay's documented scheme "AMZN-PAY-RSASSA-PSS-V2": an RSA (SHA-256, PSS, salt length 32)
 * signature over "AMZN-PAY-RSASSA-PSS-V2\n" + hex(SHA-256(canonical request)), with the environment's private key.
 */
import { constants, createHash, createSign, createVerify, randomUUID, sign as cryptoSign, X509Certificate } from 'node:crypto';
import { call, describe, ProviderError, type CheckoutInput, type FetchFn, type Mode } from './http.js';
import { toDecimalString } from '../money.js';

export const AMAZON_ALGORITHM = 'AMZN-PAY-RSASSA-PSS-V2';
export const AMAZON_HOSTS = { na: 'pay-api.amazon.com', eu: 'pay-api.amazon.eu', jp: 'pay-api.amazon.jp' } as const;
export type AmazonRegion = keyof typeof AMAZON_HOSTS;

export interface AmazonPayCredentials {
  merchant_id: string;
  public_key_id: string;
  private_key: string;
  store_id: string;
  region?: string | undefined;
}

type Opts = { fetch?: FetchFn | undefined; now?: Date | undefined };

export const amazonRegion = (r: string | undefined): AmazonRegion => (r === 'eu' || r === 'jp' ? r : 'na');

/** Keys whose id starts with SANDBOX- or LIVE- carry their environment, and their URLs have no environment segment. */
export function amazonBaseUrl(creds: Pick<AmazonPayCredentials, 'public_key_id' | 'region'>, mode: Mode): string {
  const host = AMAZON_HOSTS[amazonRegion(creds.region)];
  const env = /^(SANDBOX|LIVE)-/i.test(creds.public_key_id) ? '' : `/${mode === 'test' ? 'sandbox' : 'live'}`;
  return `https://${host}${env}/v2`;
}

export function amazonKeyMode(publicKeyId: string): Mode | null {
  if (/^SANDBOX-/i.test(publicKeyId)) return 'test';
  if (/^LIVE-/i.test(publicKeyId)) return 'live';
  return null;
}

const sha256hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

function pssSign(data: string, privateKey: string): string {
  return cryptoSign('sha256', Buffer.from(data, 'utf8'), { key: privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }).toString('base64');
}

/** The string Amazon Pay signs for a payload (button) or canonical request. */
export const stringToSign = (canonical: string) => `${AMAZON_ALGORITHM}\n${sha256hex(canonical)}`;

/** Sign the button payload (the exact JSON string the button is given). */
export function signButtonPayload(payload: string, privateKey: string): string {
  return pssSign(stringToSign(payload), privateKey);
}

/** x-amz-pay-date format: 20261217T101500Z */
export const amzDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export interface SignedRequest {
  url: string;
  headers: Record<string, string>;
  canonicalRequest: string;
}

/** Build the canonical request and signed headers for an Amazon Pay API call. */
export function signAmazonRequest(
  creds: AmazonPayCredentials,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  body: string,
  opts: { now?: Date | undefined; idempotencyKey?: string | undefined } = {}
): SignedRequest {
  const u = new URL(url);
  const headers: Record<string, string> = {
    accept: 'application/json',
    'content-type': 'application/json',
    'x-amz-pay-date': amzDate(opts.now ?? new Date()),
    'x-amz-pay-host': u.host,
    'x-amz-pay-region': amazonRegion(creds.region),
    ...(opts.idempotencyKey && { 'x-amz-pay-idempotency-key': opts.idempotencyKey }),
  };
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]!.trim()}\n`).join('');
  const signedHeaders = names.join(';');
  const query = [...u.searchParams.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const canonicalRequest = [method, u.pathname, query, canonicalHeaders, signedHeaders, sha256hex(method === 'GET' ? '' : body)].join('\n');
  const signature = pssSign(stringToSign(canonicalRequest), creds.private_key);
  return {
    url,
    canonicalRequest,
    headers: { ...headers, authorization: `${AMAZON_ALGORITHM} PublicKeyId=${creds.public_key_id}, SignedHeaders=${signedHeaders}, Signature=${signature}` },
  };
}

const amazonError = (b: Record<string, unknown>) => b.reasonCode ?? b.message;

async function amazonCall<T>(creds: AmazonPayCredentials, mode: Mode, method: 'GET' | 'POST', path: string, body: unknown, opts: Opts & { idempotencyKey?: string }) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const signed = signAmazonRequest(creds, method, `${amazonBaseUrl(creds, mode)}${path}`, raw, { now: opts.now, idempotencyKey: opts.idempotencyKey });
  return call<T>('amazon_pay', signed.url, { method, headers: signed.headers, ...(method !== 'GET' && { body: raw }) }, opts);
}

/** The button payload for a one-time payment that Amazon processes before returning the shopper. */
export function amazonButtonPayload(creds: AmazonPayCredentials, input: CheckoutInput, returnUrl: string): string {
  const amount = { amount: toDecimalString(input.subtotal, input.currency), currencyCode: input.currency };
  return JSON.stringify({
    webCheckoutDetails: { checkoutResultReturnUrl: returnUrl, checkoutCancelUrl: input.cancelUrl, checkoutMode: 'ProcessOrder' },
    storeId: creds.store_id,
    chargePermissionType: 'OneTime',
    merchantMetadata: { merchantReferenceId: input.orderId, ...(input.storeName && { merchantStoreName: input.storeName.slice(0, 50) }), noteToBuyer: '' },
    paymentDetails: { paymentIntent: 'AuthorizeWithCapture', canHandlePendingAuthorization: false, chargeAmount: amount, presentmentCurrency: input.currency },
  });
}

export interface AmazonCompletion {
  state: string; // Completed, Canceled, Open
  chargeId: string | null;
  chargePermissionId: string | null;
  email: string | null;
  name: string | null;
  address: unknown;
}

/** Complete a checkout session after the shopper returns (ProcessOrder). */
export async function completeAmazonCheckout(
  creds: AmazonPayCredentials,
  mode: Mode,
  checkoutSessionId: string,
  amountMinor: number,
  currency: string,
  opts: Opts = {}
): Promise<AmazonCompletion> {
  if (!/^[A-Za-z0-9-]{1,100}$/.test(checkoutSessionId)) throw new ProviderError('amazon_pay', 'bad checkout session id');
  const r = await amazonCall<Record<string, unknown>>(creds, mode, 'POST', `/checkoutSessions/${checkoutSessionId}/complete`, {
    chargeAmount: { amount: toDecimalString(amountMinor, currency), currencyCode: currency },
  }, { ...opts, idempotencyKey: randomUUID().replace(/-/g, '') });
  if (!r.ok) throw new ProviderError('amazon_pay', describe(r, amazonError), r.status);
  const b = r.body ?? {};
  const buyer = (b.buyer ?? {}) as { email?: string; name?: string };
  return {
    state: String((b.statusDetails as { state?: string } | undefined)?.state ?? ''),
    chargeId: typeof b.chargeId === 'string' ? b.chargeId : null,
    chargePermissionId: typeof b.chargePermissionId === 'string' ? b.chargePermissionId : null,
    email: buyer.email ?? null,
    name: buyer.name ?? null,
    address: b.shippingAddress ?? null,
  };
}

/** Read a charge or refund's state (after an IPN). */
export async function getAmazonObject(creds: AmazonPayCredentials, mode: Mode, kind: 'charges' | 'refunds', id: string, opts: Opts = {}): Promise<Record<string, unknown>> {
  if (!/^[A-Za-z0-9-]{1,100}$/.test(id)) throw new ProviderError('amazon_pay', 'bad object id');
  const r = await amazonCall<Record<string, unknown>>(creds, mode, 'GET', `/${kind}/${id}`, undefined, opts);
  if (!r.ok) throw new ProviderError('amazon_pay', describe(r, amazonError), r.status);
  return r.body ?? {};
}

/** A harmless authenticated call: read a checkout session that can't exist. 404 means the signature was accepted. */
export async function testAmazonPay(creds: AmazonPayCredentials, mode: Mode, opts: Opts = {}): Promise<string> {
  const r = await amazonCall<Record<string, unknown>>(creds, mode, 'GET', '/checkoutSessions/loomwork-connection-test', undefined, opts);
  if (r.status === 404 || r.ok) return `Connected to Amazon Pay (${mode === 'test' ? 'sandbox' : 'live'}).`;
  throw new ProviderError('amazon_pay', describe(r, amazonError), r.status);
}

// --- IPN (Amazon SNS) ---------------------------------------------------------------------------

const SNS_CERT_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/;

export function snsCertUrlAllowed(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && SNS_CERT_HOST.test(u.hostname) && u.pathname.endsWith('.pem');
  } catch {
    return false;
  }
}

/** The string SNS signs for Notification and SubscriptionConfirmation messages. */
export function snsStringToSign(m: Record<string, unknown>): string | null {
  const keys = m.Type === 'Notification'
    ? ['Message', 'MessageId', ...(m.Subject !== undefined && m.Subject !== null ? ['Subject'] : []), 'Timestamp', 'TopicArn', 'Type']
    : m.Type === 'SubscriptionConfirmation' || m.Type === 'UnsubscribeConfirmation'
      ? ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type']
      : null;
  if (!keys) return null;
  let out = '';
  for (const k of keys) {
    if (typeof m[k] !== 'string') return null;
    out += `${k}\n${m[k]}\n`;
  }
  return out;
}

const certCache = new Map<string, string>();

/** Verify an SNS message's signature with its signing certificate (fetched from an allowed amazonaws.com URL). */
export async function verifySnsMessage(
  message: Record<string, unknown>,
  opts: { fetchCert?: ((url: string) => Promise<string>) | undefined; fetch?: FetchFn | undefined } = {}
): Promise<boolean> {
  const toSign = snsStringToSign(message);
  if (!toSign || typeof message.Signature !== 'string' || !snsCertUrlAllowed(message.SigningCertURL)) return false;
  const algorithm = message.SignatureVersion === '2' ? 'RSA-SHA256' : message.SignatureVersion === '1' ? 'RSA-SHA1' : null;
  if (!algorithm) return false;
  const certUrl = message.SigningCertURL as string;
  let pem = certCache.get(certUrl);
  if (!pem) {
    const fetchCert = opts.fetchCert ?? (async (url: string) => {
      const r = await call('amazon_pay', url, { method: 'GET' }, { fetch: opts.fetch });
      if (!r.ok) throw new ProviderError('amazon_pay', `certificate ${r.status}`);
      return r.text;
    });
    try {
      pem = await fetchCert(certUrl);
    } catch {
      return false;
    }
    if (!pem.includes('BEGIN')) return false;
    try {
      if (pem.includes('BEGIN CERTIFICATE')) new X509Certificate(pem);
    } catch {
      return false;
    }
    certCache.set(certUrl, pem);
  }
  try {
    return createVerify(algorithm).update(toSign, 'utf8').verify(pem, message.Signature, 'base64');
  } catch {
    return false;
  }
}

/** For tests: sign an SNS message with a private key. */
export function signSnsMessage(message: Record<string, unknown>, privateKey: string): string {
  const s = snsStringToSign(message);
  if (!s) throw new Error('not an SNS message');
  return createSign(message.SignatureVersion === '1' ? 'RSA-SHA1' : 'RSA-SHA256').update(s, 'utf8').sign(privateKey, 'base64');
}

export interface AmazonIpn {
  merchantId: string | null;
  objectType: string;
  objectId: string;
  chargePermissionId: string | null;
  notificationId: string | null;
}

export function parseAmazonIpn(message: Record<string, unknown>): AmazonIpn | null {
  if (message.Type !== 'Notification' || typeof message.Message !== 'string') return null;
  try {
    const m = JSON.parse(message.Message) as Record<string, unknown>;
    if (typeof m.ObjectType !== 'string' || typeof m.ObjectId !== 'string') return null;
    return {
      merchantId: typeof m.MerchantID === 'string' ? m.MerchantID : null,
      objectType: m.ObjectType,
      objectId: m.ObjectId,
      chargePermissionId: typeof m.ChargePermissionId === 'string' ? m.ChargePermissionId : null,
      notificationId: typeof m.NotificationId === 'string' ? m.NotificationId : null,
    };
  } catch {
    return null;
  }
}

/** Charge and refund states to order outcomes. */
export function amazonOutcome(objectType: string, state: string): 'paid' | 'failed' | 'canceled' | 'refunded' | null {
  if (objectType === 'CHARGE') {
    if (state === 'Captured') return 'paid';
    if (state === 'Declined') return 'failed';
    if (state === 'Canceled') return 'canceled';
  }
  if (objectType === 'REFUND' && state === 'Refunded') return 'refunded';
  return null;
}
