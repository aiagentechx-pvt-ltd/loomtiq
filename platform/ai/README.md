# platform/ai

The model gateway (technical plan D23). A product asks for a chat completion for a tenant, a user and a feature. The gateway picks the provider chain configured for that tenant and feature, removes personal data from the prompt, enforces cost caps, calls the provider, and writes a usage record. It has no database, no NestJS and no ORM: persistence sits behind the ports below, with in-memory versions for tests.

```ts
import { AiRouter, createDefaultRegistry } from '@loomtiq/ai';

const router = new AiRouter({ config, keys, kms, usage, providers: createDefaultRegistry() });

const answer = await router.complete(
  { tenantId, userId, feature: 'masters.column_mapping' },
  { messages: [{ role: 'user', content: 'Map these columns ...' }] },
);

for await (const event of router.stream(ctx, request)) {
  // text_delta, tool_call, done
}
```

## What it does

- **Providers.** Anthropic Claude (default), OpenAI, Azure OpenAI, Google Gemini, and any OpenAI compatible endpoint. They use plain `fetch`; no vendor SDK is installed. All support streaming. Only the Claude adapter supports tools.
- **Router.** A per tenant, per feature ordered fallback chain. Retry on the same step by error class (rate limit, server, timeout, network; backoff, `retry-after` honoured), then the next step. Authentication and unsupported errors go straight to the next step. A bad request fails the call. Each attempt has a timeout. Streams fall back only before the first event.
- **Cost caps.** A monthly cap per tenant and per feature, in USD decimal strings, measured from the usage log (UTC calendar month). The caps fail closed: a reached cap, an unreadable usage log, a malformed cap or a capped call to an unpriced model refuses the call, and the chain is not walked. Concurrent calls can overshoot a cap by the calls already in flight.
- **Redaction.** Before a prompt leaves the process (messages, tool results and earlier tool inputs): email, phone numbers in international format (leading `+`), payment cards with a Luhn check, IP addresses and secret shaped strings. National identifiers are pluggable: pass `new Redactor({ nationalIdentifiers: [...] })`. The rules come from a country pack; this building block ships none. Names and addresses are not detected. Restoring tokens in answers is off by default (`restoreTokens`).
- **SSRF guard.** Credential endpoint URLs must be https, free of user info, not local or private, and optionally on an allow list. Pass `lookup` to also resolve the host name and check every address. Adapters refuse redirects. Block DNS rebinding between check and connect at the network egress.
- **Key encryption.** Provider API keys are stored as AES-256-GCM ciphertext under a per tenant data key that a KMS wraps. Tenant id and credential id are bound into the ciphertext, so a copied value does not decrypt elsewhere.
- **Usage log.** One record per attempt: tenant, user, feature, provider, credential, model, input and output tokens, cost, latency, outcome, error kind, request id. No prompt or completion text.
- **Tenant isolation.** Every call needs a tenant id and a user id. Routes, credentials, data keys, caps and spend are always read by tenant, and the router rejects a credential whose tenant differs from the caller.
- **Tool calling types.** `ToolDefinition`, `ToolCall`, and `tool_use` / `tool_result` content blocks. The Claude adapter sends tool definitions and returns tool calls. The gateway never runs a tool. `toolChoice` is `auto` or `none` because current Claude models reject forced tool use.

## Ports a host implements

| Port | Purpose |
| --- | --- |
| `AiConfigStore` | `getRoute(tenantId, feature)` (fall back to a tenant default), `getCredential(tenantId, id)`, `getCaps(tenantId, feature)`. |
| `TenantKeyStore` | `getWrappedDek(tenantId)`. Create the value with `createTenantKey(kms)` when a tenant is created. |
| `KmsClient` | `generateDek`, `unwrapDek`. `LocalKms` keeps the key in process memory and is for development only. |
| `UsageLog` | `append(record)` and `spend({ tenantId, since, feature? })` returning a decimal string. Spend must sum only that tenant's records. |
| `PricingResolver` (optional) | Price per model. The default `StaticPricing` holds a built in list that goes stale; supply your own for billing. |

A host stores a credential by calling `sealApiKey(kms, wrappedDek, tenantId, credentialId, apiKey)` and saving the result in `StoredCredential.apiKeyCiphertext`. Tables must have `tenant_id` and forced row level security like every tenant table.

`InMemoryConfigStore`, `InMemoryTenantKeyStore` and `InMemoryUsageLog` implement the ports for tests.

## Configuration

A route is `{ steps: [{ credentialId, model, maxTokens?, temperature? }], retry?, timeoutMs? }`. `retry.maxRetries` sets extra attempts per error kind (defaults: rate limit 2, server 2, timeout 1, network 2). Router options: `pricing`, `redact` (default true), `redactor`, `restoreTokens`, `ssrf` (`allowHttp`, `allowedHosts`), `lookup`, `defaultTimeoutMs` (60 s), `onLogError`.

Default models are in `src/defaults.ts` (`DEFAULT_MODELS`): `claude-opus-5-5` for the default, `claude-haiku-5-5` for cheap high volume features, `claude-sonnet-5-5` in between. Built in prices are in `src/pricing.ts`.

The Claude adapter leaves `thinking` unset (adaptive by default), drops `temperature` for models that reject it, counts cache reads and writes as input tokens (cost is never undercounted), and can request the server side refusal fallback for current models with `new AnthropicProvider({ refusalFallback: true })`. It is off by default until its request shape has been tested against the live API.

## Adding a provider

1. Implement `ChatProvider` (`name`, `supportsTools`, `complete`, `stream`) in `src/providers/`. Map failures to `ProviderError` with a `kind`; `postJson` in `providers/http.ts` does this for HTTP errors, timeouts and network failures.
2. Add the name to `ProviderName` in `src/types.ts` and a price to `DEFAULT_PRICES`.
3. Register it: `registry.register(new MyProvider())` or add it to `createDefaultRegistry`.
4. Test it with a fake `fetch` injected through the constructor (see `tests/providers.spec.ts`). Tests must not reach a network; `tests/setup.ts` makes the global `fetch` throw.

## Not built yet

- The agent loop (run tool, return result, repeat) and the MCP server over the action registry (technical plan D10, D23). The types are ready for them.
- Tool calling in the OpenAI, Azure and Gemini adapters (they refuse tools; the router skips them for tool requests).
- Embeddings, image and document input, prompt caching controls, batch calls.
- Atomic cap reservation across concurrent calls, and a thin NestJS module wrapper.
- A production `KmsClient`, and persistence adapters for the ports (Drizzle tables with row level security belong to the host).
- Passing thinking blocks and raw assistant content through unchanged, which a future tool loop needs to replay a tool turn on models that always think.
- Redaction of names and addresses, and restoring tokens that a stream splits across chunks.

## Tests

```bash
pnpm exec nx run platform-ai:test --output-style=static
```
