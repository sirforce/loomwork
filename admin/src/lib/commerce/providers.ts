/**
 * What the Admin UI knows about each payment provider (spec 057): the credential
 * fields to collect, the webhook events to subscribe to, where to find the keys,
 * and how to link an order to the provider's dashboard.
 */
import type { ProviderId } from './types';

export interface CredentialField {
  key: string;
  label: string;
  help: string;
  placeholder?: string;
  /** Multi-line (a PEM private key). */
  multiline?: boolean;
  /** Optional credential (the provider works without it). */
  optional?: boolean;
  /** Not a secret (a store domain, a region): typed as plain text. Still write-only. */
  plain?: boolean;
}

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  description: string;
  credentials: CredentialField[];
  /** The events to subscribe to. Must equal the API's list (a test compares them); the API's own answer is shown when it gives one. */
  webhookEvents: string[];
  /** Why an event that is easy to leave out matters */
  webhookNote?: string;
  webhookHelp: string;
  links: { label: string; href: string }[];
  testHelp: string;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  stripe: {
    id: 'stripe',
    name: 'Stripe',
    description: 'Stripe Checkout: a hosted payment page for cards, wallets and local methods.',
    credentials: [
      { key: 'secret_key', label: 'Secret key', help: 'Starts with sk_test_ in test mode (sk_live_ in live mode). A restricted key with Checkout Sessions write access also works.', placeholder: 'sk_test_…' },
      { key: 'webhook_secret', label: 'Webhook signing secret', help: 'Shown after you add the endpoint below in Stripe; starts with whsec_.', placeholder: 'whsec_…' },
    ],
    webhookEvents: ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired', 'charge.refunded'],
    webhookNote: 'The two async_payment events confirm payment methods that settle later, such as bank debits. Without them such an order is never marked paid or failed.',
    webhookHelp: 'In Stripe: Developers → Webhooks → Add endpoint.',
    links: [
      { label: 'API keys', href: 'https://dashboard.stripe.com/test/apikeys' },
      { label: 'Webhooks', href: 'https://dashboard.stripe.com/test/webhooks' },
      { label: 'Checkout docs', href: 'https://docs.stripe.com/payments/checkout' },
    ],
    testHelp: 'Test card 4242 4242 4242 4242, any future date, any CVC.',
  },
  paypal: {
    id: 'paypal',
    name: 'PayPal',
    description: 'PayPal Checkout (Orders v2): PayPal buttons on the site, captured by the server.',
    credentials: [
      { key: 'client_id', label: 'Client ID', help: 'From your PayPal REST app (Sandbox for test mode).' },
      { key: 'client_secret', label: 'Client secret', help: 'From the same REST app.' },
      { key: 'webhook_id', label: 'Webhook ID', help: 'Shown after you add the webhook below to the app; used to verify signatures.' },
    ],
    webhookEvents: ['PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.CAPTURE.DENIED', 'PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.CAPTURE.REVERSED', 'CHECKOUT.ORDER.VOIDED'],
    webhookHelp: 'In the PayPal developer dashboard: Apps & Credentials → your app → Add webhook.',
    links: [
      { label: 'Apps & credentials', href: 'https://developer.paypal.com/dashboard/applications/sandbox' },
      { label: 'Webhooks docs', href: 'https://developer.paypal.com/api/rest/webhooks/' },
      { label: 'Checkout docs', href: 'https://developer.paypal.com/docs/checkout/' },
    ],
    testHelp: 'Pay with a sandbox personal account from Testing Tools → Sandbox accounts.',
  },
  shopify: {
    id: 'shopify',
    name: 'Shopify',
    description: 'Shopify checkout: Loomwork builds a Shopify cart from mapped variant IDs and sends shoppers to its checkout.',
    credentials: [
      { key: 'store_domain', label: 'Store domain', help: 'Your myshopify.com domain, e.g. ember-and-oak.myshopify.com.', placeholder: 'your-store.myshopify.com', plain: true },
      { key: 'storefront_access_token', label: 'Storefront API access token', help: 'From a custom app or the Headless channel, with unauthenticated checkout scopes.' },
      { key: 'webhook_secret', label: 'Webhook signing secret', help: 'Used to verify the HMAC on order webhooks (Settings → Notifications → Webhooks, or the app’s API secret).' },
    ],
    webhookEvents: ['orders/create', 'orders/paid', 'orders/updated', 'orders/cancelled'],
    webhookHelp: 'In Shopify admin: Settings → Notifications → Webhooks → Create webhook (JSON format).',
    links: [
      { label: 'Headless setup', href: 'https://shopify.dev/docs/storefronts/headless/building-with-the-storefront-api/getting-started' },
      { label: 'Webhooks docs', href: 'https://shopify.dev/docs/apps/build/webhooks' },
    ],
    testHelp: 'Use a development store with Bogus Gateway or Shopify Payments test mode.',
  },
  amazon_pay: {
    id: 'amazon_pay',
    name: 'Amazon Pay',
    description: 'Amazon Pay Checkout v2: shoppers pay with their Amazon account on Amazon’s hosted pages.',
    credentials: [
      { key: 'merchant_id', label: 'Merchant ID', help: 'From Seller Central → Integration Central.' },
      { key: 'store_id', label: 'Store ID', help: 'The client ID of your Amazon Pay store.' },
      { key: 'public_key_id', label: 'Public key ID', help: 'Created with the key pair in Integration Central (SANDBOX- prefix in test mode).' },
      { key: 'private_key', label: 'Private key (PEM)', help: 'The private key file Integration Central gave you; paste its full contents.', multiline: true, placeholder: '-----BEGIN PRIVATE KEY-----' },
      { key: 'region', label: 'Region', help: 'us, eu or jp.', placeholder: 'us', optional: true, plain: true },
    ],
    webhookEvents: ['IPN (all charge and refund state changes)'],
    webhookHelp: 'In Seller Central: Integration Central → Instant Payment Notifications → Merchant URL.',
    links: [
      { label: 'Integration Central', href: 'https://sellercentral.amazon.com/external-payments/integrationcentral' },
      { label: 'Checkout v2 docs', href: 'https://developer.amazon.com/docs/amazon-pay-checkout/introduction.html' },
    ],
    testHelp: 'Sign in with an Amazon Pay sandbox test account.',
  },
};

export const providerName = (id: string): string => PROVIDERS[id as ProviderId]?.name ?? id;

/**
 * A link to the order in the provider's dashboard: the API's own link when it
 * sends one, otherwise built from the provider reference where that is reliable
 * (Stripe, PayPal). Shopify and Amazon Pay need the API's link (store-specific).
 */
export function providerDashboardUrl(order: { provider: string; providerRef: string | null; providerUrl?: string | null; testMode: boolean }): string | null {
  if (order.providerUrl) return order.providerUrl;
  const ref = order.providerRef;
  if (!ref) return null;
  const enc = encodeURIComponent(ref);
  switch (order.provider) {
    case 'stripe':
      if (ref.startsWith('pi_')) return `https://dashboard.stripe.com/${order.testMode ? 'test/' : ''}payments/${enc}`;
      return `https://dashboard.stripe.com/${order.testMode ? 'test/' : ''}search?query=${enc}`;
    case 'paypal':
      return `https://www.${order.testMode ? 'sandbox.' : ''}paypal.com/activity/payment/${enc}`;
    default:
      return null;
  }
}
