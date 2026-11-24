import {
  WriteError,
  WriteErrorCode,
  fieldsFromIssues,
  writeFailureSchema,
  writeSuccessSchema,
} from '../src';

describe('write envelope', () => {
  it('numbers validation, not found, and conflict', () => {
    expect(new WriteError(WriteErrorCode.invalid, 'The request is not valid.').status).toBe(400);
    expect(new WriteError(WriteErrorCode.notFound, 'The record was not found.').status).toBe(404);
    const conflict = new WriteError(WriteErrorCode.conflict, 'Your save was not applied.', {
      conflict: {
        version: 2,
        changedBy: { type: 'integration', displayName: 'ERP integration' },
        changedAt: '2026-10-26T03:44:00.000Z',
        server: { id: 'row', version: 2 },
      },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.toBody().code).toBe('WRITE-003');
    expect(writeFailureSchema.parse(conflict.toBody()).conflict?.changedBy.displayName).toBe(
      'ERP integration',
    );
    expect(conflict.toBody()).not.toHaveProperty('whereUsed');
  });

  it('numbers a where-used block separately from a version conflict', () => {
    const inUse = new WriteError(WriteErrorCode.inUse, 'This record is still in use.', {
      whereUsed: [
        {
          key: 'organisation-1:probe.block',
          label: 'This organisation is on 1 block use (Use A).',
        },
      ],
    });
    expect(inUse.status).toBe(409);
    expect(inUse.code).toBe('WRITE-004');
    const body = writeFailureSchema.parse(inUse.toBody());
    expect(body.whereUsed).toEqual([
      {
        key: 'organisation-1:probe.block',
        label: 'This organisation is on 1 block use (Use A).',
      },
    ]);
    expect(body).not.toHaveProperty('conflict');
    expect(writeSuccessSchema.parse({ data: { id: 'organisation-1' } })).toEqual({
      data: { id: 'organisation-1' },
    });
    expect(
      writeSuccessSchema.parse({
        data: { id: 'organisation-1' },
        whereUsed: [
          {
            key: 'organisation-1:probe.warn',
            label: 'This organisation is on 1 warn use (Use W).',
          },
        ],
      }).whereUsed?.[0]?.key,
    ).toBe('organisation-1:probe.warn');
  });

  it('lists each field and message', () => {
    const fields = fieldsFromIssues([
      { path: ['code'], message: 'Code is required.' },
      { path: ['lines', 0, 'qty'], message: 'Quantity must be a whole number.' },
      { path: [], message: 'The request is not valid.' },
    ]);
    expect(fields).toEqual([
      { field: 'code', message: 'Code is required.' },
      { field: 'lines[0].qty', message: 'Quantity must be a whole number.' },
      { field: 'body', message: 'The request is not valid.' },
    ]);
  });
});
