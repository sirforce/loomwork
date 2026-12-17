/** Spec 057: the provider clients against mocked HTTP (request shapes, auth, idempotency, errors, signatures). */
import { describe, it, expect } from 'vitest';
import { constants, createHash, generateKeyPairSync, verify } from 'node:crypto';
import type { CheckoutInput } from '../../../src/modules/commerce/providers/http.js';
import { ProviderError } from '../../../src/modules/commerce/providers/http.js';
import { createStripeSession, formEncode, interpretStripeEvent, signStripePayload, stripeKeyMode, testStripe, verifyStripeSignature } from '../../../src/modules/commerce/providers/stripe.js';
import { capturePayPalOrder, createPayPalOrder, interpretPayPalEvent, verifyPayPalWebhook } from '../../../src/modules/commerce/providers/paypal.js';
import {
  amazonBaseUrl,
  amazonButtonPayload,
  amazonOutcome,
  completeAmazonCheckout,
  parseAmazonIpn,
  signAmazonRequest,
  signButtonPayload,
  signSnsMessage,
  snsCertUrlAllowed,
  stringToSign,
  testAmazonPay,
  verifySnsMessage,
} from '../../../src/modules/commerce/providers/amazon-pay.js';
import { createShopifyCart, parseShopifyOrder, signShopifyPayload, testShopify, variantGid, verifyShopifyHmac } from '../../../src/modules/commerce/providers/shopify.js';

