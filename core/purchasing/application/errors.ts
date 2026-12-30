import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  type closeRestErrors,
  documentNumberErrors,
  entryDecimalsErrors,
  gatePassErrors,
  orderImportErrors,
  type packageIssueErrors,
  packageWeightErrors,
  packingListErrors,
  purchasingCommandErrors,
  receivedUnitErrors,
  shelfLifeErrors,
  type supplierClaimErrors,
  supplierPortalErrors,
  trackingErrors,
} from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { ResolvedScope } from '@loomtiq/tenancy';

/** A business refusal, shown against one field. */
export function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

type PurchasingCommandError =
  | (typeof purchasingCommandErrors)[keyof typeof purchasingCommandErrors]
  | (typeof orderImportErrors)[keyof typeof orderImportErrors]
  | (typeof packingListErrors)[keyof typeof packingListErrors]
  | (typeof packageWeightErrors)[keyof typeof packageWeightErrors]
  | (typeof packageIssueErrors)[keyof typeof packageIssueErrors]
  | (typeof gatePassErrors)[keyof typeof gatePassErrors]
  | (typeof receivedUnitErrors)[keyof typeof receivedUnitErrors]
  | (typeof entryDecimalsErrors)[keyof typeof entryDecimalsErrors]
  | (typeof closeRestErrors)[keyof typeof closeRestErrors]
  | (typeof supplierClaimErrors)[keyof typeof supplierClaimErrors]
  | (typeof documentNumberErrors)[keyof typeof documentNumberErrors]
  | (typeof supplierPortalErrors)['supplierNotYours' | 'notASupplierUser']
  | (typeof trackingErrors)[
      | 'lotRequired'
      | 'lotMismatch'
      | 'expiryRequired'
      | 'manufactureDateAfterToday'
      | 'attributeRequired']
  | (typeof shelfLifeErrors)['receiptLifeTooShort'];

/** Union of every `purchasingCommandErrors[*].code`. */
export type PurchasingRefusalCode = PurchasingCommandError['code'];

/** One field a coded refusal names, with the value that broke the rule. */
export type RefusalDetail =
  | { readonly field: string; readonly detail?: string; readonly message?: never }
  /** The whole text, where another module already worded it. */
  | { readonly field: string; readonly message: string; readonly detail?: never };

/**
 * A coded purchasing refusal: still `WRITE-001` with the contract message on each field, plus the
 * contract code so the HTTP filter maps by code, never by English.
 */
export class PurchasingRefusal extends WriteError {
  readonly refusalCode: PurchasingRefusalCode;
  readonly contractMessage: string;

  constructor(error: PurchasingCommandError, details: readonly RefusalDetail[]) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: details.map(({ field, detail, message }) => ({
        field,
        message: message ?? (detail === undefined ? error.message : `${error.message} (${detail})`),
      })),
    });
    this.name = 'PurchasingRefusal';
    this.refusalCode = error.code;
    this.contractMessage = error.message;
  }
}

/** A coded refusal from `purchasingCommandErrors`; carries `refusalCode` for the filter. */
export function refuseWith(error: PurchasingCommandError, field: string, detail?: string): never {
  throw new PurchasingRefusal(error, [{ field, detail }]);
}

export function notFound(what: string, id: string): WriteError {
  return new WriteError(WriteErrorCode.notFound, `${what} ${id} was not found.`);
}

/** The version the client read is not the stored one. */
export function versionConflict(
  current: { version: number; updatedAt: Date; updatedBy: string },
  changedByName = current.updatedBy,
): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: changedByName },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}

/** The command's branch is the principal's active branch; it must be one the principal may use. */
export function assertBranchInScope(scope: ResolvedScope, branchId: string): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      `Branch ${branchId} is not in your scope.`,
    );
  }
}
