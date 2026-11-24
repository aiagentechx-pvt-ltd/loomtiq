import {
  collectWhereUsed,
  WhereUsedRegistry,
  WriteError,
  WriteErrorCode,
  whereUsedItems,
  writeErrorMessage,
  type WhereUsedProvider,
} from '@loomtiq/write';
import type { AppDatabase } from '@loomtiq/db';
import {
  countActiveChildren,
  countActiveConversionsUsing,
  sampleActiveChildren,
  sampleActiveConversionsUsing,
} from '../infra/repository';

/** A place that still has active places below it cannot be made inactive. */
export const placeChildrenProvider: WhereUsedProvider = {
  id: 'reference.place-children',
  module: 'reference',
  subjects: [{ module: 'reference', entity: 'place' }],
  severity: 'block',
  lookup: async ({ tx, subject, sampleLimit }) => {
    const count = await countActiveChildren(tx, subject.id);
    return {
      count,
      sample: count === 0 ? [] : await sampleActiveChildren(tx, subject.id, sampleLimit),
      message: `${count} active places sit below it.`,
    };
  },
};

/** A unit that an active conversion still uses cannot be made inactive. */
export const unitConversionsProvider: WhereUsedProvider = {
  id: 'reference.unit-conversions',
  module: 'reference',
  subjects: [{ module: 'reference', entity: 'unit_of_measure' }],
  severity: 'block',
  lookup: async ({ tx, subject, sampleLimit }) => {
    const count = await countActiveConversionsUsing(tx, subject.id);
    return {
      count,
      sample: count === 0 ? [] : await sampleActiveConversionsUsing(tx, subject.id, sampleLimit),
      message: `${count} active item unit conversions use it.`,
    };
  },
};

export const referenceWhereUsedProviders: readonly WhereUsedProvider[] = [
  placeChildrenProvider,
  unitConversionsProvider,
];

/** A registry holding only this module's providers, for hosts that have not built a shared one. */
export function referenceWhereUsedRegistry(): WhereUsedRegistry {
  const registry = new WhereUsedRegistry();
  registry.register(referenceWhereUsedProviders);
  return registry;
}

const own = referenceWhereUsedRegistry();

/**
 * Run before a record is made inactive. A blocking use is `WRITE-004` with the where-used rows, and
 * the write rolls back. With no registry the module's own providers run. A shared registry must
 * already hold them (`ReferenceModule.register` adds them).
 */
export async function assertNotInUse(
  tx: AppDatabase,
  registry: WhereUsedRegistry | undefined,
  subject: { entity: 'place' | 'unit_of_measure'; id: string },
): Promise<void> {
  const subjectType = { module: 'reference', entity: subject.entity, id: subject.id };
  const hits = await collectWhereUsed(tx, registry ?? own, subjectType);
  if (hits.some((hit) => hit.severity === 'block')) {
    throw new WriteError(WriteErrorCode.inUse, writeErrorMessage(WriteErrorCode.inUse), {
      whereUsed: whereUsedItems(hits),
    });
  }
}
