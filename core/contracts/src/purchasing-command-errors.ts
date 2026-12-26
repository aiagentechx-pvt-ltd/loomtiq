import { inventoryCommandErrors } from './inventory-commands';

/** The codes these commands add to the write envelope. The transport for them is a separate change. */
export const purchasingCommandErrors = {
  idempotencyConflict: inventoryCommandErrors.idempotencyConflict,
  supplierInactive: {
    code: 'supplier_inactive',
    message: 'The supplier is inactive. Choose an active one.',
  },
  purchaseOrderNotOpen: {
    code: 'purchase_order_not_open',
    message: 'The purchase order is not open.',
  },
  purchaseOrderLineClosed: {
    code: 'purchase_order_line_closed',
    message: 'The purchase order line is closed.',
  },
  unitNotAllowed: {
    code: 'unit_not_allowed',
    message: 'This unit cannot be used for this item.',
  },
  expectedReceiptVoided: {
    code: 'expected_receipt_voided',
    message: 'The expected receipt was voided.',
  },
  approvalRequired: {
    code: 'approval_required',
    message: 'Someone with the approve permission must do this.',
  },
  overReceiptNotApproved: {
    code: 'over_receipt_not_approved',
    message: 'The quantity is beyond tolerance and nobody has approved it.',
  },
  samePersonApproval: {
    code: 'same_person_approval',
    message: 'The person who entered this cannot approve it.',
  },
  tooManyDecimals: {
    code: 'too_many_decimals',
    message: 'The quantity has more decimals than its unit allows.',
  },
  unitUnknown: {
    code: 'unit_unknown',
    message: 'The unit is not in the unit list, so its decimals are not known.',
  },
  expectedReceiptInUse: {
    code: 'expected_receipt_in_use',
    message: 'Receiving has started on this expected receipt, so it cannot be voided.',
  },
  declaredBeyondTolerance: {
    code: 'declared_beyond_tolerance',
    message:
      'With what other expected receipts already declare, this line is beyond the open quantity and its tolerance.',
  },
  supplierDocumentInUse: {
    code: 'supplier_document_in_use',
    message:
      'Another live expected receipt from this supplier already has this supplier document number.',
  },
  packagesDoNotAddUp: {
    code: 'packages_do_not_add_up',
    message: 'When packages are declared, the line quantity is the sum of their quantities.',
  },
  packageTypeUnknown: {
    code: 'package_type_unknown',
    message: 'This package type is not set up for the edition.',
  },
  packageAttributeInvalid: {
    code: 'package_attribute_invalid',
    message:
      'This attribute is not set up for the package type, or its value does not fit its type.',
  },
  packageAttributeMissing: {
    code: 'package_attribute_missing',
    message: 'A required attribute of this package type is missing.',
  },
  unloadingNotAllowed: {
    code: 'unloading_not_allowed',
    message: 'This unloading action does not fit the current unloading state.',
  },
  unloadingStillOpen: {
    code: 'unloading_still_open',
    message: 'Unloading is still running or paused. Complete it before confirming.',
  },
  draftAlreadyOpen: {
    code: 'draft_already_open',
    message: 'This delivery is already being received. Reload to continue it.',
  },
  grossBelowNet: {
    code: 'gross_below_net',
    message: 'The gross weight is less than the net weight.',
  },
  keepOpenBeyondShortage: {
    code: 'keep_open_beyond_shortage',
    message: 'More is kept open than is missing on this line.',
  },
  nothingStillExpected: {
    code: 'nothing_still_expected',
    message: 'Nothing is still expected on this expected receipt.',
  },
} as const;
