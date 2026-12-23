import type { SaveExpectedReceiptInput } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { useMessages } from '@loomtiq/ui/shell';
import type { PackageTypes } from './purchasing-read-api';
import { decimalOf, unitLimitProblem } from './quantity-entry';

export type PackageType = PackageTypes['rows'][number];

/** One thing the pack asks about a package of a type, such as its length. */
export type PackageAttribute = PackageType['attributes'][number];

type SuppliedAttribute =
  SaveExpectedReceiptInput['lines'][number]['units'][number]['attributes'][number];

/** The part of a package that depends on its type. */
export interface TypeDependentFields {
  /** Empty until the clerk picks one. */
  typeKey: string;
  /** The typed value of each attribute, by the attribute's code. */
  attributes: Readonly<Record<string, string>>;
  /** The names of the attributes whose values the last change of type removed. */
  droppedAttributes: readonly string[];
}

/** Where a problem of one attribute is kept. `attributes` keeps a pack's code apart from the package's own fields. */
export function attributeFieldKey(lineId: string, index: number, code: string): string {
  return `${lineId}.${index}.attributes.${code}`;
}

/** The value in the box of an attribute. A pack may use a code every object has, such as `constructor`. */
export function enteredValueOf(
  attributes: TypeDependentFields['attributes'],
  code: string,
): string {
  return Object.hasOwn(attributes, code) ? (attributes[code] ?? '') : '';
}

function trimmedValueOf(
  { attributes }: TypeDependentFields,
  { code }: Pick<PackageAttribute, 'code'>,
): string {
  return enteredValueOf(attributes, code).trim();
}

/** Why the typed value cannot be sent for the attribute, or null when it can. */
export function attributeProblem(
  attribute: PackageAttribute,
  draft: TypeDependentFields,
  t: ReturnType<typeof useMessages>,
): string | null {
  const typed = trimmedValueOf(draft, attribute);
  if (typed === '') {
    return attribute.required ? t('purchasing.newExpectedReceipt.error.attributeRequired') : null;
  }
  if (attribute.unit === null || attribute.unitDecimals === null) {
    return null;
  }
  const amount = decimalOf(typed);
  return amount === null
    ? t('purchasing.newExpectedReceipt.error.number')
    : unitLimitProblem(amount, { code: attribute.unit, decimals: attribute.unitDecimals }, t);
}

function canKeep(value: string, { allowedValues }: PackageAttribute): boolean {
  return allowedValues === null || allowedValues.some((allowed) => allowed.value === value);
}

/** The package as another type. Values the new type also takes stay; the others are dropped and named. */
export function withType<Draft extends TypeDependentFields>(
  draft: Draft,
  from: PackageType | undefined,
  to: PackageType,
): Draft {
  const filled = (from?.attributes ?? []).filter(
    (attribute) => trimmedValueOf(draft, attribute) !== '',
  );
  const isKept = (attribute: PackageAttribute) => {
    const next = to.attributes.find(({ code }) => code === attribute.code);
    return next !== undefined && canKeep(trimmedValueOf(draft, attribute), next);
  };
  return {
    ...draft,
    typeKey: to.typeKey,
    attributes: Object.fromEntries(
      filled.filter(isKept).map((attribute) => [attribute.code, trimmedValueOf(draft, attribute)]),
    ),
    droppedAttributes: filled.filter((attribute) => !isKept(attribute)).map(({ label }) => label),
  };
}

/** The filled-in attributes as the save command sends them, in the order the pack names them. */
export function suppliedAttributesOf(
  draft: TypeDependentFields,
  type: PackageType | undefined,
): SuppliedAttribute[] {
  return (type?.attributes ?? []).flatMap((attribute) => {
    const value = trimmedValueOf(draft, attribute);
    if (value === '') {
      return [];
    }
    const supplied = { code: attribute.code, source: 'supplier' as const };
    return attribute.unit === null
      ? [{ ...supplied, value }]
      : // The server counts the decimals as typed, so `10.0` goes as `10`.
        [{ ...supplied, value: plainString(parseDecimal(value)), unit: attribute.unit }];
  });
}
