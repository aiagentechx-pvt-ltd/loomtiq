import { recipeErrors, recipeMessages, type SaveRecipeVersionCommand } from '@loomtiq/contracts';
import { isKnownUnit } from '@loomtiq/quantity';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { recipeBasisProblems } from '../domain';
import { convertsTo } from '../domain/exact-conversion';
import type { VersionContent } from '../infra/recipe-repository';
import { itemText } from './item-lookup';
import type { ItemRecord } from './ports';
import { ProductionRefusal } from './refusal';

type Line = SaveRecipeVersionCommand['lines'][number];
type BasisProblem = ReturnType<typeof recipeBasisProblems>[number];

/** As the database gives ids back, so that they compare: a client may send capitals. */
export const storedId = (id: string) => id.toLowerCase();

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

type Item = Pick<ItemRecord, 'baseUnit'>;
interface FieldProblem {
  readonly field: string;
  readonly message: string;
}

/** What the lines and outputs of a version are checked with: their unit and that of their item. */
function withUnits(content: VersionContent, items: ReadonlyMap<string, Item>) {
  const baseUnitOf = (itemId: string) => {
    const item = items.get(itemId);
    if (item === undefined) {
      throw new Error(`Item ${itemId} was not looked up.`);
    }
    return item.baseUnit;
  };
  return {
    basis: content.basis,
    lines: content.lines.map((line) => ({
      ...line,
      unit: line.quantityUnit ?? content.batchUnit,
      baseUnit: baseUnitOf(line.itemId),
    })),
    outputs: content.outputs.map(({ outputNumber, expectedUnit, itemId }) => ({
      outputNumber,
      unit: expectedUnit ?? content.batchUnit,
      baseUnit: baseUnitOf(itemId),
    })),
  };
}

type VersionWithUnits = ReturnType<typeof withUnits>;

/** Checked before the other rules, because the contract gives this refusal a code of its own. */
function assertLinesInUnitOfBatch({ lines }: VersionWithUnits): void {
  const mismatched = lines.find(({ unit, baseUnit }) => !convertsTo(unit, baseUnit));
  if (mismatched !== undefined) {
    const { lineNumber, unit, baseUnit } = mismatched;
    throw new ProductionRefusal(
      recipeErrors.lineUnitMismatch,
      `lines.${lineNumber - 1}.itemId`,
      `${unit}, ${baseUnit}`,
    );
  }
}

function basisProblem(problem: BasisProblem): FieldProblem {
  const { message } = problem;
  switch (problem.about) {
    case 'lines':
      return { field: 'lines', message };
    case 'line':
      return { field: `lines.${problem.lineNumber - 1}`, message };
    case 'output':
      return { field: `outputs.${problem.outputNumber - 1}`, message };
  }
}

/**
 * Units that nothing converts, so no order could be made from the version: that of a linked line,
 * when the unit table lacks it, and that of the base batch, when no item here is kept in it either.
 */
function unknownUnits(version: VersionWithUnits, batchUnit: string): FieldProblem[] {
  const { lines, outputs } = version;
  const unknown = (field: string, unit: string) => ({
    field,
    message: `${unit} is not a unit that converts to another.`,
  });
  const linked = lines.filter((line) => line.linkAttributeKey !== null && !isKnownUnit(line.unit));
  const isUnitOfItem = [...lines, ...outputs].some(({ baseUnit }) => baseUnit === batchUnit);
  return [
    ...linked.map((line) => unknown(`lines.${line.lineNumber - 1}.quantity.unit`, line.unit)),
    ...(isKnownUnit(batchUnit) || isUnitOfItem ? [] : [unknown('baseBatch.unit', batchUnit)]),
  ];
}

/** The contract compares the ids as they were sent, so an output repeated in capitals gets here. */
function repeatedOutputs({ outputs }: VersionContent): FieldProblem[] {
  const isRepeated = new Set(outputs.map(itemText)).size < outputs.length;
  return isRepeated ? [{ field: 'outputs', message: recipeMessages.outputRepeated }] : [];
}

/** Refuses content that breaks the rules of its basis, naming every line and output that does. */
export function assertFitsBasis(content: VersionContent, items: ReadonlyMap<string, Item>): void {
  const version = withUnits(content, items);
  if (content.basis === 'by_percentage') {
    assertLinesInUnitOfBatch(version);
  }
  const fields = [
    ...repeatedOutputs(content),
    ...recipeBasisProblems(version).map(basisProblem),
    ...unknownUnits(version, content.batchUnit),
  ];
  if (fields.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields,
    });
  }
}
