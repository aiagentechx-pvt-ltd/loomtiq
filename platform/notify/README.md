# platform/notify

Routes one logical message to email, SMS, WhatsApp or push, with per-tenant, per-language templates, consent checks, idempotency and retries by error class (technical plan D34). The core has no NestJS, no ORM, no queues and no timers.

## Use

```ts
const notifier = createNotifier({ providers, templates, consent, idempotency, routes, sleep });
const result = await notifier.send({
  tenantId, idempotencyKey: `invoice-issued:${invoiceId}`, messageType: 'invoice_issued',
  recipient: { id: personId, email, phone: '+14155550123', language: 'en' },
  templateKey: 'invoice_issued', variables: { number: 'INV-1' },
});
```

Call it from a durable workflow step after the business transaction commits. It does not throw for delivery problems: read `status` (`sent`, `suppressed`, `failed`, `in_progress`) and `retryable` / `retryAfterMs`. A retryable outcome frees the key, so the workflow can wait and call again with the same key. Non-retryable outcomes are stored, so a repeat does nothing.

- **Routing**: `routes[messageType].channels` is the fallback order. The first channel that delivers wins. `requireOptIn` skips recipients without a recorded opt-in; `overrideOptOut` is for messages a host is obliged to send.
- **Templates**: per tenant, key, language and channel. `{{name}}` substitution; a missing variable skips the channel. `format: 'html'` escapes values. A template can carry `providerTemplateId`, `parameterOrder` and a free-form `regulatory` map; all are passed to the provider unchanged. Nothing is country-specific. Language lookup: request or recipient language, its base language, then `languageFallbacks` (default `en`).
- **Phones**: must be E.164 (`+` and country code). Punctuation is cleaned; no country is guessed. An invalid number skips the SMS and WhatsApp channels.
- **Retries**: `transient` and `rate_limited` errors are retried with exponential backoff and jitter, honouring a provider retry-after. `permanent` and `invalid_recipient` move straight to the next channel. Inline retries happen only if the host passes `sleep`; without it each channel gets one try.
- **Idempotency**: one key per message, scoped by tenant. Each provider call gets `<key>:<channel>`. A crash between a provider accepting a message and the outcome being stored can send twice once the lease (`leaseMs`, default 5 minutes) expires; this is at-least-once at that edge.

## Ports a host must implement

- `ChannelProvider` per channel (`send(request)`; throw `ProviderError` with an error class).
- `TemplateRepository` (`find`), `ConsentStore` (`get`, `set`), and `IdempotencyStore` (`begin` must be atomic, for example an insert with a unique key on tenant and key; `complete`, `release`). All are tenant-scoped, so back them with tables that have `tenant_id` and row-level security.

Shipped adapters: `WhatsAppCloudProvider` (plain HTTP, injectable `fetch`), `FcmProvider` (push, below), `LoggingProvider` (sends nothing, logs masked addresses), `FakeProvider` (tests), and in-memory template, consent and idempotency stores.

## Push through FCM

`FcmProvider` sends one FCM HTTP v1 call per device token (`POST /v1/projects/{project}/messages:send`). `subject` is the title, `body` the text and `data` (strings, for example the screen `route`) goes to the app untouched.

- **Access token**: the service account signs an RS256 JWT with `node:crypto` and trades it at its `token_uri` for an access token, kept until one minute before expiry. A 401 from FCM drops the cached token.
- **Errors**: `UNREGISTERED`, `INVALID_ARGUMENT` and 404 are `invalid_recipient` (no retry), and `onDeadToken(tenantId, token)` is awaited first so the host can remove the token. 429 and `QUOTA_EXCEEDED` are `rate_limited` (honours `Retry-After`). `UNAVAILABLE`, `INTERNAL`, 5xx and 401 are `transient`. Anything else is `permanent`.
- **Secrets**: the key, the signed request and the access token are never logged and never in an error message. Errors carry the HTTP status and FCM status only.
- **Host**: the API host builds it from `FCM_SERVICE_ACCOUNT_JSON` and `FCM_PROJECT_ID`, or uses `FakeProvider` when no account is set.

## Tests

`pnpm exec nx run platform-notify:test`. No test touches the network.

## Not built yet

- Email and SMS vendor adapters (only the ports, logging and fake exist).
- Database-backed template, consent and idempotency stores and their migrations.
- Inbound webhooks (delivery receipts, replies, opt-out keywords).
- Per-person channel preferences beyond consent, quiet hours, batching and a NestJS module.
