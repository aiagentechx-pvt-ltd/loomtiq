import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { deriveCommandId, executeCommand, type CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { createInspectionRequestCommand, readStockKeysInOpenRequest } from '../../index';
import { decideWith, decisionBodyAt } from './decide-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
  outputBody,
  ports,
  requestBody,
} from './request-fixtures';

const clerk = () => home().users.corporate;
const branch = () => branchOf(home(), 0);

const namedAmong = (
  stockKeyIds: readonly string[],
  { branchId = branch().id, user = clerk() } = {},
) => asUser(database, user, (tx) => readStockKeysInOpenRequest(tx, { branchId, stockKeyIds }));

describe('stock keys in an open request', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branch().companyId);
  });

  async function openRequestOnOneKey() {
    const stockKeyId = uuidv7();
    const { data: created } = await create(clerk(), requestBody({ stockKeyId }));
    return { stockKeyId, requestId: created.requestId };
  }

  /** Makes a request on the key and asks for the key in one transaction, as a report of output does. */
  async function namedAfterCreateOn(stockKeyId: string): Promise<ReadonlySet<string>> {
    let named: ReadonlySet<string> = new Set();
    const report: CommandDefinition<{ commandId: string }, { commandId: string }> = {
      module: 'peer',
      name: 'report_output',
      permission: { kind: 'authenticated' },
      schema: z.object({ commandId: z.uuid() }),
      commandId: (input) => input.commandId,
      resultSchema: z.object({ commandId: z.uuid() }),
      handle: async ({ tx, input, executeNested }) => {
        await executeNested(
          createInspectionRequestCommand({
            branchId: branch().id,
            companyId: branch().companyId,
            ports,
          }),
          outputBody({ commandId: deriveCommandId(input.commandId, 'request'), stockKeyId }),
        );
        named = await readStockKeysInOpenRequest(tx, {
          branchId: branch().id,
          stockKeyIds: [stockKeyId],
        });
        const reported = {
          entity: 'peer',
          entityId: input.commandId,
          action: 'insert' as const,
          branchId: branch().id,
          fields: [{ field: 'state', after: 'reported' }],
        };
        return { result: input, auditedRows: [reported] };
      },
    };

    await executeCommand(await callerOf(clerk()), report, { commandId: uuidv7() });
    return named;
  }

  it('#1869 TC1 gives the keys that open requests name, as their own key or on a handling unit', async () => {
    const { stockKeyId } = await openRequestOnOneKey();
    const { stockKeys } = await createUnitRequest(clerk(), {
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-2', lineId: 'L-1' },
    });
    const [firstUnit, secondUnit] = stockKeys.map((unit) => unit.stockKeyId);
    if (firstUnit === undefined || secondUnit === undefined) {
      throw new Error('the request needs two units');
    }

    expect(await namedAmong([stockKeyId, firstUnit, uuidv7(), secondUnit])).toEqual(
      new Set([stockKeyId, firstUnit, secondUnit]),
    );
  });

  it('#1869 TC1 gives a key back as it was asked, in capitals too', async () => {
    const { stockKeyId } = await openRequestOnOneKey();
    const inCapitals = stockKeyId.toUpperCase();

    expect(await namedAmong([inCapitals])).toEqual(new Set([inCapitals]));
  });

  it('#1869 TC2 leaves out the key of a request that is decided', async () => {
    const { stockKeyId, requestId } = await openRequestOnOneKey();
    await decideWith(fakeStatusPort(), decisionBodyAt(1)(requestId));

    expect(await namedAmong([stockKeyId])).toEqual(new Set());
  });

  it('#1869 TC3 gives the key of a request that the same transaction has just made', async () => {
    const stockKeyId = uuidv7();

    expect(await namedAfterCreateOn(stockKeyId)).toEqual(new Set([stockKeyId]));
  });

  it('#1869 TC4 leaves out the key of a request of another branch', async () => {
    const { stockKeyId } = await openRequestOnOneKey();

    expect(await namedAmong([stockKeyId], { branchId: branchOf(home(), 1).id })).toEqual(new Set());
  });

  it('#1869 TC4 leaves out the key of a request of another tenant', async () => {
    const { stockKeyId } = await openRequestOnOneKey();
    const [, otherTenant] = database.fixture.tenants;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await namedAmong([stockKeyId], { user: otherTenant.users.corporate })).toEqual(
      new Set(),
    );
  });

  it('#1869 TC5 gives nothing when no key is asked', async () => {
    await openRequestOnOneKey();

    expect(await namedAmong([])).toEqual(new Set());
  });
});
