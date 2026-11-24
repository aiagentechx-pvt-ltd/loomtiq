import type { ChannelProvider, ProviderRequest, ProviderResult } from '../ports';

/** Test double. Records every request and fails on demand with queued errors. */
export class FakeProvider implements ChannelProvider {
  readonly requests: ProviderRequest[] = [];
  private readonly failures: Error[] = [];
  private counter = 0;

  /** Makes the next calls throw these errors, one per call, then succeed. */
  failNext(...errors: Error[]): this {
    this.failures.push(...errors);
    return this;
  }

  async send(request: ProviderRequest): Promise<ProviderResult> {
    this.requests.push(request);
    const failure = this.failures.shift();
    if (failure) throw failure;
    return { providerMessageId: `fake-${++this.counter}` };
  }
}
