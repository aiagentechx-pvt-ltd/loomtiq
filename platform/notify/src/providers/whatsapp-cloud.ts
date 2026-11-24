import { ProviderError, type ChannelProvider, type ProviderRequest, type ProviderResult } from '../ports';

export interface WhatsAppCloudConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion?: string;
  baseUrl?: string;
  /** Defaults to the global `fetch`. Tests pass a fake. */
  fetch?: typeof fetch;
}

/**
 * WhatsApp Business Cloud API over plain HTTP. A request with a `providerTemplateId`
 * is sent as a pre-approved template message with positional parameters; any other
 * request is sent as free text, which the platform only delivers inside its
 * customer-service window. The API has no idempotency key, so de-duplication relies
 * on the sender's idempotency store.
 */
export class WhatsAppCloudProvider implements ChannelProvider {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: WhatsAppCloudConfig) {
    this.fetchFn = config.fetch ?? fetch;
  }

  async send(request: ProviderRequest): Promise<ProviderResult> {
    const base = this.config.baseUrl ?? 'https://graph.facebook.com';
    const url = `${base}/${this.config.apiVersion ?? 'v20.0'}/${this.config.phoneNumberId}/messages`;
    const to = request.to.replace(/^\+/, '');

    const payload = request.providerTemplateId
      ? {
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: request.providerTemplateId,
            language: { code: request.language },
            components: request.templateParameters?.length
              ? [{ type: 'body', parameters: request.templateParameters.map((text) => ({ type: 'text', text })) }]
              : undefined,
          },
        }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: request.body } };

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.config.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new ProviderError('WhatsApp request could not be completed', 'transient');
    }

    if (!response.ok) throw classify(response);
    const json = (await response.json().catch(() => ({}))) as { messages?: Array<{ id?: string }> };
    return { providerMessageId: json.messages?.[0]?.id };
  }
}

function classify(response: Response): ProviderError {
  const message = `WhatsApp API answered with status ${response.status}`;
  if (response.status === 429) {
    const seconds = Number(response.headers.get('retry-after'));
    return new ProviderError(message, 'rate_limited', Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined);
  }
  if (response.status >= 500 || response.status === 408) return new ProviderError(message, 'transient');
  return new ProviderError(message, 'permanent');
}
