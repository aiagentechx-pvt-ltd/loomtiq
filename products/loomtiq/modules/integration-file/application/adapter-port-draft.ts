// Temporary until #494 exports these from @loomtiq/integration. Never committed.
import type {
  AdapterCapabilities,
  AdapterSettingField,
  ConnectionTest,
  ErrorClass,
  ExternalReference,
  OutboundRecord,
} from '@loomtiq/contracts';
export type SentReference = Omit<ExternalReference, 'unitMappingsVersion' | 'sandbox'>;
export interface AdapterTarget {
  readonly tenantId: string;
  readonly connectionId: string;
  readonly settings: Readonly<Record<string, string>>;
  readonly sandbox: boolean;
}
export interface OutboundDocument {
  readonly reference: string;
  readonly record: OutboundRecord;
  readonly original: {
    readonly reference: string;
    readonly externalReference: SentReference;
  } | null;
}
export type SendResult =
  | { readonly kind: 'sent'; readonly externalReference: SentReference }
  | {
      readonly kind: 'failed';
      readonly errorClass: ErrorClass;
      readonly message: string;
      readonly retryAfterSeconds: number | null;
    };
export type LookUpResult =
  | { readonly kind: 'found'; readonly externalReference: SentReference }
  | { readonly kind: 'absent' }
  | { readonly kind: 'cannot_tell' };
export interface IntegrationAdapter {
  readonly key: string;
  readonly labelKey: string;
  readonly capabilities: AdapterCapabilities;
  readonly settingFields: readonly AdapterSettingField[];
  checkSettings(
    settings: Readonly<Record<string, string>>,
  ): readonly { key: string; message: string }[];
  test(target: AdapterTarget): Promise<ConnectionTest['steps']>;
  send(target: AdapterTarget, document: OutboundDocument, signal: AbortSignal): Promise<SendResult>;
  findByReference(target: AdapterTarget, document: OutboundDocument): Promise<LookUpResult>;
}
