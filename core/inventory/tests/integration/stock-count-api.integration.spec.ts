import {
  inventoryCommandErrors,
  openStockCountResultSchema,
  postStockCountResultSchema,
  stockCountErrors,
  stockCountReviewSchema,
  stockCountSheetSchema,
} from '@loomtiq/contracts';
import { assertPermission, AuthError, PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { NotFoundException } from '@nestjs/common';
import { httpWriteFailure } from '../../api/write-error.filter';
import { signedInWithBranch } from '../../api/request';
import { InventoryRefusal } from '../../application/line-support';
import type { InventoryPorts } from '../../application/ports';
import { permissions, stockCountApprove } from '../../domain/permissions';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  ports,
  qty,
  receiveStockAt,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  inventoryHttpRequest,
  inventoryHttpRequestWithPermissions,
  stockCountController,
} from './inventory-http-fixture';
import { stockReadPorts } from './stock-read-fixture';
import {
  finishBody,
  insertStockCount,
  openBody,
  placeCodeOf,
  postBody,
  recordAllLines,
  recordBody,
  receiveMany,
  readStoredCount,
  readStoredLines,
  seedStockCountSeries,
} from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const COUNT_VIEW = new Set(['inventory.stock-count.view']);
const COUNT_ALL = new Set([
  'inventory.stock-count.save',
  'inventory.stock-count.edit',
  'inventory.stock-count.approve',
  'inventory.stock-count.cancel',
  'inventory.stock-count.view',
]);
const UNIT = 'NAR';
const LARGE_TEST_TIMEOUT_MS = 180_000;

function countPorts(maxLines?: number): InventoryPorts {
  if (maxLines === undefined) {
    return ports;
  }
  return { ...ports, stockCountRules: () => ({ maxLines }) };
}

const httpPorts = (maxLines?: number) => ({
  ...countPorts(maxLines),
  ...stockReadPorts(),
  personNames: ports.personNames,
});

const counts = () => stockCountController(database, { ports: httpPorts() });
const request = () => inventoryHttpRequest(branchId());

async function failureOf(call: Promise<unknown>) {
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (error instanceof WriteError || error instanceof InventoryRefusal) {
    return httpWriteFailure(error);
  }
  if (error instanceof AuthError) {
    return { status: error.status, body: { code: error.code, message: error.message } };
  }
  throw new Error('Expected the route to refuse.', { cause: error });
}

async function assertApprovePermission(
  requestWithPermissions: ReturnType<typeof inventoryHttpRequestWithPermissions>,
) {
  const principal = signedInWithBranch(requestWithPermissions);
  const scope = await database.resolver.resolve(principal.auth);
  assertPermission({
    catalogue,
    granted: principal.permissions,
    permission: permissionKey(stockCountApprove),
    auth: principal.auth,
    scope,
  });
}

async function callReview(
  httpRequest: ReturnType<typeof inventoryHttpRequest>,
  stockCountId: string,
) {
  await assertApprovePermission(httpRequest);
  return counts().review(httpRequest, stockCountId);
}

