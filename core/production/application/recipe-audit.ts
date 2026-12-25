import type { AuditedRow } from '@loomtiq/write';
import type {
  RecipeLineRow,
  RecipeOutputRow,
  RecipeVersionRow,
  VersionParts,
} from '../infra/recipe-repository';
import { auditedInsertOrDelete, type AuditedValues } from './audited-row';
import { plainFigure } from './plain-figure';

type Action = 'insert' | 'delete';

/** Recipes belong to the tenant. */
export const NO_BRANCH = { branchId: null } as const;

const lineValues = (line: RecipeLineRow): AuditedValues => ({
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

const outputValues = (output: RecipeOutputRow): AuditedValues => ({
  recipe_version_id: output.recipeVersionId,
  output_number: output.outputNumber,
  role: output.role,
  item_id: output.itemId,
  variant_id: output.variantId,
  expected_percent: plainFigure(output.expectedPercent),
  expected_value: plainFigure(output.expectedValue),
  expected_unit: output.expectedUnit,
});

/** One row for each line and each output that came with a version, or went from it. */
export function auditedParts({ lines, outputs }: VersionParts, action: Action): AuditedRow[] {
  return [
    ...lines.map((line) =>
      auditedInsertOrDelete(
        { ...NO_BRANCH, entity: 'recipe_line', entityId: line.id, action },
        lineValues(line),
      ),
    ),
    ...outputs.map((output) =>
      auditedInsertOrDelete(
        { ...NO_BRANCH, entity: 'recipe_output', entityId: output.id, action },
        outputValues(output),
      ),
    ),
  ];
}

type Batch = Pick<RecipeVersionRow, 'basis' | 'batchQuantity' | 'batchUnit'>;

export const batchValues = ({ basis, batchQuantity, batchUnit }: Batch): AuditedValues => ({
  basis,
  batch_quantity: plainFigure(batchQuantity),
  batch_unit: batchUnit,
});
