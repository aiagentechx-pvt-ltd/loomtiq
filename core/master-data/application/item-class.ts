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

/** Runs after the save's rows are stored, so it sees them. A refusal undoes the whole save. */
export async function assertRequiredAttributes(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics | undefined,
  item: Pick<ItemRecord, 'id' | 'itemClass'>,
): Promise<void> {
  if (item.itemClass === null) {
    return;
  }
  const variants = await findActiveVariants(tx, item.id);
  const values = await findCurrentValues(tx, [item.id]);
  const codesOf = (variantId: string | null) =>
    values.filter((value) => value.variantId === variantId).map((value) => value.attribute.code);
  const missing = missingRequired(suppliedDefinitions(definitions), {
    itemClass: item.itemClass,
    attributeCodes: codesOf(null),
    activeVariants: variants.map((variant) => ({
      variantCode: variant.code,
      attributeCodes: codesOf(variant.id),
    })),
  });
  refuseMissing(item.itemClass, missing);
}

function suppliedDefinitions(definitions: ItemDefinitionTopics | undefined): ItemDefinitionTopics {
  if (!definitions) {
    throw new Error('An item class cannot be saved: the host supplied no `definitions`.');
  }
  return definitions;
}

function refuseMissing(itemClass: string, missing: readonly MissingAttribute[]): void {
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
