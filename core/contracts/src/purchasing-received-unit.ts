import { z } from 'zod';
import {
  code,
  commandEnvelope,
  commandId,
  inventoryCommandLimits,
  inventoryCommandMessages,
  reference,
} from './inventory-commands';
import { quantitySchema, stockAttributeSchema } from './inventory-read';
import { measuredAttributeSchema, palletRefSchema } from './purchasing-goods-receipt-read';
import { purchasingLimits } from './purchasing-read';
import { count, id, person } from './purchasing-refs';

export const receivedUnitLimits = { perReceiptMax: inventoryCommandLimits.linesMax } as const;

export const receivedUnitPaths = {
  /** POST records one scanned unit; GET reads the receipt's units and pallets. */
  receivedUnits: '/v1/purchasing/goods-receipts/{goodsReceiptId}/received-units',
  closePallet: '/v1/purchasing/goods-receipts/{goodsReceiptId}/pallets/close',
} as const;

/** One scanned unit of a declared package on a pallet of a draft goods receipt. It adds rows and never changes the receipt's version. */
export const recordReceivedUnitSchema = z.object({
  ...commandEnvelope,
  goodsReceiptId: id,
  /** The declared package: an expected receipt unit id. One received unit per package. */
  packageId: id,
  /** Measured values only. Quantity and supplier attributes come from the declared package. */
  attributes: z
    .array(measuredAttributeSchema)
    .max(purchasingLimits.packageAttributesMax)
    .refine((values) => new Set(values.map((value) => value.code)).size === values.length, {
      message: inventoryCommandMessages.attributeRepeated,
    })
    .default([]),
  pallet: palletRefSchema,
});

export const receivedUnitResultSchema = z.object({
  commandId,
  goodsReceiptId: id,
  packageId: id,
  unitId: id,
  code: reference,
  pallet: z.object({ code: reference, typeKey: code, unitCount: count }),
});

export const closePalletSchema = z.object({
  ...commandEnvelope,
  goodsReceiptId: id,
  palletCode: reference,
});

export const closePalletResultSchema = z.object({
  commandId,
  goodsReceiptId: id,
  palletCode: reference,
  unitCount: count,
});

export const receivedUnitRowSchema = z.object({
  unitId: id,
  packageId: id,
  code: reference,
  typeKey: code,
  quantity: quantitySchema,
  attributes: z.array(stockAttributeSchema),
  palletCode: reference,
  receivedAt: z.iso.datetime(),
  receivedBy: person,
});

export const receivedPalletSchema = z.object({
  code: reference,
  typeKey: code,
  unitCount: count,
  openedAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  closedBy: person.nullable(),
});

export const receivedUnitsSchema = z.object({
  goodsReceiptId: id,
  units: z.array(receivedUnitRowSchema).max(receivedUnitLimits.perReceiptMax),
  pallets: z.array(receivedPalletSchema).max(receivedUnitLimits.perReceiptMax),
});

export const receivedUnitErrors = {
  packageAlreadyReceived: {
    code: 'package_already_received',
    message: 'This package is already recorded on the goods receipt.',
  },
  palletClosed: {
    code: 'pallet_closed',
    message: 'This pallet is closed. Open another pallet for the next unit.',
  },
  palletTypeDiffers: {
    code: 'pallet_type_differs',
    message: 'This pallet code is already used with another pallet type.',
  },
  palletCodeIsAPackage: {
    code: 'pallet_code_is_a_package',
    message: 'This code belongs to a package, not a pallet.',
  },
  palletTypeMayNotHold: {
    code: 'pallet_type_may_not_hold',
    message: 'This pallet type may not hold this package type.',
  },
  itemNotKeptInUnits: {
    code: 'item_not_kept_in_units',
    message:
      'This item is not kept in handling units, so its packages are counted, not scanned onto pallets.',
  },
  palletNotOnReceipt: {
    code: 'pallet_not_on_receipt',
    message: 'This pallet is not on the goods receipt.',
  },
  palletAlreadyClosed: {
    code: 'pallet_already_closed',
    message: 'This pallet is already closed.',
  },
  receivedUnitsLimitReached: {
    code: 'received_units_limit_reached',
    message: `A goods receipt takes at most ${receivedUnitLimits.perReceiptMax} received units.`,
  },
  receivedUnitsDoNotAddUp: {
    code: 'received_units_do_not_add_up',
    message: 'The received units do not add up to the accepted quantity of the line.',
  },
  receivedUnitWithoutLine: {
    code: 'received_unit_without_line',
    message: 'This received unit has no goods receipt line to count against.',
  },
  receivedUnitLineAmbiguous: {
    code: 'received_unit_line_ambiguous',
    message: 'More than one line of the goods receipt could take this received unit.',
  },
  palletAtTwoPlaces: {
    code: 'pallet_at_two_places',
    message: 'The units on this pallet go to more than one place. Give their lines the same place.',
  },
  expectedReceiptHasReceivedUnits: {
    code: 'expected_receipt_has_received_units',
    message:
      'Units are already scanned for this delivery, so its expected receipt cannot change. Discard the draft to start over.',
  },
} as const;

export type RecordReceivedUnitInput = z.infer<typeof recordReceivedUnitSchema>;
export type ReceivedUnitResult = z.infer<typeof receivedUnitResultSchema>;
export type ClosePalletInput = z.infer<typeof closePalletSchema>;
export type ClosePalletResult = z.infer<typeof closePalletResultSchema>;
export type ReceivedUnitRow = z.infer<typeof receivedUnitRowSchema>;
export type ReceivedPallet = z.infer<typeof receivedPalletSchema>;
export type ReceivedUnits = z.infer<typeof receivedUnitsSchema>;
