import type { CrosswalkRepository, ReferenceLookup } from './ports';

/** Record that a legacy key now has a new id (technical plan D33). */
export function recordCrosswalk(
  repo: CrosswalkRepository,
  tenantId: string,
  entry: { entity: string; legacyKey: string; newId: string; jobId: string },
): Promise<void> {
  return repo.put(tenantId, entry);
}

/** Resolve legacy keys to new ids. Keys never imported are left out of the result. */
export async function resolveLegacyKeys(
  repo: CrosswalkRepository,
  tenantId: string,
  entity: string,
  legacyKeys: string[],
): Promise<Map<string, string>> {
  const found = await repo.getMany(tenantId, entity, [...new Set(legacyKeys)]);
  return new Map([...found].map(([k, e]) => [k, e.newId]));
}

/** A reference lookup that treats every key already in the crosswalk as existing. */
export function crosswalkLookup(repo: CrosswalkRepository): ReferenceLookup {
  return {
    async findExisting(tenantId, entity, keys) {
      return new Set((await repo.getMany(tenantId, entity, keys)).keys());
    },
  };
}

/** A reference lookup that is satisfied when any of the given lookups knows the key. */
export function anyOfLookups(...lookups: ReferenceLookup[]): ReferenceLookup {
  return {
    async findExisting(tenantId, entity, keys) {
      const hits = new Set<string>();
      for (const l of lookups) for (const k of await l.findExisting(tenantId, entity, keys)) hits.add(k);
      return hits;
    },
  };
}

/** Fixed key sets per entity, for example the keys of a file validated in the same dry run. */
export function keySetLookup(sets: Record<string, Iterable<string>>): ReferenceLookup {
  const known = new Map(Object.entries(sets).map(([e, keys]) => [e, new Set(keys)]));
  return {
    async findExisting(_tenantId, entity, keys) {
      const have = known.get(entity);
      return new Set(keys.filter((k) => have?.has(k)));
    },
  };
}
