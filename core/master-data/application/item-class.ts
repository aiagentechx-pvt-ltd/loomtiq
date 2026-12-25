import type { AppDatabase } from '@loomtiq/db';
import type { ItemDefinitionTopics } from '../domain/pack';
import { missingRequired, type MissingAttribute } from '../domain/required-attributes';
import { findCurrentValues } from '../infra/attribute-value-repository';
import { findActiveVariants, type ItemRecord } from '../infra/item-repository';
import { invalid, invalidFields } from './deps';

/** The class must be one the host's packs list. No class needs no definitions. */
export function assertKnownClass(
  definitions: ItemDefinitionTopics | undefined,
  itemClass: string | null,
): void {
  if (itemClass === null) {
    return;
  }
  if (!suppliedDefinitions(definitions).classes.some((candidate) => candidate.code === itemClass)) {
    throw invalid('itemClass', `Item class "${itemClass}" is not defined.`);
  }
}

type ClassedItem = Pick<ItemRecord, 'id' | 'itemClass'>;

/** Runs after the save's rows are stored, so it sees them. A refusal undoes the whole save. */
export async function assertItemComplete(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics | undefined,
  item: ClassedItem,
): Promise<void> {
  refuseMissing(item.itemClass, await findMissing(tx, definitions, item));
}

/** As `assertItemComplete`, but only for what this variant lacks: the item's own gaps do not block it. */
export async function assertVariantComplete(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics | undefined,
  { item, variantCode }: { item: ClassedItem; variantCode: string },
): Promise<void> {
  const missing = await findMissing(tx, definitions, item);
  refuseMissing(
    item.itemClass,
    missing.filter((attribute) => attribute.variantCode === variantCode),
  );
}

async function findMissing(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics | undefined,
  item: ClassedItem,
): Promise<MissingAttribute[]> {
  if (item.itemClass === null) {
    return [];
  }
  const variants = await findActiveVariants(tx, item.id);
  const values = await findCurrentValues(tx, [item.id]);
  const codesOf = (variantId: string | null) =>
    values.filter((value) => value.variantId === variantId).map((value) => value.attribute.code);
  return missingRequired(suppliedDefinitions(definitions), {
    itemClass: item.itemClass,
    attributeCodes: codesOf(null),
    activeVariants: variants.map((variant) => ({
      variantCode: variant.code,
      attributeCodes: codesOf(variant.id),
    })),
  });
}

function suppliedDefinitions(definitions: ItemDefinitionTopics | undefined): ItemDefinitionTopics {
  if (!definitions) {
    throw new Error('An item class cannot be saved: the host supplied no `definitions`.');
  }
  return definitions;
}

function refuseMissing(itemClass: string | null, missing: readonly MissingAttribute[]): void {
  if (missing.length === 0) {
    return;
  }
  throw invalidFields(
    missing.map(({ attributeCode, variantCode }) => ({
      field: `attributes.${attributeCode}`,
      message:
        variantCode === null
          ? `Class "${itemClass}" requires attribute "${attributeCode}".`
          : `Class "${itemClass}" requires attribute "${attributeCode}" on variant "${variantCode}".`,
    })),
  );
}
