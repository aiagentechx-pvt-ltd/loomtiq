import type { AppDatabase } from '@loomtiq/db';
import type { SupplierDirectory, SupplierParty } from '@loomtiq/access';
import { readPartiesByCodes, readPartiesByIds } from '@loomtiq/master-data';

/** What the directory needs of a party row; master data's reads return it. */
interface PartyRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly role: string;
  readonly active: boolean;
}

interface PartyReads {
  byIds(tx: AppDatabase, ids: readonly string[]): Promise<readonly PartyRow[]>;
  byCodes(tx: AppDatabase, codes: readonly string[]): Promise<readonly PartyRow[]>;
}

const masterDataReads: PartyReads = { byIds: readPartiesByIds, byCodes: readPartiesByCodes };

function asSupplier(party: PartyRow | undefined): SupplierParty | null {
  if (party?.role !== 'supplier') {
    return null;
  }
  return { id: party.id, code: party.code, name: party.name, active: party.active };
}

/** Access finds a supplier user's supplier here, over master data's party reads. The role `supplier` only. */
export function supplierDirectory(reads: PartyReads = masterDataReads): SupplierDirectory {
  return {
    supplierOf: async (tx, partyId) => asSupplier((await reads.byIds(tx, [partyId]))[0]),
    supplierByCode: async (tx, code) => asSupplier((await reads.byCodes(tx, [code]))[0]),
  };
}
