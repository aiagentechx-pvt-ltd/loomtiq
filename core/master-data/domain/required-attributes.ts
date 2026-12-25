import type { ItemDefinitionTopics } from './pack';

/** One active variant, with the codes of the attributes that have a value of its own. */
export interface VariantAttributes {
  readonly variantCode: string;
  readonly attributeCodes: readonly string[];
}

export interface MissingAttribute {
  /** The class that requires it. */
  readonly classCode: string;
  readonly attributeCode: string;
  /** Null when it is missing on the item itself. */
  readonly variantCode: string | null;
}

/**
 * The attributes the item's class requires and that are missing, with where (ADR-0036 D3). A code
 * for both the item and its variants passes on the item's value, or on a value of every active
 * variant. An item without a class, or with one the pack no longer lists, misses nothing.
 */
export function missingRequired(
  definitions: ItemDefinitionTopics,
  item: {
    readonly itemClass: string | null;
    readonly attributeCodes: readonly string[];
    readonly activeVariants: readonly VariantAttributes[];
  },
): MissingAttribute[] {
  const itemClass = definitions.classes.find((candidate) => candidate.code === item.itemClass);
  const ownersByCode = new Map(
    definitions.attributes.map((attribute) => [attribute.code, attribute.appliesTo]),
  );
  if (!itemClass) {
    return [];
  }
  const classCode = itemClass.code;
  return itemClass.requiredAttributes.flatMap((attributeCode): MissingAttribute[] => {
    const owners = ownersByCode.get(attributeCode) ?? [];
    const appliesToItem = owners.includes('item');
    if (appliesToItem && item.attributeCodes.includes(attributeCode)) {
      return [];
    }
    const missingOnItem = { classCode, attributeCode, variantCode: null };
    if (!owners.includes('variant')) {
      return [missingOnItem];
    }
    if (item.activeVariants.length === 0) {
      return appliesToItem ? [missingOnItem] : [];
    }
    return item.activeVariants
      .filter((variant) => !variant.attributeCodes.includes(attributeCode))
      .map(({ variantCode }) => ({ classCode, attributeCode, variantCode }));
  });
}
