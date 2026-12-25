import { recipeErrors, type SaveRecipeVersionCommand } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { recipeBasisProblems } from '../domain';
import { convertsTo } from '../domain/exact-conversion';
import type { VersionContent } from '../infra/recipe-repository';
import type { ItemRecord } from './ports';
import { ProductionRefusal } from './refusal';

type Line = SaveRecipeVersionCommand['lines'][number];
type BasisProblem = ReturnType<typeof recipeBasisProblems>[number];

/** As the database gives ids back, so that they compare: a client may send capitals. */
const storedId = (id: string) => id.toLowerCase();

export const storedRef = ({ itemId, variantId }: { itemId: string; variantId: string | null }) => ({
  itemId: storedId(itemId),
  variantId: variantId === null ? null : storedId(variantId),
});

/** The lines and outputs of a request as the tables hold them, numbered from 1 in the order given. */
export function contentOf(input: SaveRecipeVersionCommand): VersionContent {
  const outputs = input.outputs.map(({ role, expected, ...item }, index) => ({
    outputNumber: index + 1,
    role,
    ...storedRef(item),
    expectedPercent: expected.kind === 'share' ? expected.percent : null,
    expectedValue: expected.kind === 'quantity' ? expected.quantity.value : null,
    expectedUnit: expected.kind === 'quantity' ? expected.quantity.unit : null,
  }));
  const shared = ({ stage, tolerance, linkAttributeKey, linkRule, ...item }: Line) => ({
    ...storedRef(item),
    stage,
    underPercent: tolerance.underPercent,
    overPercent: tolerance.overPercent,
    linkAttributeKey,
    linkRule,
  });
  if (input.basis === 'by_quantity') {
    const lines = input.lines.map((line, index) => ({
      ...shared(line),
      lineNumber: index + 1,
      quantityValue: line.quantity.value,
      quantityUnit: line.quantity.unit,
      percentage: null,
      isBalance: false,
    }));
    const { value, unit } = input.baseBatch;
    return { basis: input.basis, batchQuantity: value, batchUnit: unit, lines, outputs };
  }
  const lines = input.lines.map((line, index) => ({
    ...shared(line),
    lineNumber: index + 1,
    quantityValue: null,
    quantityUnit: null,
    percentage: line.percentage,
    isBalance: line.balance,
  }));
  return { basis: input.basis, batchQuantity: null, batchUnit: input.batchUnit, lines, outputs };
}

function fieldOf(problem: BasisProblem): string {
  switch (problem.about) {
    case 'lines':
      return 'lines';
    case 'line':
      return `lines.${problem.lineNumber - 1}`;
    case 'output':
      return `outputs.${problem.outputNumber - 1}`;
  }
}

/** Refuses content that breaks the rules of its basis, naming every line and output that does. */
export function assertFitsBasis(
  { basis, content }: { basis: SaveRecipeVersionCommand['basis']; content: VersionContent },
  items: ReadonlyMap<string, ItemRecord>,
): void {
  const baseUnitOf = (itemId: string) => {
    const item = items.get(itemId);
    if (item === undefined) {
      throw new Error(`Item ${itemId} was not looked up.`);
    }
    return item.baseUnit;
  };
  const lines = content.lines.map((line) => ({
    ...line,
    unit: line.quantityUnit ?? content.batchUnit,
    baseUnit: baseUnitOf(line.itemId),
  }));
  const mismatched = lines.find(({ unit, baseUnit }) => !convertsTo(unit, baseUnit));
  if (basis === 'by_percentage' && mismatched !== undefined) {
    throw new ProductionRefusal(
      recipeErrors.lineUnitMismatch,
      `lines.${mismatched.lineNumber - 1}.itemId`,
      `${mismatched.unit}, ${mismatched.baseUnit}`,
    );
  }
  const outputs = content.outputs.map(({ outputNumber, expectedUnit, itemId }) => ({
    outputNumber,
    unit: expectedUnit ?? content.batchUnit,
    baseUnit: baseUnitOf(itemId),
  }));
  const problems = recipeBasisProblems({ basis, lines, outputs });
  if (problems.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: problems.map((problem) => ({ field: fieldOf(problem), message: problem.message })),
    });
  }
}
