/** Commerce Admin UI types (spec 057). The API speaks snake_case; these are the normalized shapes. */

export type ProviderId = 'stripe' | 'paypal' | 'shopify' | 'amazon_pay';
export const PROVIDER_IDS: ProviderId[] = ['stripe', 'paypal', 'shopify', 'amazon_pay'];

export type ProviderMode = 'test' | 'live';

/** A stored credential: never its value, only whether it is set and its last characters. */
export interface CredentialStatus {
  set: boolean;
  last4: string | null;
}

export interface ProviderSettings {
  provider: ProviderId;
  enabled: boolean;
  mode: ProviderMode;
  credentials: Record<string, CredentialStatus>;
  webhookUrl: string | null;
  /** The events the API says to subscribe to, when it says */
  webhookEvents?: string[];
  /** When the connection test last ran (if the API keeps it). */
  lastTest: { ok: boolean; message: string; at: string | null } | null;
  /** The last check of whether the provider has this environment's webhook address (spec 064 §7.3) */
  webhookCheck?: WebhookCheck | null;
}

export interface WebhookCheck {
  state: 'registered' | 'missing_events' | 'disabled' | 'not_registered' | 'other_environment' | 'unknown' | 'unsupported';
  /** The provider cannot be switched on in this state */
  blocks: boolean;
  message: string;
  checkedAt: string | null;
}

export interface CommerceSettings {
  /** COMMERCE_TEST_ONLY on the API: live credentials are refused. */
  testOnly: boolean;
  catalogInstalled: boolean;
  /** Catalog collections that are missing (products, product_categories). */
  catalogMissing: string[];
  providers: ProviderSettings[];
}

/** What a provider update sends. Credential values: a string replaces, null clears; omitted keys are untouched. */
export interface ProviderPatch {
  enabled?: boolean;
  mode?: ProviderMode;
  credentials?: Record<string, string | null>;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
}

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'canceled' | 'refunded';
export const ORDER_STATUSES: OrderStatus[] = ['pending', 'paid', 'failed', 'canceled', 'refunded'];

export type FulfillmentStatus = 'unfulfilled' | 'fulfilled' | 'returned';
export const FULFILLMENT_STATUSES: FulfillmentStatus[] = ['unfulfilled', 'fulfilled', 'returned'];

export interface Address {
  name: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  phone: string | null;
}

export interface OrderLine {
  sku: string;
  title: string;
  variantTitle: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface OrderEvent {
  id: string;
  type: string;
  message: string | null;
  actor: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface OrderSummary {
  id: string;
  number: string | null;
  provider: ProviderId;
  providerRef: string | null;
  status: OrderStatus;
  fulfillmentStatus: FulfillmentStatus;
  currency: string;
  total: number;
  email: string | null;
  name: string | null;
  itemCount: number;
  testMode: boolean;
  /** Copied from another environment by a restore (spec 064 §7.3): a record only, nothing can act on it */
  imported?: boolean;
  createdAt: string;
  updatedAt: string | null;
}

export interface Order extends OrderSummary {
  subtotal: number;
  tax: number | null;
  shipping: number | null;
  shippingAddress: Address | null;
  lines: OrderLine[];
  notes: string;
  providerUrl: string | null;
  paidAt: string | null;
  events: OrderEvent[];
}

export interface OrderFilters {
  status?: string;
  fulfillment_status?: string;
  provider?: string;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  page_size?: number;
}

export interface Paged<T> {
  data: T[];
  count: number;
  nextPage: number | null;
  previousPage: number | null;
}

export interface OrderPatch {
  fulfillment_status?: FulfillmentStatus;
  notes?: string;
}
