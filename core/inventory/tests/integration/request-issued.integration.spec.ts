import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  issueAgainstRequestCommand,
  readMaterialRequest,
  readMaterialRequestInTransaction,
  readRequestReservations,
  readRequestReservationsInTransaction,
  type InventoryPorts,
  type RequestIssued,
} from '../../index';
import { movement } from '../../infra/schema';
import { allocate, raise, receive, reservedAt } from './allocation-fixtures';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  seedItem,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, materialRequestController } from './inventory-http-fixture';
import { stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

type RequestIssuedPort = NonNullable<InventoryPorts['requestIssued']>;

const withIssue = new Set(['inventory.issue-production.save']);
const servedDocument = { type: 'doc_a', id: uuidv7(), code: 'DOC-1' };

/** A request for 4 kg of one item, with its stock held. */
async function heldRequest(forDocument: typeof servedDocument | null = servedDocument) {
  const itemId = await seedItem({ unit: 'KGM' });
  const keyId = await receive(itemId, '10');
  const raised = await raise([{ itemId, value: '4' }], forDocument);
  const [reservationId = ''] = await allocate(raised.lineIds);
  return { ...raised, keyId, reservationId };
}

function issueBody(held: { requestId: string; reservationId: string }) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-11',
    materialRequestId: held.requestId,
    lines: [{ reservationId: held.reservationId, quantity: { value: '1.5', unit: 'KGM' } }],
  };
}

async function issueWith(requestIssued: RequestIssuedPort, body: ReturnType<typeof issueBody>) {
  return executeCommand(
    await callerOf(clerk(), withIssue),
    issueAgainstRequestCommand({ branchId: branchId(), ports: { ...ports, requestIssued } }),
    body,
  );
}

/** A port that remembers what it was told. */
function listening() {
  const heard: RequestIssued[] = [];
  const requestIssued: RequestIssuedPort = async (_tx, event) => {
    heard.push(event);
  };
  return { heard, requestIssued };
}

describe('the owner of a material request hears of an issue', () => {
  beforeAll(seedMaterialRequestSeries);

  it('#1477 TC1 is told once, with the document of the request and who issued', async () => {
    const held = await heldRequest();
    const { heard, requestIssued } = listening();

    const { data: issued } = await issueWith(requestIssued, issueBody(held));

    expect(heard).toEqual([
      {
        materialRequestId: held.requestId,
        forDocument: servedDocument,
        movementId: issued.movementId,
        stamp: expect.objectContaining({ tenantId: clerk().tenantId, actorId: clerk().id }),
      },
    ]);
  });

  it('#1477 TC1 is told of a request that names no document', async () => {
    const held = await heldRequest(null);
    const { heard, requestIssued } = listening();

    await issueWith(requestIssued, issueBody(held));

    expect(heard.map((event) => event.forDocument)).toEqual([null]);
  });

  it('#1477 TC2 posts nothing when the owner refuses the issue', async () => {
    const held = await heldRequest();
    const movementsBefore = await countRows(movement);

    await expect(
      issueWith(() => Promise.reject(new Error('The order is closed.')), issueBody(held)),
    ).rejects.toThrow('The order is closed.');

    expect(await countRows(movement)).toBe(movementsBefore);
    expect(await balanceOf(held.keyId)).toBe('10.000000');
    expect(await reservedAt(database, held.keyId)).toBe('4.000000');
  });

  it('#1477 TC3 is not told again when the same command is sent again', async () => {
    const held = await heldRequest();
    const { heard, requestIssued } = listening();
    const body = issueBody(held);

    const first = await issueWith(requestIssued, body);
    const again = await issueWith(requestIssued, body);

    expect(again.data).toEqual(first.data);
    expect(heard).toHaveLength(1);
  });

  it('#1477 TC6 is told of an issue made through the route', async () => {
    const held = await heldRequest();
    const { heard, requestIssued } = listening();
    const controller = materialRequestController(database, {
      ports: { ...ports, ...stockReadPorts(), requestIssued },
    });

    await controller.issue(inventoryHttpRequest(branchId()), issueBody(held));

    expect(heard.map((event) => event.materialRequestId)).toEqual([held.requestId]);
  });

  it('#1477 TC7 reads the issued quantity of each line inside the transaction of the issue', async () => {
    const held = await heldRequest();
    let issuedInside: string[] = [];
    let issuedOutside: string[] = [];

    await issueWith(async (tx, { materialRequestId }) => {
      const inside = await readMaterialRequestInTransaction(tx, ports, materialRequestId);
      const outside = await readMaterialRequest(
        stockReaderOf(database, clerk()),
        stockReadPorts(),
        materialRequestId,
      );
      issuedInside = inside?.lines.map((line) => line.issued.value) ?? [];
      issuedOutside = outside?.lines.map((line) => line.issued.value) ?? [];
    }, issueBody(held));

    expect(issuedInside).toEqual(['1.5']);
    expect(issuedOutside).toEqual(['0']);
  });

  it('#1740 TC1 reads what is still held inside the transaction of the issue', async () => {
    const held = await heldRequest();
    let heldInside: string[] = [];
    let heldOutside: string[] = [];

    await issueWith(async (tx, { materialRequestId }) => {
      const inside = await readRequestReservationsInTransaction(tx, ports, materialRequestId);
      const outside = await readRequestReservations(
        stockReaderOf(database, clerk()),
        stockReadPorts(),
        materialRequestId,
      );
      heldInside = inside.rows.map((row) => row.reserved.value);
      heldOutside = outside.rows.map((row) => row.reserved.value);
    }, issueBody(held));

    expect(heldInside).toEqual(['2.5']);
    expect(heldOutside).toEqual(['4']);
  });
});
