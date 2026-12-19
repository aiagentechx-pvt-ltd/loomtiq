import { NotFoundException } from '@nestjs/common';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { WriteErrorCode } from '@loomtiq/write';
import { branchId, unitCodeOf, useFixtureDatabase } from './inventory-fixtures';
import { inventoryHttpController, inventoryHttpRequest } from './inventory-http-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const request = () => inventoryHttpRequest(branchId());
const encodeText = (text: string) => Buffer.from(text).toString('base64url');
const nulText = 'ab\u0000cd';

const refusedField = (field: string) =>
  expect.objectContaining({
    code: WriteErrorCode.invalid,
    fields: expect.arrayContaining([expect.objectContaining({ field })]),
  });

describe('inventory reads refuse input Postgres would reject', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it.each([
    ['36 dashes', encodeText('-'.repeat(36))],
    ['36 hex digits without dashes', encodeText('a'.repeat(36))],
  ])('#701 TC8 refuses a stock page token of %s with WRITE-001', async (_name, pageToken) => {
    await expect(
      inventoryHttpController(database).stock(request(), { pageSize: 50, pageToken }),
    ).rejects.toEqual(refusedField('pageToken'));
  });

  it('#701 TC8 refuses a ledger page token with a line id of 36 dashes with WRITE-001', async () => {
    const pageToken = encodeText(
      JSON.stringify({ postedAt: '2026-12-02T10:00:00.000Z', lineId: '-'.repeat(36) }),
    );
    await expect(
      inventoryHttpController(database).ledger(request(), {
        stockKeyId: uuidv7(),
        pageSize: 50,
        pageToken,
      }),
    ).rejects.toEqual(refusedField('pageToken'));
  });

  it('#701 TC8 refuses a stock search with a NUL character with WRITE-001', async () => {
    await expect(
      inventoryHttpController(database).stock(request(), { pageSize: 50, search: nulText }),
    ).rejects.toEqual(refusedField('search'));
  });

  it('#701 TC8 refuses a location type with a NUL character with WRITE-001', async () => {
    await expect(
      inventoryHttpController(database).locations(request(), { type: nulText }),
    ).rejects.toEqual(refusedField('type'));
  });

  it.each([['not-an-id'], ['-'.repeat(36)], ['a'.repeat(36)]])(
    '#701 TC9 answers a stock line asked for by %s as not found, not as a server error',
    async (stockKeyId) => {
      await expect(
        inventoryHttpController(database).stockLine(request(), stockKeyId),
      ).rejects.toBeInstanceOf(NotFoundException);
    },
  );
});
