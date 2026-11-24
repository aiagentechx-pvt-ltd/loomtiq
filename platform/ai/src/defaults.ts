/**
 * Default model ids. The default family is Claude (technical plan D23). A tenant route
 * names its own models; these are the values a host should use when it creates a route
 * and the user has not picked one.
 */
export const DEFAULT_MODELS = {
  /** Default for reasoning heavy features. */
  anthropic: 'claude-opus-5-5',
  /** Cheaper Claude for high volume or simple features such as classification. */
  anthropicFast: 'claude-haiku-5-5',
  /** Middle tier Claude. */
  anthropicBalanced: 'claude-sonnet-5-5',
} as const;
