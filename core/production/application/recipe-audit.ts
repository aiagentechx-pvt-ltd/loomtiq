import type { AuditedRow } from '@loomtiq/write';
import type {
  RecipeLineRow,
  RecipeOutputRow,
  VersionContent,
  VersionParts,
} from '../infra/recipe-repository';

type Action = 'insert' | 'delete';
type Values = Readonly<Record<string, string | number | boolean | null>>;

const lineValues = (line: RecipeLineRow): Values => ({
  recipe_version_id: line.recipeVersionId,
  line_number: line.lineNumber,
  item_id: line.itemId,
  variant_id: line.variantId,
  stage: line.stage,
  quantity_value: line.quantityValue,
  quantity_unit: line.quantityUnit,
  percentage: line.percentage,
  is_balance: line.isBalance,
  under_percent: line.underPercent,
  over_percent: line.overPercent,
  link_attribute_key: line.linkAttributeKey,
  link_rule: line.linkRule,
});

const outputValues = (output: RecipeOutputRow): Values => ({
  recipe_version_id: output.recipeVersionId,
  output_number: output.outputNumber,
  role: output.role,
  item_id: output.itemId,
  variant_id: output.variantId,
  expected_percent: output.expectedPercent,
  expected_value: output.expectedValue,
  expected_unit: output.expectedUnit,
});

/** A row that came, or one that went. */
export function auditedWhole(
  { entity, entityId, action }: { entity: string; entityId: string; action: Action },
  values: Values,
): AuditedRow {
  const fields = Object.entries(values).map(([field, value]) =>
    action === 'insert' ? { field, after: value } : { field, before: value },
  );
  return { entity, entityId, action, branchId: null, fields };
}

/** One row for each line and each output that came with a version, or went from it. */
export function auditedParts({ lines, outputs }: VersionParts, action: Action): AuditedRow[] {
  return [
    ...lines.map((line) =>
      auditedWhole({ entity: 'recipe_line', entityId: line.id, action }, lineValues(line)),
    ),
    ...outputs.map((output) =>
      auditedWhole({ entity: 'recipe_output', entityId: output.id, action }, outputValues(output)),
    ),
  ];
}

type Batch = Pick<VersionContent, 'basis' | 'batchQuantity' | 'batchUnit'>;

export const batchValues = ({ basis, batchQuantity, batchUnit }: Batch): Values => ({
  basis,
  batch_quantity: batchQuantity,
  batch_unit: batchUnit,
});

/** The batch of a draft that was written over. */
export function auditedOverwrite(versionId: string, before: Batch, after: Batch): AuditedRow {
  const old = batchValues(before);
  const fields = Object.entries(batchValues(after)).map(([field, value]) => ({
    field,
    before: old[field] ?? null,
    after: value,
  }));
  return {
    entity: 'recipe_version',
    entityId: versionId,
    action: 'update',
    branchId: null,
    fields,
  };
}
