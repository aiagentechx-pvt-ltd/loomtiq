import { AUDIT_RECORD_HISTORY_READ } from '../src/domain/constants';
import { fieldsToStore } from '../src/domain/changes';
import { decodeHistoryCursor, encodeHistoryCursor } from '../src/domain/cursor';
import { AuditInputError } from '../src/domain/errors';
import { parseHistoryLimit } from '../src/domain/history';
import { MAX_AUDIT_VALUE_BYTES } from '../src/domain/constants';
import { sameAuditValue } from '../src/domain/values';
import { denyAllHistoryAuthorizer, unwiredScopeResolver } from '../src/api/authorizer';

describe('audit field changes', () => {
  it('drops equal updates and keeps an explicit JSON null on insert', () => {
    expect(
      fieldsToStore('update', [
        { field: 'name', before: 'a', after: 'b' },
        { field: 'code', before: { z: 1, a: 2 }, after: { a: 2, z: 1 } },
        { field: 'note', before: undefined, after: undefined },
      ]).map((field) => field.field),
    ).toEqual(['name']);

    const inserted = fieldsToStore('insert', [{ field: 'note', after: null }]);
    expect(inserted).toEqual([{ field: 'note', after: null }]);
    expect(sameAuditValue(undefined, null)).toBe(false);
  });

  it('rejects a duplicate field, a huge value, and a non-finite number', () => {
    expect(() =>
      fieldsToStore('update', [
        { field: 'name', before: 'a', after: 'b' },
        { field: 'name', before: 'a', after: 'c' },
      ]),
    ).toThrow(AuditInputError);

    const huge = 'x'.repeat(MAX_AUDIT_VALUE_BYTES);
    expect(() => fieldsToStore('insert', [{ field: 'note', after: huge }])).toThrow(
      /larger than 8192/,
    );
    expect(() =>
      fieldsToStore('insert', [{ field: 'note', after: Number.POSITIVE_INFINITY }]),
    ).toThrow(AuditInputError);
  });

  it('pages with a keyset cursor and a bounded limit', () => {
    const occurredAt = '2026-10-26T17:55:00.123456Z';
    const id = '018f3c2a-6c2e-7a3a-8b3a-9c0d1e2f3a4b';
    expect(decodeHistoryCursor(encodeHistoryCursor(occurredAt, id))).toEqual({ occurredAt, id });
    expect(() => decodeHistoryCursor('%%%')).toThrow(AuditInputError);
    expect(parseHistoryLimit(undefined)).toBe(50);
    expect(parseHistoryLimit('100')).toBe(100);
    expect(() => parseHistoryLimit('101')).toThrow(AuditInputError);
    expect(() => parseHistoryLimit(0)).toThrow(AuditInputError);
  });

  it('exports the permission name and denies every read', async () => {
    expect(AUDIT_RECORD_HISTORY_READ).toBe('audit.record_history.read');
    await expect(
      denyAllHistoryAuthorizer.authorize({
        module: 'master-data',
        entity: 'style',
        entityId: '018f3c2a-6c2e-7a3a-8b3a-9c0d1e2f3a4b',
      }),
    ).resolves.toBeNull();
    await expect(
      unwiredScopeResolver.resolve({
        tenantId: '018f3c2a-6c2e-7a3a-8b3a-9c0d1e2f3a4b',
        userId: '018f3c2a-6c2e-7a3a-8b3a-9c0d1e2f3a4c',
        assignment: { level: 'corporate' },
      }),
    ).rejects.toThrow('The scope resolver is wired with sign-in.');
  });
});
