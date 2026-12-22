---
paths:
  - "**/.env.example"
  - "docker-compose.yml"
  - "docker/**"
  - "deploy/**"
  - "api/src/config/**"
  - "website/src/content/docs/security.md"
---

# Security hardening (December 2026)

New settings (names and defaults fixed across API, Admin UI, compose and deploy templates):

| Variable | Where | Default | Notes |
|----------|-------|---------|-------|
| `ALLOW_INSECURE_DEFAULT_SECRETS` | API, Admin | unset / false | `true` only for local compose; production refuses known default secrets |
| `ADMIN_SIGNUP` | Admin | `invite` | `open` allows public registration |
| `LEGACY_ADMIN_AUTH` | API | `false` | enables legacy `/v2/admin/auth` login and JWT acceptance when true; `POST …/register` is removed |
| `METRICS_TOKEN` | API | unset | when set, `/metrics` needs `Authorization: Bearer <token>`; in production with no token, `/metrics` returns 404 |
| `OUTBOUND_ALLOWED_HOSTS` | API | unset | host names / `.suffix` / CIDR exempt from the private-address refusal for webhooks and media-from-URL (enforced in production) |
| `WEBHOOK_ALLOWED_HOSTS` | API | unset | when set, the complete list of hosts webhooks may call (host names / `.suffix`); webhooks also need https in production |
| `VISITOR_IP_TRUSTED_PROXIES` | API | unset | callers that may send `X-Loomwork-Visitor-IP` (addresses, CIDRs or `private`); unset = any caller with a key |
| `RATE_LIMIT_STORE` | API | `redis` in production, else `memory` | where rate-limit counts live; Redis shares them between replicas |
| `LOOMWORK_TRUSTED_PROXY_HOPS` | site servers | `1` | how many proxy hops to skip when deriving `X-Loomwork-Visitor-IP` |
| `LOOMWORK_TRUST_CF_CONNECTING_IP` | site servers | false | use `CF-Connecting-IP` only when true |
| `BIND_ADDRESS` | compose | `127.0.0.1` | host side of every published port |
| `AUTH_CAPTCHA_PROVIDER`, `AUTH_CAPTCHA_SITE_KEY`, `AUTH_CAPTCHA_SECRET_KEY` | Admin | unset | captcha on the sign-in pages (`turnstile`, `recaptcha`, `hcaptcha`); off unless all three are set |
| `REQUIRE_SUPER_ADMIN_TWO_FACTOR` | Admin | required | `false` lifts two-factor for super admins, only with `ALLOW_INSECURE_DEFAULT_SECRETS=true` (root compose) |
| `AUTH_RATE_LIMITS` | Admin | on | `off` only with `ALLOW_INSECURE_DEFAULT_SECRETS=true` (the e2e stack) |
| `HOOKS_DIR`, `HOOKS_ENABLED` | API, worker | unset | folder of code hooks, and the files in it to load (spec 067); a listed file that cannot load stops startup |
| `HOOKS_TIMEOUT_MS` | API, worker | `2000` | default timeout of a code hook; at most `10000` |
| `ADMIN_INTERNAL_URL` | API, worker | `ADMIN_PUBLIC_URL` | where the API asks the Admin UI which form reviewers can decide (spec 068) |
| `FORMS_TOKEN_SECRET` | API, worker | `JWT_SECRET` | signs form tokens and review action links |
| `RESEND_API_URL` | API, worker | Resend | a service that speaks the Resend API (a relay, or a test stack's mail catcher) |

Security contact: `info@loomwork.link` (see `SECURITY.md`).
