/**
 * Routes that answer without an API key, a session or the provisioning secret, each with the reason it is open
 * and what protects it instead (spec 051). `tests/db/route-inventory.db.test.ts` fails when a route has no
 * authentication and is not listed here, and when an entry here is not an open route.
 *
 * Adding a line is a security decision: say what the route gives away and why that is acceptable.
 */
const docs = 'API reference: public documentation, no tenant data';
const spec = 'The OpenAPI description: public documentation, no tenant data';
const preview =
  'Preview links are opened by reviewers who have no account (spec 016). The unguessable link token is the credential; password and email verification are checked in the handler; rate limited per address';

export const PUBLIC_ROUTES: Record<string, string> = {
  'GET /': 'Redirects to the API reference',
  'GET /docs': docs,
  'GET /docs/': docs,
  'GET /docs/errors': docs,
  'GET /docs/js/scalar.js': 'The API reference viewer script: a static asset',
  'GET /docs/openapi.json': spec,
  'GET /docs/openapi.yaml': spec,
  'GET /docs/rate-limits': docs,
  'GET /docs/sdk-examples': docs,
  'GET /openapi.json': spec,
  'GET /openapi.yaml': spec,
  'GET /health': 'Liveness for load balancers: says only that the process is up',
  'GET /health/ready': 'Readiness for load balancers: says only whether dependencies answer',
  'GET /metrics': 'Checks METRICS_TOKEN in its handler; without a token it answers 404 in production',
  'GET /v2/': 'API root: the version and "ok", nothing else',

  'GET /v2/commerce/checkout/amazon-pay/return/':
    'The shopper\'s browser returns here from the payment provider with the order token it was given; the token is checked in the handler; rate limited per address',
  'POST /v2/commerce/webhooks/:provider/:environmentRef':
    'Payment providers call this without a key; the provider\'s signature over the raw body is verified in the handler; rate limited',

  'GET /preview/:token': preview,
  'POST /preview/:token/unlock/': `${preview}. Says only whether the link opens; a wrong password counts towards the link's lock`,
  'POST /preview/:token/verify-email/': `${preview}. Answers the same whether or not the address may open the link`,
  'POST /preview/:token/verify-code/': `${preview}. Five attempts per code`,
  'POST /preview/:token/feedback/': `${preview}. Needs the same proof as opening the link`,
};
