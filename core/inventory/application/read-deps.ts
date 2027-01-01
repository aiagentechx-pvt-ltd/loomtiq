import type { z } from 'zod';
import type { AppDatabase } from '@loomtiq/db';
import type { StockStateLabel } from '@loomtiq/contracts';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { HoldReasonsPack } from '../domain/hold-reasons-pack';
import type { PlaceZonesPack } from '../domain/place-zone';
import type { StockHealthRules } from '../domain/stock-age';
import type { StockStateRule } from '../domain/stock-state';
import type { ReadShelfLifeRules } from './ports';

/** User id to display name, for the ids asked. An unknown id is absent. */
type ReadPersonNames = (
  tx: AppDatabase,
  userIds: readonly string[],
) => Promise<ReadonlyMap<string, string>>;

/** Who is reading: reads see the branches of the caller's scope. */
export interface InventoryReader {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  /** The host's user directory. The movement reads name the poster through it. */
  readonly personNames: ReadPersonNames;
}

/** What inventory reads need from the host and from unit codes. */
export interface InventoryReadPorts {
  /** Unit id to unit code, for the ids asked. An unknown id is absent. */
  readonly unitCodes: (
    tx: AppDatabase,
    unitIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  /**
   * Pack labels (already resolved to text) and rules. The host reads the pack;
   * inventory never opens pack files.
   */
  readonly stockStates: () => {
    readonly labels: readonly StockStateLabel[];
    readonly rules: readonly StockStateRule[];
  };
  /**
   * The place zones of the edition's pack. Absent: no zone is known, so a put-away suggestion
   * ignores zones, as the put-away and transfer posting does.
   */
  readonly placeZones?: () => PlaceZonesPack;
  /** Each zone's name in English by zone key, resolved by the host once at start like the stock-state labels. */
  readonly placeZoneLabels?: () => Readonly<Record<string, string>>;
  /** The reasons in the edition's pack for putting stock on hold. Absent: the list is empty. */
  readonly holdReasons?: () => HoldReasonsPack;
  /** Each hold reason's words in English by its code, resolved by the host from the pack's words. */
  readonly holdReasonLabels?: () => Readonly<Record<string, string>>;
  /**
   * The age bands, the limit for old stock and the idle days of the edition's pack, in English.
   * Absent: stock has no bands, and all of it counts as idle unless days are asked for.
   */
  readonly stockHealth?: () => StockHealthRules;
  /** Absent: a dispatch needs no life beyond today. */
  readonly shelfLifeRules?: ReadShelfLifeRules;
}

export function readInScope<Result>(
  reader: InventoryReader,
  run: (tx: AppDatabase) => Promise<Result>,
): Promise<Result> {
  return withScopedTransaction(reader.db, reader.auth, reader.resolver, run);
}

/** A query that does not fit its schema is WRITE-001 with the fields, never a server error. */
export function parseQuery<Schema extends z.ZodType>(
  schema: Schema,
  query: unknown,
): z.output<Schema> {
  const parsed = schema.safeParse(query);
  if (parsed.success) {
    return parsed.data;
  }
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: fieldsFromIssues(parsed.error.issues),
  });
}
