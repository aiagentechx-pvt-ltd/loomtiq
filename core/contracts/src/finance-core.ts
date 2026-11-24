import { z } from 'zod';

/** Finance core: account groups, ledgers and parties. */

export const financeCoreLimits = {
  name: 200,
  search: 200,
  pageSize: 200,
} as const;

/** The first digit of a group number. */
export const groupClassifications = ['1', '2', '3', '4'] as const;
export type GroupClassification = (typeof groupClassifications)[number];

export const classificationNatures = ['income', 'expense', 'liability', 'asset'] as const;
export type ClassificationNature = (typeof classificationNatures)[number];

/** The types an account group can have. */
export const accountGroupTypes = ['DI', 'II', 'DE', 'IE', 'LG', 'AG'] as const;
export type AccountGroupType = (typeof accountGroupTypes)[number];

export const ledgerKinds = ['general', 'control'] as const;
export type LedgerKind = (typeof ledgerKinds)[number];

/** Parties stored in R1. Job-worker and employee sub-ledgers are rules only. */
export const partyTypes = ['creditor', 'debtor', 'associate'] as const;
export type PartyType = (typeof partyTypes)[number];

export const partyRoles = ['vendor', 'customer', 'property-owner'] as const;
export type PartyRole = (typeof partyRoles)[number];

export const financeMessages = {
  nameRequired: 'Name is required.',
  alreadyExists: 'Already exists',
  numberFormat: 'A group number has seven digits and starts with 1, 2, 3 or 4.',
  groupTypeMismatch: 'This group type does not belong under that classification.',
  parentNotFound: 'The parent group was not found in that company.',
  parentInactive: 'The parent group is inactive. Choose an active group.',
  notUnderParent: 'The number must start with the parent group number and differ from it.',
  groupNotFound: 'The group was not found in that company.',
  groupInactive: 'The group is inactive. Choose an active group.',
  noFreeSerial: 'This group has no free ledger numbers left.',
  controlAccountNotFound: 'Choose an active control account of that company.',
  controlAccountClass:
    'A creditor sits under a Liability control account and a debtor under an Asset one.',
  groupInactiveForActivate: 'The group is inactive. Make it active first.',
  controlInactiveForActivate: 'The control account is inactive. Make it active first.',
  companyOutOfScope: 'That company is outside your scope.',
  filterValue: 'One of the values is not allowed.',
  roleAndType: 'Send either role or partyType, not both.',
} as const;

const name = z
  .string()
  .max(financeCoreLimits.name, `Name must be at most ${financeCoreLimits.name} characters.`)
  .refine((value) => value.trim().length > 0, financeMessages.nameRequired)
  .transform((value) => value.trim());

const version = z.number().int('Version must be a whole number.').positive('Version is required.');

/** A comma-separated filter such as `DE,IE`. Every value must be one of `allowed`. */
function listOf<const T extends readonly [string, ...string[]]>(allowed: T) {
  return z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== ''),
    )
    .pipe(z.array(z.enum(allowed)).min(1, financeMessages.filterValue));
}

const pageQuery = {
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(financeCoreLimits.pageSize).optional().default(50),
  search: z.string().max(financeCoreLimits.search).optional().default(''),
};

const statusFilter = z.enum(['all', 'active', 'inactive']).optional().default('all');

function pageOf<T extends z.ZodType>(row: T) {
  return z.object({
    rows: z.array(row),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
  });
}

/* Group types */

export const accountGroupTypesSchema = z.object({
  classifications: z.array(
    z.object({ digit: z.enum(groupClassifications), nature: z.enum(classificationNatures) }),
  ),
  types: z.array(
    z.object({ code: z.enum(accountGroupTypes), classification: z.enum(groupClassifications) }),
  ),
});
export type AccountGroupTypesData = z.infer<typeof accountGroupTypesSchema>;

/* Account groups */

export const createAccountGroupSchema = z.object({
  number: z.string().regex(/^[1-4][0-9]{6}$/, financeMessages.numberFormat),
  name,
  groupType: z.enum(accountGroupTypes),
  parentId: z.uuid().nullable(),
});
export type CreateAccountGroupInput = z.infer<typeof createAccountGroupSchema>;

export const updateAccountGroupSchema = z.object({ name, version });
export type UpdateAccountGroupInput = z.infer<typeof updateAccountGroupSchema>;

export const setFinanceStatusSchema = z.object({ active: z.boolean(), version });
export type SetFinanceStatusInput = z.infer<typeof setFinanceStatusSchema>;

export const accountGroupListQuerySchema = z.object({
  ...pageQuery,
  status: statusFilter,
  companyId: z.uuid().optional(),
  classification: listOf(groupClassifications).optional(),
  groupType: listOf(accountGroupTypes).optional(),
  /** A group id, or `none` for the top level under a classification. */
  parentId: z.union([z.literal('none'), z.uuid()]).optional(),
});
export type AccountGroupListQuery = z.infer<typeof accountGroupListQuerySchema>;

