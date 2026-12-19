import { describe, expect, it } from 'vitest';
import { mapWriteFailure } from './write-errors';

const known = ['code', 'title'];

describe('write failure mapping', () => {
  it('maps WRITE-001 onto known fields', () => {
    expect(
      mapWriteFailure(
        {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'code', message: 'Code is already in use.' }],
        },
        known,
      ),
    ).toEqual({
      kind: 'fields',
      fieldErrors: [{ field: 'code', message: 'Code is already in use.' }],
    });
  });

  it('keeps an unknown field on the summary', () => {
    expect(
      mapWriteFailure(
        {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'customer', message: 'Customer is required.' }],
        },
        known,
      ),
    ).toEqual({
      kind: 'summary',
      fieldErrors: [],
      summary: 'The request is not valid.',
    });
  });

  it('uses the summary for WRITE-002 and a conflict without a body', () => {
    expect(
      mapWriteFailure({ code: 'WRITE-002', message: 'The record was not found.' }, known).kind,
    ).toBe('summary');
    expect(
      mapWriteFailure({ code: 'WRITE-003', message: 'Your save was not applied.' }, known),
    ).toMatchObject({
      kind: 'summary',
      summary: 'Your save was not applied.',
    });
  });

  it('recognises WRITE-003 when the conflict body is present', () => {
    expect(
      mapWriteFailure(
        {
          code: 'WRITE-003',
          message: 'Your save was not applied.',
          conflict: {
            version: 8,
            changedBy: { type: 'integration', displayName: 'Sync integration' },
            changedAt: '2026-10-26T03:44:00.000Z',
            server: { title: 'Harbour' },
          },
        },
        known,
      ).kind,
    ).toBe('conflict');
  });
});
