import { AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { integrationOperationErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  ignoreDeliveryCommand,
  markPostedManuallyCommand,
  retryDeliveriesCommand,
} from '../../application/delivery-actions';
import { deliveryView } from '../../domain/permissions';
import { administrator, auditedChanges, refusalOf, run } from './connection-fixture';
import type { NewDelivery } from './delivery-fixture';
import { connectedToSend, queueTransfer, sentTo, storedDeliveries } from './sending-fixture';
import { database, home } from './setup-fixture';

const queuedAt = new Date('2026-12-20T08:00:00Z');
const inError: NewDelivery = {
  status: 'error',
  errorClass: 'data',
  errorMessage: 'Unit KGM is not mapped.',
  dataTries: 3,
  attemptCount: 3,
  createdAt: queuedAt,
};
const heldUnknown: NewDelivery = {
  status: 'held',
  errorClass: 'unknown_outcome',
  errorMessage: 'No answer within 60 seconds.',
  attemptCount: 1,
};
const waitingUnknown: NewDelivery = {
  ...heldUnknown,
  status: 'waiting',
  nextAttemptAt: new Date('2099-01-01T00:00:00Z'),
};

const retry = (...deliveryIds: string[]) =>
  run(retryDeliveriesCommand(), { commandId: uuidv7(), deliveryIds });
const ignore = (deliveryId: string) =>
  run(ignoreDeliveryCommand(), { commandId: uuidv7(), deliveryId, reason: 'Entered twice.' });
const markPosted = (deliveryId: string) =>
  run(markPostedManuallyCommand(), {
    commandId: uuidv7(),
    deliveryId,
    documentNumber: '5000123',
    year: '2026',
  });
const deliveryOf = async (deliveryId: string) =>
  (await storedDeliveries()).find(({ id }) => id === deliveryId);

beforeEach(() => database.reset());

describe('acting on deliveries that need a person', () => {
  it('#498 TC1 queues failed deliveries again with no tries, at the place they had', async () => {
    const connectionId = await connectedToSend();
    const first = await queueTransfer(connectionId, inError);
    const second = await queueTransfer(connectionId, inError);

    const { deliveryIds } = await retry(first, second);

    expect(deliveryIds).toEqual([first, second]);
    for (const deliveryId of deliveryIds) {
      expect(await deliveryOf(deliveryId)).toMatchObject({
        status: 'queued',
        dataTries: 0,
        attemptCount: 3,
        errorClass: null,
        errorMessage: null,
        createdAt: queuedAt,
      });
      expect(await auditedChanges(deliveryId)).toContainEqual({
        field: 'status',
        before: 'error',
        after: 'queued',
      });
    }
  });

  it('#498 TC1 sends a held delivery again, because a person says that it did not arrive', async () => {
    const deliveryId = await queueTransfer(await connectedToSend(), heldUnknown);

    await retry(deliveryId);

    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'queued', errorClass: null });
  });

  it('#498 TC1 makes a waiting delivery due now, and keeps that its outcome is unknown', async () => {
    const deliveryId = await queueTransfer(await connectedToSend(), waitingUnknown);

    await retry(deliveryId);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'queued',
      nextAttemptAt: null,
      errorClass: 'unknown_outcome',
    });
  });

  it('#498 TC1 retries a delivery that is named twice once', async () => {
    const deliveryId = await queueTransfer(await connectedToSend(), inError);

    await retry(deliveryId, deliveryId);

    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'queued', version: 2 });
  });

  it.each([inError, heldUnknown, waitingUnknown])(
    '#498 TC2 ignores a delivery in status $status, with the person and the reason',
    async (stopped) => {
      const deliveryId = await queueTransfer(await connectedToSend(), stopped);

      await ignore(deliveryId);

      const { id, email } = administrator();
      expect(await deliveryOf(deliveryId)).toMatchObject({
        status: 'ignored',
        nextAttemptAt: null,
        closedById: id,
        closedByName: email,
        closeReason: 'Entered twice.',
      });
      expect(await auditedChanges(deliveryId)).toContainEqual({
        field: 'close_reason',
        before: null,
        after: 'Entered twice.',
      });
    },
  );

  it('#498 TC2 marks a delivery posted in the real system, with the number it got there', async () => {
    const deliveryId = await queueTransfer(await connectedToSend(), {
      ...waitingUnknown,
      sandbox: true,
      unitMappingsVersion: 1,
    });

    await markPosted(deliveryId);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'marked_posted',
      closedById: administrator().id,
      closeReason: null,
      externalSystem: 'adapter_a',
      externalDocumentNumber: '5000123',
      externalYear: '2026',
      externalLines: [],
      sandbox: false,
      unitMappingsVersion: null,
    });
  });

  it('#498 TC3 refuses every action on a delivery that was sent', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, sentTo({ sandbox: false }));

    for (const [action, field] of [
      [retry, 'deliveryIds.0'],
      [ignore, 'deliveryId'],
      [markPosted, 'deliveryId'],
    ] as const) {
      expect(await refusalOf(action(deliveryId))).toMatchObject({
        code: integrationOperationErrors.deliveryNotOpen.code,
        fields: [{ field, message: expect.stringContaining(`${deliveryId} is delivered`) }],
      });
    }
  });

  it('#498 TC3 retries none of the deliveries when one of them is not open', async () => {
    const connectionId = await connectedToSend();
    const open = await queueTransfer(connectionId, inError);
    const queued = await queueTransfer(connectionId);

    expect(await refusalOf(retry(open, queued))).toMatchObject({
      fields: [{ field: 'deliveryIds.1', message: expect.stringContaining(`${queued} is queued`) }],
    });
    expect(await deliveryOf(open)).toMatchObject({ status: 'error', dataTries: 3 });
  });

  it('#498 TC7 gives the stored result when the same command comes again', async () => {
    const deliveryId = await queueTransfer(await connectedToSend(), inError);
    const command = { commandId: uuidv7(), deliveryId, reason: 'Entered twice.' };

    const first = await run(ignoreDeliveryCommand(), command);

    expect(await run(ignoreDeliveryCommand(), command)).toEqual(first);
    expect(await deliveryOf(deliveryId)).toMatchObject({ version: 2 });
  });

  it('#498 TC7 does not find a delivery of a branch the person does not work in', async () => {
    const deliveryId = await queueTransfer(await connectedToSend(), inError);
    const command = { commandId: uuidv7(), deliveryIds: [deliveryId] };

    expect(
      await refusalOf(run(retryDeliveriesCommand(), command, { user: home().users.branch[1] })),
    ).toMatchObject({
      code: integrationOperationErrors.deliveryNotOpen.code,
      fields: [{ message: expect.stringContaining('not found') }],
    });
  });

  it('#498 TC7 refuses a person who may only see deliveries', async () => {
    const deliveryId = await queueTransfer(await connectedToSend(), inError);
    const command = { commandId: uuidv7(), deliveryIds: [deliveryId] };

    await expect(
      run(retryDeliveriesCommand(), command, { granted: [permissionKey(deliveryView)] }),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
  });
});
