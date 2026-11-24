import type { AppDatabase } from '@loomtiq/db';
import type { WhereUsedItem } from './envelope';

/** Dialog sample size when a caller does not pass one. */
export const WHERE_USED_DEFAULT_SAMPLE = 5;

/** Hard cap for a provider sample. Larger requests are clamped to this. */
export const WHERE_USED_MAX_SAMPLE = 20;

const MODULE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ENTITY_NAME = /^[a-z][a-z0-9_]*$/;
const PROVIDER_ID = /^[a-z][a-z0-9]*([.-][a-z0-9]+)*$/;

/** The row being deactivated or removed. The id comes from the loaded record. */
export interface WhereUsedSubject {
  readonly module: string;
  readonly entity: string;
  readonly id: string;
}

export interface WhereUsedSubjectType {
  readonly module: string;
  readonly entity: string;
}

export interface WhereUsedLookup {
  readonly tx: AppDatabase;
  readonly subject: WhereUsedSubject;
  readonly sampleLimit: number;
}

export interface WhereUsedSample {
  readonly id: string;
  readonly label: string;
}

export interface WhereUsedLookupResult {
  readonly count: number;
  readonly sample: readonly WhereUsedSample[];
  readonly message: string;
}

/**
 * A module counts rows in its own schema. Severity is fixed here.
 * `subjects` are the records this count can block or warn.
 */
export interface WhereUsedProvider {
  readonly id: string;
  readonly module: string;
  readonly subjects: readonly WhereUsedSubjectType[];
  readonly severity: 'block' | 'warn';
  lookup(input: WhereUsedLookup): Promise<WhereUsedLookupResult>;
}

/** A provider hit kept inside the pipeline. The HTTP body uses `WhereUsedItem` only. */
export interface WhereUsedHit {
  readonly providerId: string;
  readonly module: string;
  readonly severity: 'block' | 'warn';
  readonly count: number;
  readonly sample: readonly WhereUsedSample[];
  readonly message: string;
  readonly subjectId: string;
}

/**
 * Host-owned list of providers. Same id and same definition is ignored.
 * Same id and a different definition throws at startup.
 */
export class WhereUsedRegistry {
  private readonly providers = new Map<string, WhereUsedProvider>();

  register(providers: readonly WhereUsedProvider[]): void {
    for (const provider of providers) {
      assertProvider(provider);
      const existing = this.providers.get(provider.id);
      if (existing && definitionKey(existing) !== definitionKey(provider)) {
        throw new Error(`Where-used provider ${provider.id} is already registered.`);
      }
      if (!existing) {
        this.providers.set(provider.id, provider);
      }
    }
  }

  forSubject(subject: WhereUsedSubjectType): readonly WhereUsedProvider[] {
    return [...this.providers.values()].filter((provider) =>
      provider.subjects.some(
        (item) => item.module === subject.module && item.entity === subject.entity,
      ),
    );
  }
}

/**
 * Run matching providers one after another on `tx`. A count of zero is omitted.
 * The sample is truncated to the limit. A provider error fails the whole check.
 */
export async function collectWhereUsed(
  tx: AppDatabase,
  registry: WhereUsedRegistry,
  subject: WhereUsedSubject,
  sampleLimit: number = WHERE_USED_DEFAULT_SAMPLE,
): Promise<readonly WhereUsedHit[]> {
  const limit = clampSampleLimit(sampleLimit);
  const hits: WhereUsedHit[] = [];
  for (const provider of registry.forSubject(subject)) {
    const result = await provider.lookup({ tx, subject, sampleLimit: limit });
    if (!Number.isInteger(result.count) || result.count < 0) {
      throw new Error(`Where-used provider ${provider.id} returned an invalid count.`);
    }
    if (result.count === 0) {
      continue;
    }
    if (result.message.trim() === '') {
      throw new Error(`Where-used provider ${provider.id} returned no message.`);
    }
    hits.push({
      providerId: provider.id,
      module: provider.module,
      severity: provider.severity,
      count: result.count,
      sample: result.sample.slice(0, limit),
      message: result.message,
      subjectId: subject.id,
    });
  }
  return hits;
}

/** Public rows. `key` is `<subject id>:<provider id>`. `label` is the provider message. */
export function whereUsedItems(hits: readonly WhereUsedHit[]): WhereUsedItem[] {
  return hits.map((hit) => ({
    key: `${hit.subjectId}:${hit.providerId}`,
    label: hit.message,
  }));
}

export function clampSampleLimit(sampleLimit: number): number {
  if (!Number.isInteger(sampleLimit) || sampleLimit < 1) {
    throw new Error('Where-used sampleLimit must be a positive whole number.');
  }
  return Math.min(sampleLimit, WHERE_USED_MAX_SAMPLE);
}

function assertProvider(provider: WhereUsedProvider): void {
  if (!PROVIDER_ID.test(provider.id)) {
    throw new Error(`Where-used provider id ${JSON.stringify(provider.id)} is not a stable name.`);
  }
  if (!MODULE_NAME.test(provider.module)) {
    throw new Error(`Where-used provider ${provider.id} has an invalid module.`);
  }
  if (provider.severity !== 'block' && provider.severity !== 'warn') {
    throw new Error(`Where-used provider ${provider.id} has an invalid severity.`);
  }
  if (provider.subjects.length === 0) {
    throw new Error(`Where-used provider ${provider.id} has no subject.`);
  }
  for (const subject of provider.subjects) {
    if (!MODULE_NAME.test(subject.module) || !ENTITY_NAME.test(subject.entity)) {
      throw new Error(`Where-used provider ${provider.id} has an invalid subject.`);
    }
  }
  if (typeof provider.lookup !== 'function') {
    throw new Error(`Where-used provider ${provider.id} has no lookup.`);
  }
}

function definitionKey(provider: WhereUsedProvider): string {
  const subjects = provider.subjects
    .map((subject) => `${subject.module}.${subject.entity}`)
    .sort()
    .join(',');
  return `${provider.module}|${provider.severity}|${subjects}`;
}
