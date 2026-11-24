/**
 * Public types of the model gateway.
 *
 * Providers only translate between these types and a vendor wire format. Everything
 * tenant specific (which provider, which credential, caps, fallback) lives in the
 * router so that switching providers can never bypass a safeguard (technical plan D23).
 */

export type ProviderName = 'anthropic' | 'openai' | 'azure-openai' | 'gemini' | 'openai-compatible';

/** JSON schema object describing the input of a tool. */
export type JsonSchema = Record<string, unknown>;

/** A tool the model may call. The future action registry (D10, D23) produces these. */
export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON schema with `type: "object"`. */
  inputSchema: JsonSchema;
}

/** A tool call requested by the model. The gateway never executes it. */
export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface TextBlock {
  type: 'text';
  text: string;
}

/** A tool call the assistant made earlier in the conversation. */
export interface ToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** The result of a tool call, sent back by the host in a `user` message. */
export interface ToolResultBlock {
  type: 'tool_result';
  toolUseId: string;
  content: string;
  isError?: boolean;
}

export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

export type MessageRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: MessageRole;
  content: string | ContentBlock[];
}

export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface ChatRequest {
  messages: ChatMessage[];
  /** Overridden by the route step. */
  model?: string;
  maxTokens?: number;
  /** Ignored by models that no longer accept sampling parameters. */
  temperature?: number;
  stop?: string[];
  tools?: ToolDefinition[];
  /**
   * `auto` lets the model decide, `none` forbids tool calls. Forcing a specific tool
   * is not offered because current Claude models reject it.
   */
  toolChoice?: 'auto' | 'none';
  /** Thinking depth hint. Sent only to providers that support it. */
  effort?: ReasoningEffort;
}

export type FinishReason = 'stop' | 'length' | 'tool_call' | 'content_filter' | 'unknown';

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
}

export interface ChatResponse {
  text: string;
  toolCalls: ToolCall[];
  finishReason: FinishReason;
  usage: TokenUsage;
  provider: ProviderName;
  /** The model that answered. */
  model: string;
  latencyMs: number;
}

export type StreamEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'done'; finishReason: FinishReason; usage: TokenUsage; model: string };

/** Everything a provider needs for one call. The API key is plaintext and short lived. */
export interface ProviderCallContext {
  apiKey: string;
  endpointUrl?: string;
  organizationId?: string;
  /** Azure API version or similar vendor setting. */
  apiVersion?: string;
  signal?: AbortSignal;
}

/** The request after the router resolved model and limits. */
export interface ProviderRequest extends Omit<ChatRequest, 'model'> {
  model: string;
}

export interface ChatProvider {
  readonly name: ProviderName;
  readonly supportsTools: boolean;
  complete(request: ProviderRequest, ctx: ProviderCallContext): Promise<ChatResponse>;
  stream(request: ProviderRequest, ctx: ProviderCallContext): AsyncIterable<StreamEvent>;
}

export type ProviderErrorKind =
  | 'rate_limit'
  | 'server'
  | 'timeout'
  | 'network'
  | 'auth'
  | 'bad_request'
  | 'content_filter'
  | 'unsupported'
  | 'unknown';

/** Thrown by providers. The router decides retry and fallback from `kind`. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly provider: ProviderName,
    readonly kind: ProviderErrorKind,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function classifyStatus(status: number): ProviderErrorKind {
  if (status === 429) return 'rate_limit';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 500) return 'server';
  if (status >= 400) return 'bad_request';
  return 'unknown';
}

/** Who is asking. Every gateway call carries both ids; nothing is looked up without them. */
export interface CallContext {
  tenantId: string;
  userId: string;
  /** Feature key such as `masters.column_mapping`. Selects route and feature cap. */
  feature: string;
  requestId?: string;
}

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

export class RoutingNotConfiguredError extends GatewayError {
  constructor(tenantId: string, feature: string) {
    super(`No AI route configured for tenant ${tenantId}, feature ${feature}`, 'AI_ROUTING_NOT_CONFIGURED');
    this.name = 'RoutingNotConfiguredError';
  }
}

export class CostCapReachedError extends GatewayError {
  constructor(
    readonly scope: 'tenant' | 'feature',
    readonly capUsd: string,
    readonly spentUsd: string,
  ) {
    super(`AI ${scope} cost cap reached (cap ${capUsd} USD, spent ${spentUsd} USD)`, 'AI_COST_CAP_REACHED');
    this.name = 'CostCapReachedError';
  }
}

export class AllProvidersFailedError extends GatewayError {
  constructor(
    readonly attempts: number,
    readonly lastError: unknown,
  ) {
    super(`All AI providers in the chain failed after ${attempts} attempts`, 'AI_ALL_PROVIDERS_FAILED');
    this.name = 'AllProvidersFailedError';
  }
}

export class ConfigurationError extends GatewayError {
  constructor(message: string) {
    super(message, 'AI_CONFIGURATION');
    this.name = 'ConfigurationError';
  }
}

export class SsrfBlockedError extends GatewayError {
  constructor(readonly reason: string) {
    super(`Endpoint URL blocked: ${reason}`, 'AI_SSRF_BLOCKED');
    this.name = 'SsrfBlockedError';
  }
}
