import type { HandlingUnitView, StockLine } from '@loomtiq/contracts';

type Status = StockLine['status'];

/** The order in which a status stops stock being used; a unit shows the first one any line has. */
const MOST_RESTRICTIVE_FIRST = [
  'blocked',
  'damaged',
  'quality_hold',
  'available',
] as const satisfies readonly Status[];

export function unitStatus(contents: readonly StockLine[]): Status {
  return (
    MOST_RESTRICTIVE_FIRST.find((status) => contents.some((line) => line.status === status)) ??
    'available'
  );
}

/** What a line is, apart from how much of it there is: item, variant and lot. */
function identityOf({ item, variant, lot }: StockLine): string {
  return [item.id, variant?.id ?? '', lot?.id ?? ''].join('/');
}

/** The one line every line of the unit repeats, or nothing when the lines differ or there are none. */
export function sharedLine(contents: HandlingUnitView['contents']): StockLine | undefined {
  const [first] = contents;
  if (first === undefined) return undefined;
  const identity = identityOf(first);
  return contents.every((line) => identityOf(line) === identity) ? first : undefined;
}

/** The item of a line as the person knows it: code and name, and the variant's label when it has one. */
export function itemText(item: StockLine['item'], variant: StockLine['variant']): string {
  const itemName = `${item.code} ${item.name}`;
  return variant === null ? itemName : `${itemName} · ${variant.label}`;
}

/** The parts of a line's text that exist, in order. */
export function textParts(...parts: readonly (string | null | undefined)[]): string[] {
  return parts.filter((part): part is string => part !== undefined && part !== null);
}
