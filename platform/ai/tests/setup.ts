// No test may reach a real network endpoint. Adapters take an injected fetch; anything
// that falls through to the global fetch fails loudly.
globalThis.fetch = (() => {
  throw new Error('Real network access is not allowed in tests');
}) as typeof fetch;
