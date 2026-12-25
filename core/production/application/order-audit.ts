import type { AuditedRow } from '@loomtiq/write';
import type { OrderContent, OrderLineRow, OrderOutputRow } from '../infra/order-repository';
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
        packed_recipe_version_id: output.packedRecipeVersionId,
      },
    ),
  );

/** One row for each line a release copied. */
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
