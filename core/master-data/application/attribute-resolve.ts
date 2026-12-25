import type { AttributeValue } from '@loomtiq/contracts';
import type { ItemDefinitionTopics } from '../domain/pack';

/**
 * The values that apply to a variant, by code (ADR-0036 D5). Its own value wins. A code that applies
 * to both falls back to the item's value, which then says `from: 'item'`.
 */
export function resolveVariantAttributes(
  definitions: ItemDefinitionTopics,
  { own, item }: { own: readonly AttributeValue[]; item: readonly AttributeValue[] },
): AttributeValue[] {
  const ownCodes = new Set(own.map((value) => value.code));
  const sharedCodes = new Set(
    definitions.attributes
      .filter(({ appliesTo }) => appliesTo.includes('item') && appliesTo.includes('variant'))
      .map(({ code }) => code),
  );
  const inherited = item.filter(({ code }) => sharedCodes.has(code) && !ownCodes.has(code));
  return [...own, ...inherited].sort((left, right) => (left.code < right.code ? -1 : 1));
}
