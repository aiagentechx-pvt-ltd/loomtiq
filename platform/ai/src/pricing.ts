import { formatNano, parseNano } from './decimal';
import type { TokenUsage } from './types';

/** Price in USD per one million tokens, as decimal strings. */
export interface ModelPrice {
  inputPer1M: string;
  outputPer1M: string;
}

/** Looks up the price of a model. A host can back this with its own catalog. */
export interface PricingResolver {
  resolve(model: string): Promise<ModelPrice | undefined>;
}

/**
 * Built in price list. Prices change; a host that bills from the usage log should
 * supply its own resolver or override entries with `StaticPricing`.
 */
export const DEFAULT_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-fable-5-2': { inputPer1M: '8', outputPer1M: '40' },
  'claude-opus-5-5': { inputPer1M: '4', outputPer1M: '20' },
  'claude-opus-5': { inputPer1M: '5', outputPer1M: '25' },
  'claude-opus-4-8': { inputPer1M: '5', outputPer1M: '25' },
  'claude-sonnet-5-5': { inputPer1M: '2', outputPer1M: '10' },
  'claude-sonnet-5': { inputPer1M: '2', outputPer1M: '10' },
  'claude-sonnet-4-6': { inputPer1M: '3', outputPer1M: '15' },
  'claude-haiku-5-5': { inputPer1M: '0.10', outputPer1M: '0.50' },
  'claude-haiku-4-5': { inputPer1M: '1', outputPer1M: '5' },
  'gpt-4o': { inputPer1M: '2.5', outputPer1M: '10' },
  'gpt-4o-mini': { inputPer1M: '0.15', outputPer1M: '0.6' },
  'gemini-2.0-flash': { inputPer1M: '0.075', outputPer1M: '0.3' },
};

export class StaticPricing implements PricingResolver {
  private readonly prices: Record<string, ModelPrice>;

  constructor(overrides: Record<string, ModelPrice> = {}) {
    this.prices = { ...DEFAULT_PRICES, ...overrides };
  }

  async resolve(model: string): Promise<ModelPrice | undefined> {
    return this.prices[model];
  }
}

/**
 * Cost of one call in USD as a decimal string. Rounded up to the next nano-dollar so a
 * cap is never undercounted.
 */
export function computeCost(price: ModelPrice, usage: TokenUsage): string {
  const inputNano = parseNano(price.inputPer1M) * BigInt(usage.inputTokens);
  const outputNano = parseNano(price.outputPer1M) * BigInt(usage.outputTokens);
  const million = 1_000_000n;
  const total = inputNano + outputNano;
  return formatNano((total + million - 1n) / million);
}
