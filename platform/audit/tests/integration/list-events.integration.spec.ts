import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import {
  appendAudit,
  listAuditEvents,
  withAuditedTransaction,
  type AuditActor,
  type EventQuery,
  type EventRule,
} from '../../src';

const database = useTestDatabase();
const resolver: ScopeResolver = {
  resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
};
const user: AuditActor = { type: 'user', id: uuidv7(), label: 'E-1' };
const system: AuditActor = { type: 'system', id: uuidv7(), label: 'system: job' };

const everything: EventRule[] = [
  {
    key: 'switch',
    module: 'm',
    entity: 'person',
    actions: ['update'],
    fields: ['branch'],
    subject: 'entity',
  },
  {
    key: 'created',
    module: 'm',
    entity: 'person',
    actions: ['insert'],
    excludeFields: ['note'],
    subject: 'entity',
  },
  { key: 'grant', module: 'm', entity: 'grant', subject: { field: 'person' } },
  { key: 'role', module: 'm', entity: 'role', subject: 'none' },
  { key: 'by', module: 'm', entity: 'act', subject: 'actor' },
];

type Change = Parameters<typeof appendAudit>[1];

describe('listAuditEvents', () => {
  const tenantA = uuidv7();
  const tenantB = uuidv7();
  const person = uuidv7();

  beforeEach(async () => {
    await database.reset();
  });

  function write(tenantId: string, actor: AuditActor, changes: Change[]): Promise<void> {
    return withAuditedTransaction(
      database.app,
      { tenantId, userId: actor.id, assignment: { level: 'corporate' } },
      resolver,
      actor,
      async (tx) => {
        for (const change of changes) {
          await appendAudit(tx, change);
        }
      },
    );
  }

  function read<T>(tenantId: string, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
    return withScopedTransaction(
      database.app,
      { tenantId, userId: user.id, assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  function query(overrides: Partial<EventQuery> = {}): EventQuery {
    return {
      rules: everything,
      from: new Date(Date.now() - 3_600_000),
      to: new Date(Date.now() + 3_600_000),
      limit: 50,
      offset: 0,
      ...overrides,
    };
  }

  function switched(entityId: string, from = 'a', to = 'b'): Change {
    return {
      module: 'm',
      entity: 'person',
      entityId,
      action: 'update',
      branchId: null,
      fields: [{ field: 'branch', before: from, after: to }],
    };
  }

  function inserted(entity: string, entityId: string, field: string, after: string): Change {
    return {
      module: 'm',
      entity,
      entityId,
      action: 'insert',
      branchId: null,
      fields: [{ field, after }],
    };
  }

  it('folds the rows of one record in one change set into one event, with the rule and the fields', async () => {
    await write(tenantA, user, [
      {
        module: 'm',
        entity: 'person',
        entityId: person,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'name', after: 'Ada' },
          { field: 'note', after: 'skip me' },
        ],
      },
      inserted('unrelated', uuidv7(), 'x', 'y'),
    ]);
    const page = await read(tenantA, (tx) => listAuditEvents(tx, query()));
    expect(page.total).toBe(1);
    const event = page.events[0];
    expect(event).toMatchObject({
      ruleKey: 'created',
      entity: 'person',
      entityId: person,
      actorType: 'user',
      actorLabel: 'E-1',
    });
    expect(event?.entries.map((entry) => entry.field)).toEqual(['name']);
    expect(event?.id).toBe(event?.entries[0]?.id);
  });

  it('pages and counts events in the database, newest first', async () => {
    for (let index = 0; index < 5; index += 1) {
      await write(tenantA, user, [
        {
          module: 'm',
          entity: 'person',
          entityId: uuidv7(),
          action: 'update',
          branchId: null,
          fields: [
            { field: 'branch', before: `b${index}`, after: `b${index + 1}` },
            { field: 'other', before: 'x', after: 'y' },
          ],
        },
      ]);
    }
    const first = await read(tenantA, (tx) => listAuditEvents(tx, query({ limit: 2 })));
    const second = await read(tenantA, (tx) => listAuditEvents(tx, query({ limit: 2, offset: 2 })));
    const last = await read(tenantA, (tx) => listAuditEvents(tx, query({ limit: 2, offset: 4 })));
    const beyond = await read(tenantA, (tx) => listAuditEvents(tx, query({ limit: 2, offset: 6 })));
    expect([first.total, second.total, last.total, beyond.total]).toEqual([5, 5, 5, 5]);
    expect([first, second, last, beyond].map((page) => page.events.length)).toEqual([2, 2, 1, 0]);
    const all = [...first.events, ...second.events, ...last.events];
    expect(new Set(all.map((event) => event.id)).size).toBe(5);
    const times = all.map((event) => event.occurredAt);
    expect(times).toEqual([...times].sort().reverse());
    // The sibling field is not a field of the rule, so it is not in the event.
    expect(all.every((event) => event.entries.length === 1)).toBe(true);
  });

  it('keeps only the events of the given subjects: by entity, actor and field, never by none', async () => {
    const other = uuidv7();
    await write(tenantA, user, [
      switched(person),
      inserted('grant', uuidv7(), 'person', other.toUpperCase()),
      inserted('role', uuidv7(), 'code', 'r'),
      inserted('act', uuidv7(), 'what', 'w'),
    ]);
    const keys = async (subjects: string[]) =>
      (await read(tenantA, (tx) => listAuditEvents(tx, query({ subjects })))).events
        .map((event) => event.ruleKey)
        .sort();
    expect(await keys([person])).toEqual(['switch']);
    expect(await keys([other])).toEqual(['grant']);
    expect(await keys([user.id.toUpperCase()])).toEqual(['by']);
    expect(await keys([person, other, user.id])).toEqual(['by', 'grant', 'switch']);
    expect(await keys([])).toEqual([]);
    expect(await keys(['nobody'])).toEqual([]);
    const unfiltered = await read(tenantA, (tx) => listAuditEvents(tx, query()));
    expect(unfiltered.events.map((event) => event.ruleKey).sort()).toEqual([
      'by',
      'grant',
      'role',
      'switch',
    ]);
  });

  it('does not take a system actor for a user subject', async () => {
    await write(tenantA, system, [inserted('act', uuidv7(), 'what', 'w')]);
    const found = await read(tenantA, (tx) =>
      listAuditEvents(tx, query({ subjects: [system.id] })),
    );
    expect(found).toEqual({ total: 0, events: [] });
    const plain = await read(tenantA, (tx) => listAuditEvents(tx, query()));
    expect(plain.events[0]?.actorType).toBe('system');
  });

  it('reads a range of instants and returns nothing for no rules', async () => {
    await write(tenantA, user, [switched(person)]);
    const [event] = (await read(tenantA, (tx) => listAuditEvents(tx, query()))).events;
    const at = new Date(event?.occurredAt ?? '');
    // The stored instant has microseconds and a Date has milliseconds, so the bounds are a millisecond apart.
    const exact = await read(tenantA, (tx) =>
      listAuditEvents(tx, query({ from: at, to: new Date(at.getTime() + 1) })),
    );
    expect(exact.total).toBe(1);
    const after = await read(tenantA, (tx) =>
      listAuditEvents(
        tx,
        query({ from: new Date(at.getTime() + 1), to: new Date(at.getTime() + 9) }),
      ),
    );
    expect(after.total).toBe(0);
    const before = await read(tenantA, (tx) =>
      listAuditEvents(tx, query({ from: new Date(0), to: new Date(at.getTime() - 1) })),
    );
    expect(before.total).toBe(0);
    expect(await read(tenantA, (tx) => listAuditEvents(tx, query({ rules: [] })))).toEqual({
      total: 0,
      events: [],
    });
  });

  it('reads only the tenant of the transaction', async () => {
    await write(tenantA, user, [switched(person)]);
    await write(tenantB, user, [switched(uuidv7())]);
    await write(tenantB, user, [switched(uuidv7())]);
    const a = await read(tenantA, (tx) => listAuditEvents(tx, query()));
    const b = await read(tenantB, (tx) => listAuditEvents(tx, query()));
    expect([a.total, b.total]).toEqual([1, 2]);
    expect(a.events[0]?.entityId).toBe(person);
    expect(b.events.map((event) => event.entityId)).not.toContain(person);
    const none = await read(uuidv7(), (tx) => listAuditEvents(tx, query()));
    expect(none.total).toBe(0);
  });
});
