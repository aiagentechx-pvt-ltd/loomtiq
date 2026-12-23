import type { OpenOrderLine, SaveExpectedReceiptInput } from '@loomtiq/contracts';
import { addDecimal } from '@loomtiq/decimal';
import type { useMessages } from '@loomtiq/ui/shell';
import {
  attributeFieldKey,
  attributeProblem,
  suppliedAttributesOf,
  type PackageType,
  type TypeDependentFields,
} from './package-attributes-logic';
import { lineUnitOf, positiveDecimalOf, quantityProblem, type EntryUnit } from './quantity-entry';

type Messages = ReturnType<typeof useMessages>;

/** One package as the clerk types it. The fields have the names the save command gives them. */
export interface PackageDraft extends TypeDependentFields {
  /** Tells the rows apart on the screen; it is not sent. */
  key: string;
  /** The supplier's package number. */
  label: string;
  lotCode: string;
  quantity: string;
  netWeight: string;
  grossWeight: string;
}

export type PackageField = Exclude<keyof PackageDraft, 'key' | 'attributes' | 'droppedAttributes'>;

/** What the packages of a receipt are checked against. */
export interface PackageRules {
  /** Null while packages take no weights. */
  weightUnit: EntryUnit | null;
  packageTypes: readonly PackageType[];
}

export function packageTypeOf(
  { typeKey }: Pick<PackageDraft, 'typeKey'>,
  { packageTypes }: Pick<PackageRules, 'packageTypes'>,
): PackageType | undefined {
  return packageTypes.find((type) => type.typeKey === typeKey);
}

/** An order line the receipt declares, with its typed quantity and its packages. */
export interface ChosenLine {
  line: OpenOrderLine;
  typed: string;
  packages: readonly PackageDraft[];
}

export function blankPackage(): PackageDraft {
  return {
    key: crypto.randomUUID(),
    label: '',
    typeKey: '',
    lotCode: '',
    quantity: '',
    netWeight: '',
    grossWeight: '',
    attributes: {},
    droppedAttributes: [],
  };
}

/** Where a problem of one package's field is kept: by its line, its place on the line and the field. */
export function packageFieldKey(lineId: string, index: number, field: PackageField): string {
  return `${lineId}.${index}.${field}`;
}

/** The exact sum of the packages. A quantity that is not a number above zero has its own error and is left out. */
export function sumOfPackages(packages: readonly PackageDraft[]): string {
  return packages
    .filter(({ quantity }) => positiveDecimalOf(quantity) !== null)
    .reduce((sum, { quantity }) => addDecimal(sum, quantity.trim()), '0');
}

/** What the line declares: the sum of its packages, or the typed quantity while it has none. */
export function lineQuantityOf({ typed, packages }: Omit<ChosenLine, 'line'>): string {
  return packages.length === 0 ? typed.trim() : sumOfPackages(packages);
}

/** Why a filled-in amount cannot be sent. An empty one is asked for when the clerk saves. */
function filledProblem(typed: string, unit: EntryUnit | null, t: Messages): string | null {
  return unit === null || typed.trim() === '' ? null : quantityProblem(typed, unit, t);
}

function grossProblem(
  { netWeight, grossWeight }: PackageDraft,
  weightUnit: EntryUnit | null,
  t: Messages,
): string | null {
  const problem = filledProblem(grossWeight, weightUnit, t);
  const net = positiveDecimalOf(netWeight);
  if (problem !== null || net === null) {
    return problem;
  }
  return positiveDecimalOf(grossWeight)?.lt(net) ? t('purchasing.error.gross_below_net') : null;
}

const checkedFields = [
  'label',
  'quantity',
  'netWeight',
  'grossWeight',
] as const satisfies PackageField[];

/** The places of the packages whose number an earlier package already has. Empty numbers do not count. */
function repeatedNumbers(labels: readonly string[]): ReadonlySet<number> {
  const firstPlaces = new Map<string, number>();
  labels.forEach((label, place) => {
    if (!firstPlaces.has(label)) {
      firstPlaces.set(label, place);
    }
  });
  return new Set(
    labels.flatMap((label, place) =>
      label !== '' && firstPlaces.get(label) !== place ? [place] : [],
    ),
  );
}

/** The broken rules of all packages, by `packageFieldKey` and `attributeFieldKey`. A repeated number is named at each repeat after the first. */
export function packageProblemsOf(
  chosenLines: readonly ChosenLine[],
  rules: PackageRules,
  t: Messages,
): Readonly<Record<string, string>> {
  const { weightUnit } = rules;
  const all = chosenLines.flatMap(({ line, packages }) =>
    packages.map((draft, index) => ({ line, draft, index })),
  );
  const repeats = repeatedNumbers(all.map(({ draft }) => draft.label.trim()));
  const found = all.flatMap(({ line, draft, index }, place) => {
    const problems = {
      label: repeats.has(place) ? t('purchasing.newExpectedReceipt.error.packageRepeated') : null,
      quantity: filledProblem(draft.quantity, lineUnitOf(line), t),
      netWeight: filledProblem(draft.netWeight, weightUnit, t),
      grossWeight: grossProblem(draft, weightUnit, t),
    };
    const attributes = packageTypeOf(draft, rules)?.attributes ?? [];
    return [
      ...checkedFields.map((field) => ({
        key: packageFieldKey(line.purchaseOrderLineId, index, field),
        problem: problems[field],
      })),
      ...attributes.map((attribute) => ({
        key: attributeFieldKey(line.purchaseOrderLineId, index, attribute.code),
        problem: attributeProblem(attribute, draft, t),
      })),
    ];
  });
  return Object.fromEntries(
    found.flatMap(({ key, problem }) => (problem === null ? [] : [[key, problem]])),
  );
}

type DeclaredUnit = SaveExpectedReceiptInput['lines'][number]['units'][number];

function weightOf(typed: string, weightUnit: EntryUnit | null): DeclaredUnit['netWeight'] {
  return weightUnit === null || typed.trim() === ''
    ? null
    : { value: typed.trim(), unit: weightUnit.code };
}

/** The packages as the save command declares them, in the order the table shows them. */
export function declaredUnitsOf(
  packages: readonly PackageDraft[],
  unit: string,
  rules: PackageRules,
): DeclaredUnit[] {
  return packages.map((draft) => ({
    label: draft.label.trim(),
    typeKey: draft.typeKey,
    lotCode: draft.lotCode.trim() === '' ? null : draft.lotCode.trim(),
    quantity: { value: draft.quantity.trim(), unit },
    netWeight: weightOf(draft.netWeight, rules.weightUnit),
    grossWeight: weightOf(draft.grossWeight, rules.weightUnit),
    attributes: suppliedAttributesOf(draft, packageTypeOf(draft, rules)),
  }));
}
