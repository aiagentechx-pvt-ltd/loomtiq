import { InMemoryObjectStorage } from '@loomtiq/files';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { ReceivingDepthController } from '../../api/receiving-depth.controller';
import { permissions } from '../../index';
import {
  ALL_KEYS,
  createSeries,
  database,
  home,
  HOST_BUSINESS_DATE,
  requestAt,
} from './command-fixture';
import { hostOptions } from './parts-desk';
import { closingOf, partlyReceived, REST_REASON } from './rest-fixture';

const SAVE = 'purchasing.goods-receipt.save';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

describe('the route that closes a rest', () => {
  let controller: ReceivingDepthController;

  beforeEach(async () => {
    await createSeries(home());
    controller = new ReceivingDepthController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: { ...hostOptions().ports, restClosureReasons: () => [REST_REASON] },
      storage: new InMemoryObjectStorage(),
      businessDateOf: () => Promise.resolve(HOST_BUSINESS_DATE),
    });
  });

  /** A delivery with 4 still expected, and a closing of them. */
  async function restToClose() {
    const { expectedReceiptId: id } = await partlyReceived('82', '4');
    return { id, body: await closingOf(id, '4') };
  }

  it('#2103 TC2 refuses a body for another delivery than the one in the address', async () => {
    const { body } = await restToClose();

    await expect(
      controller.closeExpectedReceiptRest(requestAt(home().branch.id), uuidv7(), body),
    ).rejects.toMatchObject({ status: 400, fields: [{ field: 'expectedReceiptId' }] });
  });

  it('#2103 TC3 answers a clerk with the result of the command', async () => {
    const { id, body } = await restToClose();

    const closed = await controller.closeExpectedReceiptRest(
      requestAt(home().branch.id, [SAVE]),
      id,
      body,
    );

    expect(closed.data).toEqual({
      commandId: body.commandId,
      expectedReceiptId: id,
      version: body.expectedVersion + 1,
      status: 'received',
    });
  });

  it('#2103 TC4 refuses a user without the key', async () => {
    const { id, body } = await restToClose();
    const granted = ALL_KEYS.filter((key) => key !== SAVE);

    await expect(
      controller.closeExpectedReceiptRest(requestAt(home().branch.id, granted), id, body),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('#2103 TC6 refuses a decision that needs goods, naming the field', async () => {
    const { id, body } = await restToClose();
    const lines = body.lines.map((line) => ({ ...line, decision: 'return' }));

    await expect(
      controller.closeExpectedReceiptRest(requestAt(home().branch.id), id, { ...body, lines }),
    ).rejects.toMatchObject({ status: 400, fields: [{ field: 'lines[0].decision' }] });
  });
});
