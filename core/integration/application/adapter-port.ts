import type {
  AdapterCapabilities,
  AdapterSettingField,
  ConnectionTest,
  ErrorClass,
  externalReferenceSchema,
  OutboundRecord,
} from '@loomtiq/contracts';
import type { z } from 'zod';

/** Where an adapter works: one connection of one tenant. */
export interface AdapterTarget {
  readonly tenantId: string;
  readonly connectionId: string;
  readonly settings: Readonly<Record<string, string>>;
  /** While true, nothing may reach the real target. */
  readonly sandbox: boolean;
}

/** What the external system answered. The dispatcher adds the mapping version and the sandbox mark. */
export type AdapterReference = Omit<
  z.infer<typeof externalReferenceSchema>,
  'unitMappingsVersion' | 'sandbox'
>;

/** One record on its way out. */
export interface OutboundDocument {
  /** Written into the external document, so the document can be found by it. */
  readonly reference: string;
  readonly record: OutboundRecord;
  /** The document a reversal undoes. Null for any other record. */
  readonly original: {
    readonly reference: string;
    readonly externalReference: AdapterReference;
  } | null;
}

export type SendResult =
  | { readonly kind: 'sent'; readonly externalReference: AdapterReference }
  | {
      readonly kind: 'failed';
      /** `unknown_outcome` when the document may have arrived. Any other class says that it did not. */
      readonly errorClass: ErrorClass;
      readonly message: string;
      /** The wait the external system asked for. */
      readonly retryAfterSeconds: number | null;
    };

export type FindResult =
  | { readonly kind: 'found'; readonly externalReference: AdapterReference }
  | { readonly kind: 'absent' }
  | { readonly kind: 'cannot_tell' };

/** One setting that does not fit, by its key. The message is shown to the person who set it. */
export interface SettingProblem {
  readonly key: string;
  readonly message: string;
}

/**
 * The code that talks to one kind of external system. An adapter module implements it and the host
 * installs it. A call with a signal never runs inside a database transaction. The signal is aborted at
 * the time limit, and the caller stops waiting then, whether or not the adapter does.
 */
export interface IntegrationAdapter {
  readonly key: string;
  readonly labelKey: string;
  readonly capabilities: AdapterCapabilities;
  readonly settingFields: readonly AdapterSettingField[];
  /**
   * Empty when every setting fits. It runs inside the write transaction, so it only looks at the
   * values: no disk and no network.
   */
  readonly checkSettings: (settings: Readonly<Record<string, string>>) => readonly SettingProblem[];
  /** Tries the target and leaves nothing there. The person sees the message of an error it throws. */
  readonly test: (target: AdapterTarget, signal: AbortSignal) => Promise<ConnectionTest['steps']>;
  /** Also sends a reversal: the document then names its original. */
  readonly send: (
    target: AdapterTarget,
    document: OutboundDocument,
    signal: AbortSignal,
  ) => Promise<SendResult>;
  readonly findByReference: (
    target: AdapterTarget,
    document: OutboundDocument,
    signal: AbortSignal,
  ) => Promise<FindResult>;
}
