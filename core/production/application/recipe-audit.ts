import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { AuditedRow } from '@loomtiq/write';
import type {
  RecipeLineRow,
  RecipeOutputRow,
  RecipeVersionRow,
  VersionParts,
} from '../infra/recipe-repository';

type Action = 'insert' | 'delete';
type Values = Readonly<Record<string, string | number | boolean | null>>;

/** One text for one figure: the database gives `10` back as `10.000000`, which is no change. */
const plainFigure = (value: string | null) =>
  value === null ? null : plainString(parseDecimal(value));

const lineValues = (line: RecipeLineRow): Values => ({
  recipe_version_id: line.recipeVersionId,
  line_number: line.lineNumber,
  item_id: line.itemId,
  variant_id: line.variantId,
  stage: line.stage,
  quantity_value: plainFigure(line.quantityValue),
  quantity_unit: line.quantityUnit,
  percentage: plainFigure(line.percentage),
  is_balance: line.isBalance,
  under_percent: plainFigure(line.underPercent),
  over_percent: plainFigure(line.overPercent),
  link_attribute_key: line.linkAttributeKey,
  link_rule: line.linkRule,
});

const outputValues = (output: RecipeOutputRow): Values => ({
  recipe_version_id: output.recipeVersionId,
  output_number: output.outputNumber,
  role: output.role,
  item_id: output.itemId,
  variant_id: output.variantId,
  expected_percent: plainFigure(output.expectedPercent),
  expected_value: plainFigure(output.expectedValue),
  expected_unit: output.expectedUnit,
});

/** The audit row of a record that was inserted or deleted, with every field. */
export function auditedInsertOrDelete(
  { entity, entityId, action }: { entity: string; entityId: string; action: Action },
  values: Values,
): AuditedRow {
  const fields = Object.entries(values).map(([field, value]) =>
    action === 'insert' ? { field, after: value } : { field, before: value },
  );
  const outcome = action === 'insert' ? 'created' : 'updated';
  return { entity, entityId, action, branchId: null, fields, outcome };
}

/** One row for each line and each output that came with a version, or went from it. */
export function auditedParts({ lines, outputs }: VersionParts, action: Action): AuditedRow[] {
  return [
    ...lines.map((line) =>
      auditedInsertOrDelete({ entity: 'recipe_line', entityId: line.id, action }, lineValues(line)),
    ),
    ...outputs.map((output) =>
      auditedInsertOrDelete(
        { entity: 'recipe_output', entityId: output.id, action },
        outputValues(output),
      ),
    ),
  ];
}

type Batch = Pick<RecipeVersionRow, 'basis' | 'batchQuantity' | 'batchUnit'>;

export const batchValues = ({ basis, batchQuantity, batchUnit }: Batch): Values => ({
  basis,
  batch_quantity: plainFigure(batchQuantity),
  batch_unit: batchUnit,
});

/** The audit row of a draft written over: its basis and batch, before and after. */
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
    outcome: 'updated',
  };
}
