import type { ItemAttributeDefinition, ItemDefinitionTopics } from '../domain/pack';

/** The fixed column headers of an item file. They are part of the file format, so never translated. */
export const itemImportHeaders = {
  code: 'code',
  name: 'name',
  baseUnit: 'base_unit',
  baseDecimals: 'base_decimals',
  roundMode: 'round_mode',
  itemClass: 'class',
} as const;

const REQUIRED_HEADERS: ReadonlySet<string> = new Set([
  itemImportHeaders.code,
  itemImportHeaders.name,
  itemImportHeaders.baseUnit,
  itemImportHeaders.baseDecimals,
]);

export interface ItemImportColumn {
  readonly header: string;
  /** Every row needs a value here. */
  readonly required: boolean;
}

export function attributeHeader(code: string): string {
  return `attribute.${code}`;
}

export function itemAttributesOf({ attributes }: ItemDefinitionTopics): ItemAttributeDefinition[] {
  return attributes.filter((attribute) => attribute.appliesTo.includes('item'));
}

/** Every column an item file can have, the pack's item attributes last and in the pack's order. */
export function itemImportColumns(definitions: ItemDefinitionTopics): ItemImportColumn[] {
  return [
    ...Object.values(itemImportHeaders),
    ...itemAttributesOf(definitions).map(({ code }) => attributeHeader(code)),
  ].map((header) => ({ header, required: REQUIRED_HEADERS.has(header) }));
}

/** Headers match ignoring letter case and extra spaces. */
export function isSameHeader(one: string, other: string): boolean {
  return comparableHeader(one) === comparableHeader(other);
}

export function comparableHeader(header: string): string {
  return header.trim().replace(/\s+/g, ' ').toLowerCase();
}
