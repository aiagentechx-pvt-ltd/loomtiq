import { withScopedTransaction } from '@loomtiq/tenancy';
import {
  ledgerLookupQuerySchema,
  ledgerLookupSchema,
  partyLookupQuerySchema,
  partyLookupSchema,
  type LedgerLookupData,
  type PartyLookupData,
  type PartyRole,
  type PartyType,
} from '@loomtiq/contracts';
import {
  customerPartyTypes,
  propertyOwnerPartyTypes,
  vendorPartyTypes,
} from '../domain/code-rules';
import { listLedgers, listParties } from '../infra/repository';
import { pageOf, parseQuery, type FinanceCaller } from './shared';

const typesOfRole: Readonly<Record<PartyRole, readonly PartyType[]>> = {
  vendor: vendorPartyTypes,
  customer: customerPartyTypes,
  'property-owner': propertyOwnerPartyTypes,
};

/**
 * Ledgers to pick from: active only, in the caller's scope, filtered and paged in SQL. Only a
 * signed-in caller is needed; a warehouse or item type screen does not hold finance keys.
 */
export async function lookupLedgers(
  caller: FinanceCaller,
  query: unknown,
): Promise<LedgerLookupData> {
  const parsed = parseQuery(ledgerLookupQuerySchema, query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { rows, total } = await listLedgers(tx, { ...parsed, status: 'active' }, pageOf(parsed));
    return ledgerLookupSchema.parse({
      rows: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        kind: row.kind,
        groupType: row.groupType,
        classification: row.classification,
      })),
      total,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
  });
}

/**
 * Parties to pick from, by type or by role (a vendor and a property owner are a creditor or an
 * associate; a customer is a debtor). Active only.
 */
export async function lookupParties(
  caller: FinanceCaller,
  query: unknown,
): Promise<PartyLookupData> {
  const parsed = parseQuery(partyLookupQuerySchema, query);
  const partyType = parsed.role ? [...typesOfRole[parsed.role]] : parsed.partyType;
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { rows, total } = await listParties(
      tx,
      {
        status: 'active',
        search: parsed.search,
        ...(parsed.companyId ? { companyId: parsed.companyId } : {}),
        ...(partyType ? { partyType } : {}),
      },
      pageOf(parsed),
    );
    return partyLookupSchema.parse({
      rows: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        partyType: row.partyType,
      })),
      total,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
  });
}