export const nextGroupNumberQuerySchema = z.object({
  companyId: z.uuid(),
  classification: z.enum(groupClassifications),
  parentId: z.uuid().optional(),
});
export type NextGroupNumberQuery = z.infer<typeof nextGroupNumberQuerySchema>;

export const nextGroupNumberSchema = z.object({ number: z.string().nullable() });
export type NextGroupNumberData = z.infer<typeof nextGroupNumberSchema>;

export const accountGroupSchema = z.object({
  id: z.uuid(),
  companyId: z.uuid(),
  number: z.string(),
  name: z.string(),
  classification: z.enum(groupClassifications),
  groupType: z.enum(accountGroupTypes),
  parentId: z.uuid().nullable(),
  active: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AccountGroupData = z.infer<typeof accountGroupSchema>;

export const accountGroupListSchema = pageOf(accountGroupSchema);
export type AccountGroupListData = z.infer<typeof accountGroupListSchema>;

/* Ledgers */

export const createLedgerSchema = z.object({
  kind: z.enum(ledgerKinds),
  groupId: z.uuid('Choose a group.'),
  name,
});
export type CreateLedgerInput = z.infer<typeof createLedgerSchema>;

export const updateLedgerSchema = z.object({ name, version });
export type UpdateLedgerInput = z.infer<typeof updateLedgerSchema>;

export const ledgerListQuerySchema = z.object({
  ...pageQuery,
  status: statusFilter,
  companyId: z.uuid().optional(),
  kind: z.enum(ledgerKinds).optional(),
  groupId: z.uuid().optional(),
  groupType: listOf(accountGroupTypes).optional(),
  classification: listOf(groupClassifications).optional(),
});
export type LedgerListQuery = z.infer<typeof ledgerListQuerySchema>;

export const ledgerSchema = z.object({
  id: z.uuid(),
  companyId: z.uuid(),
  kind: z.enum(ledgerKinds),
  code: z.string(),
  name: z.string(),
  groupId: z.uuid(),
  groupNumber: z.string(),
  groupName: z.string(),
  groupType: z.enum(accountGroupTypes),
  classification: z.enum(groupClassifications),
  active: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LedgerData = z.infer<typeof ledgerSchema>;

export const ledgerListSchema = pageOf(ledgerSchema);
export type LedgerListData = z.infer<typeof ledgerListSchema>;

/* Parties */

export const createPartySchema = z.object({
  partyType: z.enum(partyTypes),
  controlAccountId: z.uuid('Choose a control account.'),
  name,
});
export type CreatePartyInput = z.infer<typeof createPartySchema>;

export const updatePartySchema = z.object({ name, version });
export type UpdatePartyInput = z.infer<typeof updatePartySchema>;

export const partyListQuerySchema = z.object({
  ...pageQuery,
  status: statusFilter,
  companyId: z.uuid().optional(),
  partyType: listOf(partyTypes).optional(),
  controlAccountId: z.uuid().optional(),
});
export type PartyListQuery = z.infer<typeof partyListQuerySchema>;

export const partySchema = z.object({
  id: z.uuid(),
  companyId: z.uuid(),
  partyType: z.enum(partyTypes),
  code: z.string(),
  name: z.string(),
  controlAccountId: z.uuid(),
  controlAccountCode: z.string(),
  controlAccountName: z.string(),
  active: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PartyData = z.infer<typeof partySchema>;

export const partyListSchema = pageOf(partySchema);
export type PartyListData = z.infer<typeof partyListSchema>;

/* Lookups: active rows only, for other screens. */

export const ledgerLookupQuerySchema = z.object({
  ...pageQuery,
  companyId: z.uuid().optional(),
  kind: z.enum(ledgerKinds).optional().default('general'),
  groupId: z.uuid().optional(),
  groupType: listOf(accountGroupTypes).optional(),
  classification: listOf(groupClassifications).optional(),
});
export type LedgerLookupQuery = z.infer<typeof ledgerLookupQuerySchema>;

export const ledgerLookupSchema = pageOf(
  z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    kind: z.enum(ledgerKinds),
    groupType: z.enum(accountGroupTypes),
    classification: z.enum(groupClassifications),
  }),
);
export type LedgerLookupData = z.infer<typeof ledgerLookupSchema>;

export const partyLookupQuerySchema = z
  .object({
    ...pageQuery,
    companyId: z.uuid().optional(),
    partyType: listOf(partyTypes).optional(),
    role: z.enum(partyRoles).optional(),
  })
  .refine((query) => !(query.partyType && query.role), {
    message: financeMessages.roleAndType,
    path: ['role'],
  });
export type PartyLookupQuery = z.infer<typeof partyLookupQuerySchema>;

export const partyLookupSchema = pageOf(
  z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    partyType: z.enum(partyTypes),
  }),
);
export type PartyLookupData = z.infer<typeof partyLookupSchema>;
