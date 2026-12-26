import type { RecipeVersion, SaveRecipeVersionCommand } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { pickedFromRecord, type ChosenItem, type PickedItem } from './picked-item';

export type RecipeBasis = RecipeVersion['basis'];
export const recipeBases: readonly RecipeBasis[] = ['by_percentage', 'by_quantity'];

type LinkRule = NonNullable<RecipeVersion['lines'][number]['linkRule']>;
type OutputRole = RecipeVersion['outputs'][number]['role'];

/** A material as typed. The text of a number is checked when the draft is saved. */
export interface LineDraft {
  key: string;
  item: PickedItem | null;
  variantId: string;
  stage: string;
  /** A percentage or a quantity, as the basis says. */
  amount: string;
  unit: string;
  under: string;
  over: string;
  isBalance: boolean;
  linkAttribute: string;
  linkRule: LinkRule | '';
}

export interface OutputDraft {
  key: string;
  role: OutputRole;
  /** Null for the main output, which is the item of the recipe. */
  item: PickedItem | null;
  variantId: string;
  expectedKind: 'share' | 'quantity';
  expected: string;
  unit: string;
}

export interface RecipeDraft {
  /** The item the recipe makes. */
  outputItem: PickedItem | null;
  outputVariantId: string;
  basis: RecipeBasis;
  /** Asked only of a version by quantity. */
  baseBatch: string;
  batchUnit: string;
  lines: readonly LineDraft[];
  /** The main output comes first. */
  outputs: readonly OutputDraft[];
}

export function blankLine(stage = ''): LineDraft {
  return {
    key: crypto.randomUUID(),
    item: null,
    variantId: '',
    stage,
    amount: '',
    unit: '',
    under: '0',
    over: '0',
    isBalance: false,
    linkAttribute: '',
    linkRule: '',
  };
}

/** A row with another item starts in the base unit of that item, and any variant is of that item only. */
export function changeOfItem(before: PickedItem | null, chosen: ChosenItem) {
  const isOtherItem = chosen.item.id !== before?.id;
  return { ...chosen, ...(isOtherItem ? { unit: chosen.item.baseUnit ?? '' } : {}) };
}

export function blankOutput(role: OutputRole): OutputDraft {
  return {
    key: crypto.randomUUID(),
    role,
    item: null,
    variantId: '',
    expectedKind: 'share',
    expected: '',
    unit: '',
  };
}

export function blankRecipe(): RecipeDraft {
  return {
    outputItem: null,
    outputVariantId: '',
    basis: 'by_percentage',
    baseBatch: '',
    batchUnit: '',
    lines: [blankLine()],
    outputs: [{ ...blankOutput('main'), expected: '100' }],
  };
}

function lineOf(line: RecipeVersion['lines'][number]): LineDraft {
  return {
    ...blankLine(line.stage ?? ''),
    item: pickedFromRecord(line.item, line.variant),
    variantId: line.variant?.id ?? '',
    amount: 'quantity' in line ? line.quantity.value : line.percentage,
    unit: 'quantity' in line ? line.quantity.unit : '',
    under: line.tolerance.underPercent,
    over: line.tolerance.overPercent,
    isBalance: 'balance' in line && line.balance,
    linkAttribute: line.linkAttributeKey ?? '',
    linkRule: line.linkRule ?? '',
  };
}

function outputOf(output: RecipeVersion['outputs'][number]): OutputDraft {
  const { role, item, variant, expected } = output;
  return {
    ...blankOutput(role),
    item: role === 'main' ? null : pickedFromRecord(item, variant),
    variantId: variant?.id ?? '',
    expectedKind: expected.kind,
    expected: expected.kind === 'share' ? expected.percent : expected.quantity.value,
    unit: expected.kind === 'share' ? '' : expected.quantity.unit,
  };
}

/** What a saved version holds, to be changed or to start the next version from. */
export function draftOf(version: RecipeVersion): RecipeDraft {
  const main = version.outputs.filter(({ role }) => role === 'main');
  const others = version.outputs.filter(({ role }) => role !== 'main');
  const [made] = main;
  if (made === undefined) {
    throw new Error(`Recipe version ${version.recipeVersionId} has no main output.`);
  }
  const isByQuantity = version.basis === 'by_quantity';
  return {
    outputItem: pickedFromRecord(made.item, made.variant),
    outputVariantId: made.variant?.id ?? '',
    basis: version.basis,
    baseBatch: isByQuantity ? version.baseBatch.value : '',
    batchUnit: isByQuantity ? version.baseBatch.unit : version.batchUnit,
    lines: version.lines.map(lineOf),
    outputs: [...main, ...others].map(outputOf),
  };
}

/** The draft on another basis. A quantity expected of an output says nothing as a percentage, so it is cleared. */
export function onBasis(
  draft: RecipeDraft,
  basis: RecipeBasis,
): Pick<RecipeDraft, 'basis' | 'outputs'> {
  const outputs = draft.outputs.map((output) =>
    basis === 'by_percentage' && output.expectedKind === 'quantity'
      ? { ...output, expectedKind: 'share' as const, expected: '' }
      : output,
  );
  return { basis, outputs };
}

/** The percentages typed so far, added up exactly. Text that is no number counts as nothing. */
export function sumOfPercentages(lines: readonly LineDraft[]): string {
  const sum = lines.reduce((total, line) => {
    try {
      return total.plus(parseDecimal(line.amount.trim()));
    } catch {
      // Its own field says so when the draft is saved.
      return total;
    }
  }, parseDecimal('0'));
  return plainString(sum);
}

const orNull = (text: string) => (text.trim() === '' ? null : text.trim());

function lineBody(line: LineDraft, basis: RecipeBasis) {
  const shared = {
    itemId: line.item?.id ?? '',
    variantId: orNull(line.variantId),
    stage: orNull(line.stage),
    tolerance: { underPercent: line.under.trim(), overPercent: line.over.trim() },
  };
  // Only a line by quantity may need a link, and only one by percentage takes the difference.
  return basis === 'by_quantity'
    ? {
        ...shared,
        quantity: { value: line.amount.trim(), unit: line.unit },
        linkAttributeKey: orNull(line.linkAttribute),
        linkRule: orNull(line.linkRule),
      }
    : { ...shared, percentage: line.amount.trim(), balance: line.isBalance };
}

function outputBody(output: OutputDraft, draft: RecipeDraft) {
  const isMain = output.role === 'main';
  const isShare = draft.basis === 'by_percentage' || output.expectedKind === 'share';
  const expected = output.expected.trim();
  return {
    role: output.role,
    itemId: (isMain ? draft.outputItem : output.item)?.id ?? '',
    variantId: orNull(isMain ? draft.outputVariantId : output.variantId),
    expected: isShare
      ? { kind: 'share', percent: expected }
      : { kind: 'quantity', quantity: { value: expected, unit: output.unit } },
  };
}

/** The body of the save, before the contract has checked it. */
export function commandBody(draft: RecipeDraft, recipe: SaveRecipeVersionCommand['recipe']) {
  const { basis, baseBatch, batchUnit } = draft;
  return {
    recipe,
    basis,
    ...(basis === 'by_quantity'
      ? { baseBatch: { value: baseBatch.trim(), unit: batchUnit } }
      : { batchUnit }),
    lines: draft.lines.map((line) => lineBody(line, basis)),
    outputs: draft.outputs.map((output) => outputBody(output, draft)),
  };
}
