import {
  CommandNotJudgedError,
  WriteError,
  WriteErrorCode,
  fieldsFromIssues,
  readCommandRefusal,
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

function answer(status: number, body: unknown) {
  return { status, json: () => Promise.resolve(body) };
}

describe('the answer to a refused command', () => {
  it.each([
    [400, 'WRITE-001'],
    [404, 'WRITE-002'],
    [409, 'WRITE-003'],
    [409, 'WRITE-004'],
    [422, 'insufficient_stock'],
  ])('#967 TC3 a %i with code %s is the server judging the command', async (status, code) => {
    const body = { code, message: 'Refused.' };

    expect(await readCommandRefusal(answer(status, body))).toEqual(body);
  });

  it.each([
    [401, { code: 'AUTH-007', message: 'Session ended.' }],
    [403, { code: 'AUTH-005', message: 'Not allowed.' }],
  ])('#967 TC2 a %i turns the command away before it is judged', async (status, body) => {
    await expect(readCommandRefusal(answer(status, body))).rejects.toMatchObject({
      outcome: 'notJudged',
      status,
      message: body.message,
    });
  });

  it('#420 TC5 a retryable conflict does not judge the command, so its id is kept', async () => {
    const body = { code: 'write_conflict_retry', message: 'Not saved. Try again.' };

    await expect(readCommandRefusal(answer(409, body))).rejects.toMatchObject({
      outcome: 'notJudged',
      status: 409,
      message: body.message,
    });
  });

  it('#975 TC1 an id that was used with another body means that its first send was saved', async () => {
    const body = { code: 'idempotency_conflict', message: 'Used with different content.' };

    await expect(readCommandRefusal(answer(409, body))).rejects.toMatchObject({
      outcome: 'alreadySaved',
      status: 409,
    });
  });

  it('#1128 TC3 a command over the size limit is refused, so its id is dropped', async () => {
    const body = { code: 'command_too_large', message: 'This document is too large to save.' };

    await expect(readCommandRefusal(answer(413, body))).resolves.toEqual(body);
  });

  it.each([
    ['with no code', { statusCode: 413, message: 'request entity too large' }],
    ['with the code of a proxy', { code: 'too_big', message: 'Too big.' }],
  ])('#1128 TC3 a 413 %s leaves the outcome unknown', async (_name, body) => {
    await expect(readCommandRefusal(answer(413, body))).rejects.toMatchObject({
      outcome: 'unknown',
      status: 413,
    });
  });

  it.each([
    ['a 500 with a code', answer(500, { code: 'WRITE-001', message: 'Failed.' })],
    ['a 404 with no code', answer(404, { statusCode: 404, message: 'Cannot POST /v1/x' })],
    [
      'a 504 that is not JSON',
      { status: 504, json: () => Promise.reject(new SyntaxError('not JSON')) },
    ],
  ])('#967 TC1 %s leaves the outcome unknown', async (_name, response) => {
    const failure = await readCommandRefusal(response).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CommandNotJudgedError);
    expect(failure).toMatchObject({ outcome: 'unknown', status: response.status });
  });
});