type Call = { url: string; init: RequestInit };
function mockFetch(...responses: Array<{ status?: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    const r = responses.shift() ?? { status: 500, body: {} };
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}
const headersOf = (c: Call) => c.init.headers as Record<string, string>;

const input: CheckoutInput = {
  orderId: 'ord_1',
  currency: 'USD',
  subtotal: 3600,
  lines: [{ sku: 'EO-GUJI-340-WB', title: 'Ethiopia Guji', variant_title: '340 g / Whole bean', quantity: 2, unit_price: 1800, image: 'https://media.test/guji.png', shopify_variant_id: '4242' }],
  successUrl: 'https://shop.test/thanks/ord_1?token=t',
  cancelUrl: 'https://shop.test/cart',
  email: 'ada@example.com',
  locale: 'fr',
  storeName: 'Ember & Oak',
};

describe('Stripe', () => {
  it('creates a Checkout Session with price_data from the quote, metadata and an idempotency key', async () => {
    const m = mockFetch({ body: { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' } });
    const s = await createStripeSession({ secret_key: 'sk_test_abc' }, input, { fetch: m.fetch });
    expect(s).toEqual({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    const c = m.calls[0]!;
    expect(c.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(headersOf(c).authorization).toBe('Bearer sk_test_abc');
    expect(headersOf(c)['idempotency-key']).toBe('loomwork-order-ord_1');
    const p = new URLSearchParams(String(c.init.body));
    expect(p.get('mode')).toBe('payment');
    expect(p.get('line_items[0][price_data][currency]')).toBe('usd');
    expect(p.get('line_items[0][price_data][unit_amount]')).toBe('1800');
    expect(p.get('line_items[0][quantity]')).toBe('2');
    expect(p.get('line_items[0][price_data][product_data][name]')).toBe('Ethiopia Guji (340 g / Whole bean)');
    expect(p.get('metadata[loomwork_order_id]')).toBe('ord_1');
    expect(p.get('client_reference_id')).toBe('ord_1');
    expect(p.get('customer_email')).toBe('ada@example.com');
    expect(p.get('success_url')).toBe(input.successUrl);
    expect(p.get('locale')).toBe('fr');
  });

  it('maps errors to a safe ProviderError without the key', async () => {
    const m = mockFetch({ status: 401, body: { error: { message: 'Invalid API Key provided: sk_test_****abcd' } } });
    const err = await createStripeSession({ secret_key: 'sk_test_abcd' }, input, { fetch: m.fetch }).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.message).not.toMatch(/sk_/);
    expect(err.detail).toBe('HTTP 401: Invalid API Key provided: [redacted]');
    const t = mockFetch({ body: { data: [] } });
    expect(await testStripe({ secret_key: 'sk_test_x' }, { fetch: t.fetch })).toMatch(/test mode/);
  });

  it('knows key modes and form encoding', () => {
    expect(stripeKeyMode('sk_live_1')).toBe('live');
    expect(stripeKeyMode('rk_test_1')).toBe('test');
    expect(stripeKeyMode('pk_test_1')).toBeNull();
    expect(formEncode({ a: { b: [{ c: 1 }] }, d: undefined })).toBe('a%5Bb%5D%5B0%5D%5Bc%5D=1');
  });

  it('verifies Stripe-Signature: valid, invalid, old and future timestamps', () => {
    const body = '{"id":"evt_1"}';
    const now = 1_800_000_000;
    const header = signStripePayload(body, 'whsec_x', now);
    expect(verifyStripeSignature(body, header, 'whsec_x', now)).toBe(true);
    expect(verifyStripeSignature(body, `${header},v1=deadbeef`, 'whsec_x', now)).toBe(true);
    expect(verifyStripeSignature(body + ' ', header, 'whsec_x', now)).toBe(false);
    expect(verifyStripeSignature(body, header, 'whsec_other', now)).toBe(false);
    expect(verifyStripeSignature(body, header, 'whsec_x', now + 301)).toBe(false);
    expect(verifyStripeSignature(body, header, 'whsec_x', now - 301)).toBe(false);
    expect(verifyStripeSignature(body, undefined, 'whsec_x', now)).toBe(false);
    expect(verifyStripeSignature(body, 't=abc,v1=x', 'whsec_x', now)).toBe(false);
  });

  it('interprets checkout and refund events', () => {
    const ev = (type: string, object: object) => interpretStripeEvent({ id: 'evt', type, data: { object } });
    expect(ev('checkout.session.completed', { id: 'cs_1', payment_status: 'paid', metadata: { loomwork_order_id: 'o1' }, payment_intent: 'pi_1', customer_details: { email: 'a@b.c', name: 'A' } })).toMatchObject({ outcome: 'paid', orderId: 'o1', sessionId: 'cs_1', paymentIntent: 'pi_1', customer: { email: 'a@b.c' } });
    expect(ev('checkout.session.completed', { id: 'cs_1', payment_status: 'unpaid' }).outcome).toBeNull();
    expect(ev('checkout.session.expired', { id: 'cs_1' }).outcome).toBe('canceled');
    expect(ev('checkout.session.async_payment_failed', { id: 'cs_1' }).outcome).toBe('failed');
    expect(ev('charge.refunded', { id: 'ch_1', refunded: true, payment_intent: 'pi_1' })).toMatchObject({ outcome: 'refunded', paymentIntent: 'pi_1', sessionId: null });
    expect(ev('charge.refunded', { id: 'ch_1', refunded: false }).outcome).toBeNull();
    expect(ev('customer.created', {}).outcome).toBeNull();
  });
});

describe('PayPal', () => {
  const creds = { client_id: 'cid', client_secret: 'csecret', webhook_id: 'WH-1' };

  it('gets a token with client credentials and creates an order (sandbox base, request id)', async () => {
    const m = mockFetch({ body: { access_token: 'A21' } }, { status: 201, body: { id: '5O190127TN364715T' } });
    expect(await createPayPalOrder(creds, 'test', input, { fetch: m.fetch })).toEqual({ id: '5O190127TN364715T' });
    expect(m.calls[0]!.url).toBe('https://api-m.sandbox.paypal.com/v1/oauth2/token');
    expect(headersOf(m.calls[0]!).authorization).toBe(`Basic ${Buffer.from('cid:csecret').toString('base64')}`);
    expect(m.calls[0]!.init.body).toBe('grant_type=client_credentials');
    expect(m.calls[1]!.url).toBe('https://api-m.sandbox.paypal.com/v2/checkout/orders');
    expect(headersOf(m.calls[1]!)).toMatchObject({ authorization: 'Bearer A21', 'paypal-request-id': 'loomwork-order-ord_1' });
    const body = JSON.parse(String(m.calls[1]!.init.body));
    expect(body.intent).toBe('CAPTURE');
    expect(body.purchase_units[0]).toMatchObject({ custom_id: 'ord_1', amount: { currency_code: 'USD', value: '36.00', breakdown: { item_total: { value: '36.00' } } } });
    expect(body.purchase_units[0].items[0]).toEqual({ name: 'Ethiopia Guji (340 g / Whole bean)', sku: 'EO-GUJI-340-WB', quantity: '2', unit_amount: { currency_code: 'USD', value: '18.00' } });
  });

  it('uses the live base URL in live mode and reports OAuth failures', async () => {
    const m = mockFetch({ status: 401, body: { error: 'invalid_client' } });
    const err = await createPayPalOrder(creds, 'live', input, { fetch: m.fetch }).catch((e) => e);
    expect(m.calls[0]!.url).toBe('https://api-m.paypal.com/v1/oauth2/token');
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.detail).toBe('HTTP 401: invalid_client');
  });

  it('captures on the server', async () => {
    const m = mockFetch({ body: { access_token: 'A21' } }, {
      status: 201,
      body: { status: 'COMPLETED', payer: { email_address: 'p@example.com', name: { given_name: 'Pat', surname: 'Lee' } }, purchase_units: [{ shipping: { name: { full_name: 'Pat Lee' }, address: { address_line_1: '1 A St' } }, payments: { captures: [{ id: 'CAP1', status: 'COMPLETED', amount: { value: '36.00', currency_code: 'USD' } }] } }] },
    });
    const c = await capturePayPalOrder(creds, 'test', 'PP1', 'loomwork-capture-ord_1', { fetch: m.fetch });
    expect(c).toMatchObject({ status: 'COMPLETED', captureId: 'CAP1', amount: 3600, currency: 'USD', email: 'p@example.com', name: 'Pat Lee' });
    expect(m.calls[1]!.url).toBe('https://api-m.sandbox.paypal.com/v2/checkout/orders/PP1/capture');
    expect(headersOf(m.calls[1]!)['paypal-request-id']).toBe('loomwork-capture-ord_1');
  });

  it('verifies webhooks with verify-webhook-signature, sending the raw event unchanged', async () => {
    const raw = '{"id":"WH-EVT-1","event_type":"PAYMENT.CAPTURE.COMPLETED","resource":{"id":"CAP1", "custom_id":"o1"}}';
    const headers = { 'paypal-auth-algo': 'SHA256withRSA', 'paypal-cert-url': 'https://api.paypal.com/cert', 'paypal-transmission-id': 't1', 'paypal-transmission-sig': 'sig', 'paypal-transmission-time': '2026-12-17T10:00:00Z' };
    const ok = mockFetch({ body: { access_token: 'A' } }, { body: { verification_status: 'SUCCESS' } });
    expect(await verifyPayPalWebhook(creds, 'test', headers, raw, { fetch: ok.fetch })).toBe(true);
    const sent = String(ok.calls[1]!.init.body);
    expect(ok.calls[1]!.url).toBe('https://api-m.sandbox.paypal.com/v1/notifications/verify-webhook-signature');
    expect(sent.endsWith(`"webhook_event":${raw}}`)).toBe(true);
    expect(JSON.parse(sent)).toMatchObject({ webhook_id: 'WH-1', transmission_id: 't1', auth_algo: 'SHA256withRSA' });
    const bad = mockFetch({ body: { access_token: 'A' } }, { body: { verification_status: 'FAILURE' } });
    expect(await verifyPayPalWebhook(creds, 'test', headers, raw, { fetch: bad.fetch })).toBe(false);
    expect(await verifyPayPalWebhook(creds, 'test', { ...headers, 'paypal-transmission-sig': undefined }, raw, { fetch: bad.fetch })).toBe(false);
    expect(await verifyPayPalWebhook({ ...creds, webhook_id: undefined }, 'test', headers, raw)).toBe(false);
  });

  it('interprets capture, refund and void events', () => {
    expect(interpretPayPalEvent({ id: 'E1', event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'CAP1', custom_id: 'o1', supplementary_data: { related_ids: { order_id: 'PP1' } } } })).toMatchObject({ outcome: 'paid', orderId: 'o1', paypalOrderId: 'PP1', captureId: 'CAP1' });
    expect(interpretPayPalEvent({ id: 'E2', event_type: 'PAYMENT.CAPTURE.REFUNDED', resource: { id: 'REF1', custom_id: 'o1', links: [{ rel: 'up', href: 'https://api.paypal.com/v2/payments/captures/CAP1' }] } })).toMatchObject({ outcome: 'refunded', captureId: 'CAP1' });
    expect(interpretPayPalEvent({ id: 'E3', event_type: 'PAYMENT.CAPTURE.DENIED', resource: { id: 'CAP2' } }).outcome).toBe('failed');
    expect(interpretPayPalEvent({ id: 'E4', event_type: 'CHECKOUT.ORDER.VOIDED', resource: { id: 'PP2' } })).toMatchObject({ outcome: 'canceled', paypalOrderId: 'PP2' });
  });
});

describe('Amazon Pay', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const creds = { merchant_id: 'M1', public_key_id: 'SANDBOX-AAAA', private_key: privateKey, store_id: 'amzn1.application-oa2-client.x', region: 'na' };
  const pssVerify = (data: string, sig: string) => verify('sha256', Buffer.from(data), { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(sig, 'base64'));

  it('chooses base URLs by region, mode and key id', () => {
    expect(amazonBaseUrl(creds, 'test')).toBe('https://pay-api.amazon.com/v2');
    expect(amazonBaseUrl({ public_key_id: 'AE1', region: 'eu' }, 'test')).toBe('https://pay-api.amazon.eu/sandbox/v2');
    expect(amazonBaseUrl({ public_key_id: 'AE1', region: 'jp' }, 'live')).toBe('https://pay-api.amazon.jp/live/v2');
  });

  it('signs requests with AMZN-PAY-RSASSA-PSS-V2 over the canonical request', () => {
    const now = new Date('2026-12-17T10:15:00.000Z');
    const signed = signAmazonRequest(creds, 'POST', 'https://pay-api.amazon.com/v2/checkoutSessions/abc/complete', '{"a":1}', { now, idempotencyKey: 'k1' });
    expect(signed.headers['x-amz-pay-date']).toBe('20261217T101500Z');
    expect(signed.headers['x-amz-pay-region']).toBe('na');
    expect(signed.canonicalRequest).toBe(
      ['POST', '/v2/checkoutSessions/abc/complete', '', 'accept:application/json\ncontent-type:application/json\nx-amz-pay-date:20261217T101500Z\nx-amz-pay-host:pay-api.amazon.com\nx-amz-pay-idempotency-key:k1\nx-amz-pay-region:na\n', 'accept;content-type;x-amz-pay-date;x-amz-pay-host;x-amz-pay-idempotency-key;x-amz-pay-region', createHash('sha256').update('{"a":1}').digest('hex')].join('\n')
    );
    const m = signed.headers.authorization!.match(/^AMZN-PAY-RSASSA-PSS-V2 PublicKeyId=SANDBOX-AAAA, SignedHeaders=([^,]+), Signature=(.+)$/);
    expect(m).not.toBeNull();
    expect(pssVerify(stringToSign(signed.canonicalRequest), m![2]!)).toBe(true);
  });

  it('builds and signs the button payload', () => {
    const payload = amazonButtonPayload(creds, input, 'https://api.test/return');
    const p = JSON.parse(payload);
    expect(p).toMatchObject({ storeId: creds.store_id, chargePermissionType: 'OneTime', webCheckoutDetails: { checkoutMode: 'ProcessOrder', checkoutResultReturnUrl: 'https://api.test/return' }, paymentDetails: { paymentIntent: 'AuthorizeWithCapture', chargeAmount: { amount: '36.00', currencyCode: 'USD' } }, merchantMetadata: { merchantReferenceId: 'ord_1' } });
    expect(pssVerify(stringToSign(payload), signButtonPayload(payload, privateKey))).toBe(true);
  });

  it('completes a checkout session with a signed request', async () => {
    const m = mockFetch({ body: { statusDetails: { state: 'Completed' }, chargeId: 'S01-1-C1', chargePermissionId: 'S01-1', buyer: { email: 'b@example.com', name: 'Bea' }, shippingAddress: { addressLine1: '1 Way' } } });
    const c = await completeAmazonCheckout(creds, 'test', 'sess-1', 3600, 'USD', { fetch: m.fetch });
    expect(c).toMatchObject({ state: 'Completed', chargeId: 'S01-1-C1', chargePermissionId: 'S01-1', email: 'b@example.com' });
    expect(m.calls[0]!.url).toBe('https://pay-api.amazon.com/v2/checkoutSessions/sess-1/complete');
    expect(JSON.parse(String(m.calls[0]!.init.body))).toEqual({ chargeAmount: { amount: '36.00', currencyCode: 'USD' } });
    expect(headersOf(m.calls[0]!).authorization).toMatch(/^AMZN-PAY-RSASSA-PSS-V2 /);
    expect(headersOf(m.calls[0]!)['x-amz-pay-idempotency-key']).toBeTruthy();
    const bad = mockFetch({ status: 400, body: { reasonCode: 'InvalidCheckoutSessionStatus' } });
    await expect(completeAmazonCheckout(creds, 'test', 'sess-1', 3600, 'USD', { fetch: bad.fetch })).rejects.toMatchObject({ detail: 'HTTP 400: InvalidCheckoutSessionStatus' });
    await expect(completeAmazonCheckout(creds, 'test', '../x', 1, 'USD', { fetch: bad.fetch })).rejects.toBeInstanceOf(ProviderError);
  });

  it('treats 404 on the connection test as accepted credentials', async () => {
    expect(await testAmazonPay(creds, 'test', { fetch: mockFetch({ status: 404, body: { reasonCode: 'ResourceNotFound' } }).fetch })).toMatch(/sandbox/);
    await expect(testAmazonPay(creds, 'test', { fetch: mockFetch({ status: 401, body: { reasonCode: 'InvalidAuthentication' } }).fetch })).rejects.toBeInstanceOf(ProviderError);
  });

  it('verifies SNS-signed IPNs (valid, tampered, foreign certificate host)', async () => {
    const msg: Record<string, unknown> = {
      Type: 'Notification',
      MessageId: 'm-1',
      TopicArn: 'arn:aws:sns:us-east-1:1:A01',
      Message: JSON.stringify({ MerchantID: 'M1', ObjectType: 'CHARGE', ObjectId: 'S01-1-C1', ChargePermissionId: 'S01-1', NotificationType: 'STATE_CHANGE', NotificationId: 'n1' }),
      Timestamp: '2026-12-17T10:00:00.000Z',
      SignatureVersion: '2',
      SigningCertURL: 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-1.pem',
    };
    msg.Signature = signSnsMessage(msg, privateKey);
    const fetchCert = async () => publicKey;
    expect(await verifySnsMessage(msg, { fetchCert })).toBe(true);
    expect(await verifySnsMessage({ ...msg, Message: msg.Message + ' ' }, { fetchCert })).toBe(false);
    expect(await verifySnsMessage({ ...msg, SigningCertURL: 'https://evil.example.com/x.pem' }, { fetchCert })).toBe(false);
    expect(snsCertUrlAllowed('http://sns.us-east-1.amazonaws.com/x.pem')).toBe(false);
    expect(parseAmazonIpn(msg)).toMatchObject({ merchantId: 'M1', objectType: 'CHARGE', objectId: 'S01-1-C1', chargePermissionId: 'S01-1' });
    expect(amazonOutcome('CHARGE', 'Captured')).toBe('paid');
    expect(amazonOutcome('CHARGE', 'Declined')).toBe('failed');
    expect(amazonOutcome('REFUND', 'Refunded')).toBe('refunded');
    expect(amazonOutcome('CHARGE', 'Authorized')).toBeNull();
  });
});

describe('Shopify', () => {
  const creds = { store_domain: 'ember-demo.myshopify.com', storefront_access_token: 'sf_token', webhook_secret: 'shh' };

  it('creates a cart with variant gids and the loomwork_order_id attribute', async () => {
    const m = mockFetch({ body: { data: { cartCreate: { cart: { id: 'gid://shopify/Cart/1', checkoutUrl: 'https://ember-demo.myshopify.com/cart/c/1' }, userErrors: [] } } } });
    expect(await createShopifyCart(creds, input, { fetch: m.fetch })).toEqual({ id: 'gid://shopify/Cart/1', checkoutUrl: 'https://ember-demo.myshopify.com/cart/c/1' });
    expect(m.calls[0]!.url).toBe('https://ember-demo.myshopify.com/api/2025-01/graphql.json');
    expect(headersOf(m.calls[0]!)['x-shopify-storefront-access-token']).toBe('sf_token');
    const body = JSON.parse(String(m.calls[0]!.init.body));
    expect(body.query).toContain('cartCreate');
    expect(body.variables.input).toEqual({ lines: [{ merchandiseId: 'gid://shopify/ProductVariant/4242', quantity: 2 }], attributes: [{ key: 'loomwork_order_id', value: 'ord_1' }], buyerIdentity: { email: 'ada@example.com' } });
  });

  it('reports user errors, missing variant ids and bad domains', async () => {
    const m = mockFetch({ body: { data: { cartCreate: { cart: null, userErrors: [{ message: 'Merchandise not found' }] } } } });
    await expect(createShopifyCart(creds, input, { fetch: m.fetch })).rejects.toMatchObject({ detail: 'HTTP 200: Merchandise not found' });
    await expect(createShopifyCart(creds, { ...input, lines: [{ ...input.lines[0]!, shopify_variant_id: null }] })).rejects.toBeInstanceOf(ProviderError);
    await expect(createShopifyCart({ ...creds, store_domain: 'evil.example.com' }, input)).rejects.toBeInstanceOf(ProviderError);
    expect(variantGid('gid://shopify/ProductVariant/9')).toBe('gid://shopify/ProductVariant/9');
    expect(variantGid('abc')).toBeNull();
    expect(await testShopify(creds, { fetch: mockFetch({ body: { data: { shop: { name: 'Ember' } } } }).fetch })).toContain('Ember');
  });

  it('verifies X-Shopify-Hmac-Sha256', () => {
    const raw = '{"id":1}';
    expect(verifyShopifyHmac(raw, signShopifyPayload(raw, 'shh'), 'shh')).toBe(true);
    expect(verifyShopifyHmac(raw, signShopifyPayload(raw, 'other'), 'shh')).toBe(false);
    expect(verifyShopifyHmac(raw + ' ', signShopifyPayload(raw, 'shh'), 'shh')).toBe(false);
    expect(verifyShopifyHmac(raw, undefined, 'shh')).toBe(false);
  });

  it('parses order webhooks', () => {
    const o = parseShopifyOrder({
      id: 820982911946154500, email: 'c@example.com', currency: 'USD', financial_status: 'paid', test: true,
      subtotal_price: '36.00', total_tax: '2.88', total_price: '43.88', total_shipping_price_set: { shop_money: { amount: '5.00' } },
      note_attributes: [{ name: 'loomwork_order_id', value: 'ord_1' }],
      shipping_address: { name: 'Cy', address1: '1 St', city: 'Austin', province_code: 'TX', zip: '78701', country_code: 'US' },
      line_items: [{ sku: 'EO-GUJI-340-WB', title: 'Ethiopia Guji', variant_title: '340 g', quantity: 2, price: '18.00' }],
    })!;
    expect(o).toMatchObject({ loomworkOrderId: 'ord_1', outcome: 'paid', test: true, subtotal: 3600, tax: 288, shipping: 500, total: 4388, email: 'c@example.com', name: 'Cy' });
    expect(o.lines[0]).toEqual({ sku: 'EO-GUJI-340-WB', title: 'Ethiopia Guji', variant_title: '340 g', quantity: 2, unit_price: 1800, total: 3600 });
    expect(parseShopifyOrder({ id: 1, financial_status: 'refunded' })!.outcome).toBe('refunded');
    expect(parseShopifyOrder({ id: 1, financial_status: 'paid', cancelled_at: '2026-12-17' })!.outcome).toBe('canceled');
    expect(parseShopifyOrder({ id: 1, financial_status: 'pending' })!.outcome).toBe('pending');
  });
});
