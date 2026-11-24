import type { ChatProvider, ProviderName } from '../types';
import { ConfigurationError } from '../types';
import { AnthropicProvider } from './anthropic';
import { GeminiProvider } from './gemini';
import type { FetchLike } from './http';
import { AzureOpenAiProvider, OpenAiCompatibleProvider, OpenAiProvider } from './openai';

export { AnthropicProvider } from './anthropic';
export type { AnthropicOptions } from './anthropic';
export { GeminiProvider } from './gemini';
export type { FetchLike, ProviderOptions } from './http';
export { AzureOpenAiProvider, OpenAiCompatibleProvider, OpenAiProvider } from './openai';

/** Maps a provider name to its adapter. Add an adapter with `register`. */
export class ProviderRegistry {
  private readonly providers = new Map<ProviderName, ChatProvider>();

  register(provider: ChatProvider): this {
    this.providers.set(provider.name, provider);
    return this;
  }

  get(name: ProviderName): ChatProvider {
    const provider = this.providers.get(name);
    if (!provider) throw new ConfigurationError(`No adapter registered for provider ${name}`);
    return provider;
  }
}

/** A registry with all built in adapters. Pass `fetch` to route their traffic through a fake. */
export function createDefaultRegistry(options: { fetch?: FetchLike } = {}): ProviderRegistry {
  return new ProviderRegistry()
    .register(new AnthropicProvider(options))
    .register(new OpenAiProvider(options))
    .register(new AzureOpenAiProvider(options))
    .register(new GeminiProvider(options))
    .register(new OpenAiCompatibleProvider(options));
}
