import type { Quantity } from '@loomtiq/quantity';
import type { AuditedRow } from '@loomtiq/write';
import type { DeviationRow, DispensingRow } from '../infra/dispensing-repository';
import type {
  OrderContent,
  OrderLineRow,
  OrderOutputRow,
  OrderRow,
} from '../infra/order-repository';
import { auditedInsertOrDelete, auditedUpdate, type AuditedValues } from './audited-row';
import { plainFigure } from './plain-figure';

export const orderValues = (order: OrderContent): AuditedValues => ({
  item_id: order.itemId,
  variant_id: order.variantId,
  quantity_value: plainFigure(order.quantityValue),
  quantity_unit: order.quantityUnit,
  production_place_id: order.productionPlaceId,
  needed_by: order.neededBy,
  recipe_version_id: order.recipeVersionId,
});

/** One row for each output that came to an order, or went from it. */
export const auditedOutputs = (
  outputs: readonly OrderOutputRow[],
  action: 'insert' | 'delete',
): AuditedRow[] =>
  outputs.map(({ id, branchId, ...output }) =>
    auditedInsertOrDelete(
      { entity: 'production_order_output', entityId: id, branchId, action },
      {
        order_id: output.orderId,
        output_number: output.outputNumber,
        role: output.role,
        item_id: output.itemId,
        variant_id: output.variantId,
        expected_value: plainFigure(output.expectedValue),
        expected_unit: output.expectedUnit,
        packed_recipe_version_id: output.packedRecipeVersionId,
      },
    ),
  );

/** One row for each line that came to an order. */
export const auditedLines = (lines: readonly OrderLineRow[]): AuditedRow[] =>
  lines.map(({ id, branchId, ...line }) =>
    auditedInsertOrDelete(
      { entity: 'production_order_line', entityId: id, branchId, action: 'insert' },
      {
        order_id: line.orderId,
        line_number: line.lineNumber,
        packed_output_number: line.packedOutputNumber,
        item_id: line.itemId,
        variant_id: line.variantId,
        stage: line.stage,
        is_extra: line.isExtra,
        extra_reason_code: line.extraReasonCode,
        exact_value: plainFigure(line.exactValue),
        exact_unit: line.exactUnit,
        rounded_value: plainFigure(line.roundedValue),
        base_unit: line.baseUnit,
        residue_value: plainFigure(line.residueValue),
        residue_unit: line.residueUnit,
        under_percent: plainFigure(line.underPercent),
        over_percent: plainFigure(line.overPercent),
        link_attribute_key: line.linkAttributeKey,
        link_rule: line.linkRule,
      },
    ),
  );

export const auditedDispensing = ({ id, branchId, ...dispensing }: DispensingRow): AuditedRow =>
  auditedInsertOrDelete(
    { entity: 'production_order_dispensing', entityId: id, branchId, action: 'insert' },
    {
      order_id: dispensing.orderId,
      order_line_id: dispensing.orderLineId,
      stock_key_id: dispensing.stockKeyId,
      lot_id: dispensing.lotId,
      quantity_value: plainFigure(dispensing.quantityValue),
      quantity_unit: dispensing.quantityUnit,
      movement_id: dispensing.movementId,
      reverses_id: dispensing.reversesId,
    },
  );

export const auditedDeviation = ({ id, branchId, ...deviation }: DeviationRow): AuditedRow =>
  auditedInsertOrDelete(
    { entity: 'production_order_deviation', entityId: id, branchId, action: 'insert' },
    {
      order_id: deviation.orderId,
      order_line_id: deviation.orderLineId,
      side: deviation.side,
      deviation_number: deviation.deviationNumber,
      limit_value: plainFigure(deviation.limitValue),
      limit_unit: deviation.limitUnit,
      reason: deviation.reason,
    },
  );

/** A return changes no row of this module, so the audit says under the line what went back. */
export const auditedReturn = (
  { id, branchId }: Pick<OrderLineRow, 'id' | 'branchId'>,
  { movementId, quantity }: { readonly movementId: string; readonly quantity: Quantity },
): AuditedRow =>
  auditedUpdate(
    { entity: 'production_order_line', entityId: id, branchId },
    {},
    {
      returned_value: plainFigure(quantity.value),
      returned_unit: quantity.unit,
      return_movement_id: movementId,
    },
  );

/** What a report brought in is read from inventory, so the audit says it under the output of the order. */
export const auditedReport = (
  { id, branchId }: Pick<OrderOutputRow, 'id' | 'branchId'>,
  reported: {
    readonly movementId: string;
    readonly quantity: Quantity;
    readonly lotCode: string | null;
  },
): AuditedRow =>
  auditedUpdate(
    { entity: 'production_order_output', entityId: id, branchId },
    {},
    {
      reported_value: plainFigure(reported.quantity.value),
      reported_unit: reported.quantity.unit,
      reported_lot_code: reported.lotCode,
      report_movement_id: reported.movementId,
    },
  );

/** A correction changes no field of the order, so the audit says under it which movement was undone, and by which. */
export const auditedReversal = (
  { id, branchId }: Pick<OrderRow, 'id' | 'branchId'>,
  reversed: {
    readonly movementId: string;
    readonly reversalId: string;
    readonly reasonCode: string;
  },
): AuditedRow =>
  auditedUpdate(
    { entity: 'production_order', entityId: id, branchId },
    {},
    {
      reversed_movement_id: reversed.movementId,
      reversal_movement_id: reversed.reversalId,
      reversal_reason: reversed.reasonCode,
    },
  );
