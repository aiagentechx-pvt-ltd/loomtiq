import type {
  BeginResult,
  Channel,
  ConsentRecord,
  ConsentStatus,
  ConsentStore,
  IdempotencyStore,
  SendOutcome,
  Template,
  TemplateRepository,
} from './ports';

const scoped = (...parts: string[]): string => parts.join('\u0000');

export class InMemoryTemplateRepository implements TemplateRepository {
  private readonly templates = new Map<string, Template>();

  add(template: Template): this {
    this.templates.set(scoped(template.tenantId, template.key, template.language, template.channel), { ...template });
    return this;
  }

  async find(tenantId: string, key: string, language: string, channel: Channel): Promise<Template | null> {
    return this.templates.get(scoped(tenantId, key, language, channel)) ?? null;
  }
}

export class InMemoryConsentStore implements ConsentStore {
  private readonly records = new Map<string, ConsentRecord>();

  async get(tenantId: string, recipientId: string, channel: Channel): Promise<ConsentStatus | null> {
    return this.records.get(scoped(tenantId, recipientId, channel))?.status ?? null;
  }

  async set(record: ConsentRecord): Promise<void> {
    this.records.set(scoped(record.tenantId, record.recipientId, record.channel), { ...record });
  }
}

type Entry = { state: 'in_progress'; leaseUntil: number } | { state: 'completed'; outcome: SendOutcome };

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly entries = new Map<string, Entry>();

  async begin(tenantId: string, key: string, now: Date, leaseMs: number): Promise<BeginResult> {
    const id = scoped(tenantId, key);
    const existing = this.entries.get(id);
    if (existing?.state === 'completed') return { state: 'completed', outcome: existing.outcome };
    if (existing && existing.leaseUntil > now.getTime()) {
      return { state: 'in_progress', retryAfterMs: existing.leaseUntil - now.getTime() };
    }
    this.entries.set(id, { state: 'in_progress', leaseUntil: now.getTime() + leaseMs });
    return { state: 'started' };
  }

  async complete(tenantId: string, key: string, outcome: SendOutcome): Promise<void> {
    this.entries.set(scoped(tenantId, key), { state: 'completed', outcome });
  }

  async release(tenantId: string, key: string): Promise<void> {
    this.entries.delete(scoped(tenantId, key));
  }
}
