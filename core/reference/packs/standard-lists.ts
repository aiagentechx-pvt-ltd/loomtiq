/**
 * The standard global-master lists. They are not
 * country data, so they are not in a country pack. Fixed choices such as Own/Lease/Rental are
 * enums in their own contracts, and tax codes are data for a country pack.
 */
export interface StandardListValue {
  readonly code: string;
  readonly name: string;
  readonly sequence: number;
  /** The old GRP letter. It is not derivable from the code (EG is C, PG is B, RG is L). */
  readonly groupCode?: string;
  readonly remarks?: string;
}

export interface StandardList {
  readonly code: string;
  readonly name: string;
  readonly requiresGroup: boolean;
  readonly values: readonly StandardListValue[];
}

export const standardLists: readonly StandardList[] = [
  {
    code: 'GTM',
    name: 'Warehouse type',
    requiresGroup: true,
    values: [
      { code: 'MG', name: 'Main warehouse', sequence: 1, groupCode: 'M' },
      { code: 'SG', name: 'Sub warehouse', sequence: 2, groupCode: 'S' },
      { code: 'EG', name: 'Cool room', sequence: 4, groupCode: 'C' },
      { code: 'IG', name: 'Drying machine', sequence: 5, groupCode: 'I' },
      { code: 'HG', name: 'Pressing machine', sequence: 6, groupCode: 'H' },
      { code: 'PG', name: 'Staging warehouse', sequence: 7, groupCode: 'B' },
      { code: 'GG', name: 'Finishing warehouse', sequence: 8, groupCode: 'G' },
      { code: 'RG', name: 'Packing warehouse', sequence: 8, groupCode: 'L' },
      { code: 'WG', name: 'Rejects warehouse', sequence: 10, groupCode: 'W' },
      { code: 'VG', name: 'Vehicle warehouse', sequence: 12, groupCode: 'V' },
    ],
  },
  // Product nature (item master). It has no standard values: the tenant adds its own.
  { code: 'PDN', name: 'Product nature', requiresGroup: false, values: [] },
];
