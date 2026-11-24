import type {
  AccountGroupType,
  ClassificationNature,
  GroupClassification,
  PartyType,
} from '@loomtiq/contracts';

/*
 * The code schemes as pure rules. Nothing here reads a database or a country.
 * Serials are allocated by `@loomtiq/numbering`; these rules say how a code is shaped and
 * whether a code is valid.
 */

/** The first digit of a group number. */
export const classificationNatureOf: Readonly<Record<GroupClassification, ClassificationNature>> = {
  '1': 'income',
  '2': 'expense',
  '3': 'liability',
  '4': 'asset',
};

/** Each group type and the classification it belongs to. */
export const groupTypeClassification: Readonly<Record<AccountGroupType, GroupClassification>> = {
  DI: '1',
  II: '1',
  DE: '2',
  IE: '2',
  LG: '3',
  AG: '4',
};

const GROUP_NUMBER = /^[1-4][0-9]{6}$/;

/** Seven digits, the first one 1 to 4. */
export function isGroupNumber(value: string): boolean {
  return GROUP_NUMBER.test(value);
}

export function classificationOfNumber(number: string): GroupClassification | null {
  return isGroupNumber(number) ? (number.charAt(0) as GroupClassification) : null;
}

/** A group's type must belong to the classification its number starts with. */
export function groupTypeFits(
  type: AccountGroupType,
  classification: GroupClassification,
): boolean {
  return groupTypeClassification[type] === classification;
}

/** The leading digits of a group number, with the padding zeros taken off (`2100000` is `21`). */
export function groupPrefix(number: string): string {
  return number.replace(/0+$/, '') || number.charAt(0);
}

/** A child number starts with its parent's leading digits and is not the parent's own number. */
export function sitsUnder(parentNumber: string, childNumber: string): boolean {
  return childNumber !== parentNumber && childNumber.startsWith(groupPrefix(parentNumber));
}

/** Leading digits of each level below a classification: `2100000` (2), `2101000` (4), `2101010` (6), `2101011` (7). */
const LEVEL_DIGITS = [2, 4, 6, 7] as const;

/**
 * The next free group number under a parent (or under a classification when there is no
 * parent), for the "Next free number" hint. A level adds digits: 2100000, then 2101000, 2101100.
 * `null` when the level is full or the parent is already at the last level.
 */
export function suggestNextGroupNumber(
  classification: GroupClassification,
  parentNumber: string | null,
  taken: readonly string[],
): string | null {
  const prefix = parentNumber === null ? classification : groupPrefix(parentNumber);
  const digits = LEVEL_DIGITS.find((level) => level > prefix.length);
  if (digits === undefined) {
    return null;
  }
  const step = 10 ** (7 - digits);
  const used = new Set(taken);
  const level = taken
    .filter((number) => number.startsWith(prefix) && groupPrefix(number).length <= digits)
    .map(Number);
  let candidate = (level.length > 0 ? Math.max(...level) : Number(prefix.padEnd(7, '0'))) + step;
  while (used.has(String(candidate)) && String(candidate).startsWith(prefix)) {
    candidate += step;
  }
  const text = String(candidate);
  return text.length === 7 && text.startsWith(prefix) ? text : null;
}

/* Ledgers */

export const ledgerCodeLength = { general: 10, control: 9 } as const;

/** Digits of the serial that follows the group number in a ledger code. */
export const ledgerSerialWidth = { general: 3, control: 2 } as const;

/** Ten digits. Its first digit follows the classification: 1 Income to 4 Asset. */
export function isGeneralLedgerCode(code: string): boolean {
  return /^[1-4][0-9]{9}$/.test(code);
}

/** Nine digits. */
export function isControlAccountCode(code: string): boolean {
  return /^[1-4][0-9]{8}$/.test(code);
}

export function ledgerClassification(code: string): GroupClassification | null {
  return /^[1-4]/.test(code) ? (code.charAt(0) as GroupClassification) : null;
}

/* Sub-ledgers */

/** A letter and six digits. These are the parties stored in R1. */
export const partyCodePrefix: Readonly<Record<PartyType, string>> = {
  creditor: 'C',
  debtor: 'D',
  associate: 'A',
};

export const partySerialWidth = 6;

export function isPartyCode(type: PartyType, code: string): boolean {
  return new RegExp(`^${partyCodePrefix[type]}[0-9]{6}$`).test(code);
}

const SIX_DIGITS = /^[0-9]{6}$/;

/** `J`, the region zone code, and five digits. Defined; no route stores job workers yet. */
export function jobWorkerCode(regionZoneCode: string, serial: number): string {
  if (!/^[A-Z0-9]{1,4}$/.test(regionZoneCode)) {
    throw new RangeError('A region zone code is one to four capital letters or digits.');
  }
  if (!Number.isInteger(serial) || serial < 1 || serial > 99_999) {
    throw new RangeError('A job-worker serial is 1 to 99999.');
  }
  return `J${regionZoneCode}${String(serial).padStart(5, '0')}`;
}

export function isJobWorkerCode(code: string): boolean {
  return /^J[A-Z0-9]{1,4}[0-9]{5}$/.test(code);
}

/** The company code and the employee code, six digits together. */
export function employeeSubLedgerCode(companyCode: string, employeeCode: string): string {
  const code = `${companyCode}${employeeCode}`;
  if (!SIX_DIGITS.test(code)) {
    throw new RangeError(
      'An employee sub-ledger code is six digits: company code and employee code.',
    );
  }
  return code;
}

/** `EE` and the employee code, as in `EE000001`. */
export function expenseAdvanceCode(employeeCode: string): string {
  return advanceCode('EE', employeeCode);
}

/** `EP` and the employee code, as in `EP000001`. */
export function personalAdvanceCode(employeeCode: string): string {
  return advanceCode('EP', employeeCode);
}

function advanceCode(prefix: 'EE' | 'EP', employeeCode: string): string {
  if (!SIX_DIGITS.test(employeeCode)) {
    throw new RangeError('An advance code needs a six-digit employee code.');
  }
  return `${prefix}${employeeCode}`;
}

/**
 * `G` and the branch code, as in `G1001`. The requirements text says "GC+Branchcode" but
 * its example, and "5 digits", describe `G` and a four-digit branch code. We follow the example.
 */
export function groupCompanyCode(branchCode: string): string {
  if (!/^[0-9]{4}$/.test(branchCode)) {
    throw new RangeError('A group company code is G and a four-digit branch code.');
  }
  return `G${branchCode}`;
}

/* Who may be chosen where */

export const vendorPartyTypes: readonly PartyType[] = ['creditor', 'associate'];
export const customerPartyTypes: readonly PartyType[] = ['debtor'];
export const propertyOwnerPartyTypes: readonly PartyType[] = ['creditor', 'associate'];

/** Classifications a party's control account may sit under: a creditor Liability, a debtor Asset. */
export const partyControlClassifications: Readonly<
  Record<PartyType, readonly GroupClassification[]>
> = {
  creditor: ['3'],
  debtor: ['4'],
  associate: ['3', '4'],
};
