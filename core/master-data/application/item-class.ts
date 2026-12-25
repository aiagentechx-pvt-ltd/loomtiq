import type { AppDatabase } from '@loomtiq/db';
import type { ItemDefinitionTopics } from '../domain/pack';
import { missingRequired, type MissingAttribute } from '../domain/required-attributes';
import {
  findVariantsByItemIds,
  type ItemRecord,
  type ItemVariantRecord,
} from '../infra/item-repository';
import { readCurrentValues, type ValuesOf } from './current-values';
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
  refuseMissing(await findMissing(tx, definitions, item));
}

/** As `assertItemComplete`, but only for what this variant lacks: the item's own gaps do not block it. */
export async function assertVariantComplete(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics | undefined,
  { item, variantCode }: { item: ClassedItem; variantCode: string },
): Promise<void> {
  const missing = await findMissing(tx, definitions, item);
  refuseMissing(missing.filter((attribute) => attribute.variantCode === variantCode));
}

async function findMissing(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics | undefined,
  item: ClassedItem,
): Promise<MissingAttribute[]> {
  if (item.itemClass === null) {
    return [];
  }
  const variants = await findVariantsByItemIds(tx, [item.id]);
  const valuesOf = await readCurrentValues(tx, [item.id]);
  return findMissingAttributes(suppliedDefinitions(definitions), item, { variants, valuesOf });
}

/** `missingRequired` for a stored item. `variants` may hold those of other items too. */
export function findMissingAttributes(
  definitions: ItemDefinitionTopics,
  item: ClassedItem,
  stored: { variants: readonly ItemVariantRecord[]; valuesOf: ValuesOf },
): MissingAttribute[] {
  const codesOf = (subjectId: string) => stored.valuesOf(subjectId).map(({ code }) => code);
  return missingRequired(definitions, {
    itemClass: item.itemClass,
    attributeCodes: codesOf(item.id),
    activeVariants: stored.variants
      .filter((variant) => variant.itemId === item.id && variant.active)
      .map((variant) => ({ variantCode: variant.code, attributeCodes: codesOf(variant.id) })),
  });
}

function suppliedDefinitions(definitions: ItemDefinitionTopics | undefined): ItemDefinitionTopics {
  if (!definitions) {
    throw new Error('The item class cannot be checked: the host supplied no `definitions`.');
  }
  return definitions;
}

function refuseMissing(missing: readonly MissingAttribute[]): void {
  if (missing.length === 0) {
    return;
  }
  throw invalidFields(
    missing.map(({ classCode, attributeCode, variantCode }) => ({
      field: `attributes.${attributeCode}`,
      message:
        variantCode === null
          ? `Class "${classCode}" requires attribute "${attributeCode}".`
          : `Class "${classCode}" requires attribute "${attributeCode}" on variant "${variantCode}".`,
    })),
  );
}