describe('CNT-T07 stock count routes', () => {
  beforeAll(() => seedStockCountSeries(database));

  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
    await seedStockCountSeries(database);
  });

  it('CNT-T07 TC1 opens a count and reads its sheet and review over HTTP', async () => {
    const placeId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    await receiveStockAt(itemId, placeId, qty('5', UNIT));
    const opened = openStockCountResultSchema.parse(
      (await counts().open(request(), openBody([placeId]))).data,
    );
    const sheet = stockCountSheetSchema.parse(
      (await counts().sheet(request(), opened.stockCountId)).data,
    );
    expect(sheet.lines).toHaveLength(1);
    const lines = await readStoredLines(database, opened.stockCountId);
    const lineId = lines[0]?.id ?? '';
    await counts().record(
      request(),
      recordBody(opened.stockCountId, [{ countLineId: lineId, counted: qty('5', UNIT) }]),
    );
    const stored = await readStoredCount(database, opened.stockCountId);
    await counts().finish(request(), finishBody(opened.stockCountId, stored?.version ?? 1));
    const review = stockCountReviewSchema.parse(
      (await callReview(request(), opened.stockCountId)).data,
    );
    expect(review.lines).toHaveLength(1);
    expect(review.varianceLineCount).toBe(0);
  });

  it('CNT-T07 TC2 refuses review and post for a user with only stock-count view', async () => {
    const placeId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    await receiveStockAt(itemId, placeId, qty('4', UNIT));
    const opened = openStockCountResultSchema.parse(
      (await counts().open(request(), openBody([placeId]))).data,
    );
    const lines = await readStoredLines(database, opened.stockCountId);
    await counts().record(
      request(),
      recordBody(opened.stockCountId, [
        { countLineId: lines[0]?.id ?? '', counted: qty('3', UNIT) },
      ]),
    );
    let stored = await readStoredCount(database, opened.stockCountId);
    await counts().finish(request(), finishBody(opened.stockCountId, stored?.version ?? 1));
    stored = await readStoredCount(database, opened.stockCountId);
    const viewOnly = inventoryHttpRequestWithPermissions(branchId(), COUNT_VIEW);
    const reviewRefused = await failureOf(
      assertApprovePermission(viewOnly).then(() => counts().review(viewOnly, opened.stockCountId)),
    );
    expect(reviewRefused.status).toBe(403);
    expect(reviewRefused.body.code).toBe('AUTH-005');
    const postRefused = await failureOf(
      counts().post(viewOnly, postBody(opened.stockCountId, stored?.version ?? 1)),
    );
    expect(postRefused.status).toBe(403);
    expect(postRefused.body.code).toBe('AUTH-005');
  });

  it('CNT-T07 TC3 maps each count refusal to 422 and a reused command id to 409', async () => {
    const receiving = await seedLocation('receiving');
    const emptyPlace = await seedLocation('storage');
    const refusedOpen = await failureOf(counts().open(request(), openBody([receiving])));
    expect(refusedOpen.status).toBe(422);
    expect(refusedOpen.body.code).toBe(stockCountErrors.placeNotCountable.code);

    const overlapPlace = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    await receiveStockAt(itemId, overlapPlace, qty('1', UNIT));
    const existing = await insertStockCount(database, { locationIds: [overlapPlace] });
    const overlapCode = await placeCodeOf(database, overlapPlace);
    const overlap = await failureOf(counts().open(request(), openBody([overlapPlace])));
    expect(overlap.status).toBe(422);
    expect(overlap.body.code).toBe(stockCountErrors.scopeOverlap.code);
    expect(overlap.body.fields?.[0]?.message).toContain(existing.number);
    expect(overlap.body.fields?.[0]?.message).toContain(overlapCode);

    const empty = await failureOf(counts().open(request(), openBody([emptyPlace])));
    expect(empty.status).toBe(422);
    expect(empty.body.code).toBe(stockCountErrors.scopeEmpty.code);

    const largePlace = await seedLocation('storage');
    for (let made = 0; made < 4; made += 1) {
      const lineItem = await seedItem({ unit: UNIT });
      await receiveStockAt(lineItem, largePlace, qty('1', UNIT));
    }
    const overController = stockCountController(database, { ports: httpPorts(3) });
    const tooLarge = await failureOf(overController.open(request(), openBody([largePlace])));
    expect(tooLarge.status).toBe(422);
    expect(tooLarge.body.code).toBe(stockCountErrors.scopeTooLarge.code);

    const countingPlace = await seedLocation('storage');
    const countingItem = await seedItem({ unit: UNIT });
    await receiveStockAt(countingItem, countingPlace, qty('2', UNIT));
    const opened = openStockCountResultSchema.parse(
      (await counts().open(request(), openBody([countingPlace]))).data,
    );
    const reviewPlace = await seedLocation('storage');
    const reviewItem = await seedItem({ unit: UNIT });
    await receiveStockAt(reviewItem, reviewPlace, qty('2', UNIT));
    const reviewOpened = openStockCountResultSchema.parse(
      (await counts().open(request(), openBody([reviewPlace]))).data,
    );
    const reviewLines = await readStoredLines(database, reviewOpened.stockCountId);
    await counts().record(
      request(),
      recordBody(reviewOpened.stockCountId, [
        { countLineId: reviewLines[0]?.id ?? '', counted: qty('2', UNIT) },
      ]),
    );
    const reviewStored = await readStoredCount(database, reviewOpened.stockCountId);
    await counts().finish(
      request(),
      finishBody(reviewOpened.stockCountId, reviewStored?.version ?? 1),
    );
    const wrongState = await failureOf(
      counts().record(
        request(),
        recordBody(reviewOpened.stockCountId, [
          { countLineId: reviewLines[0]?.id ?? '', counted: qty('1', UNIT) },
        ]),
      ),
    );
    expect(wrongState.status).toBe(422);
    expect(wrongState.body.code).toBe(stockCountErrors.stateNotAllowed.code);

    const uncounted = await failureOf(
      counts().finish(request(), finishBody(opened.stockCountId, 1)),
    );
    expect(uncounted.status).toBe(422);
    expect(uncounted.body.code).toBe(stockCountErrors.linesUncounted.code);

    const otherLineId = uuidv7();
    const notOnCount = await failureOf(
      counts().record(
        request(),
        recordBody(opened.stockCountId, [{ countLineId: otherLineId, counted: qty('1', UNIT) }]),
      ),
    );
    expect(notOnCount.status).toBe(422);
    expect(notOnCount.body.code).toBe(stockCountErrors.lineNotOnCount.code);
    expect(notOnCount.body.fields?.[0]?.message).toContain(otherLineId);

    const idempotencyPlace = await seedLocation('storage');
    const idempotencyItem = await seedItem({ unit: UNIT });
    await receiveStockAt(idempotencyItem, idempotencyPlace, qty('1', UNIT));
    const commandId = uuidv7();
    await counts().open(request(), openBody([idempotencyPlace], { commandId }));
    const otherPlace = await seedLocation('storage');
    const otherItem = await seedItem({ unit: UNIT });
    await receiveStockAt(otherItem, otherPlace, qty('1', UNIT));
    const conflict = await failureOf(
      counts().open(request(), openBody([otherPlace], { commandId, blind: true })),
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe(inventoryCommandErrors.idempotencyConflict.code);
  });

  it('CNT-T07 TC3 a malformed stock count id returns 404 on sheet and review', async () => {
    await expect(counts().sheet(request(), 'not-an-id')).rejects.toBeInstanceOf(NotFoundException);
    await expect(callReview(request(), 'not-an-id')).rejects.toBeInstanceOf(NotFoundException);
  });

  it(
    'CNT-T07 TC5 reads 600 lines on sheet and review and posts with two movement ids',
    async () => {
      const placeId = await seedLocation('storage');
      await receiveMany(placeId, 600);
      const opened = openStockCountResultSchema.parse(
        (await counts().open(request(), openBody([placeId]))).data,
      );
      const lines = await readStoredLines(database, opened.stockCountId);
      await recordAllLines({
        runRecord: (body) => counts().record(request(), body),
        stockCountId: opened.stockCountId,
        lines,
        counted: qty('0', UNIT),
      });
      const stored = await readStoredCount(database, opened.stockCountId);
      await counts().finish(request(), finishBody(opened.stockCountId, stored?.version ?? 1));
      const sheet = stockCountSheetSchema.parse(
        (await counts().sheet(request(), opened.stockCountId)).data,
      );
      expect(sheet.lines).toHaveLength(600);
      const review = stockCountReviewSchema.parse(
        (await callReview(request(), opened.stockCountId)).data,
      );
      expect(review.lines).toHaveLength(600);
      expect(review.varianceLineCount).toBe(600);
      const approver = tenantBranchUser(homeTenant(database), 0);
      const postRequest = inventoryHttpRequestWithPermissions(branchId(), COUNT_ALL);
      const postPrincipal = postRequest.accessPrincipal;
      if (!postPrincipal) {
        throw new Error('The post request has no principal.');
      }
      postRequest.accessPrincipal = {
        ...postPrincipal,
        loginId: approver.email,
        auth: { tenantId: approver.tenantId, userId: approver.id, assignment: approver.assignment },
      };
      const reviewed = await readStoredCount(database, opened.stockCountId);
      const posted = postStockCountResultSchema.parse(
        (
          await counts().post(
            postRequest,
            postBody(opened.stockCountId, reviewed?.version ?? 1, {
              businessDate: '2026-12-15',
            }),
          )
        ).data,
      );
      expect(posted.movementIds).toHaveLength(2);
    },
    LARGE_TEST_TIMEOUT_MS,
  );
});
