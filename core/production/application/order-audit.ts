import type { AuditedRow } from '@loomtiq/write';
import type { OrderContent, OrderOutputRow } from '../infra/order-repository';
import { auditedInsertOrDelete, type AuditedValues } from './audited-row';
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
      },
    ),
  );
