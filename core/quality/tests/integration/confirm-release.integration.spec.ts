import { AuthErrorCode } from '@loomtiq/auth';
import { executeCommand, WriteErrorCode } from '@loomtiq/write';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { confirmRelease } from '../../application/confirm-release';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { decideWith, decisionBodyAt, storedDispositions } from './decide-fixtures';
import { clerk } from './capture-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  requestBody,
} from './request-fixtures';

const REASON = 'Torn edge';

describe('confirm release', () => {
  let receiptLines = 0;
  let status = fakeStatusPort();

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status = fakeStatusPort();
  });

  const decisionBody = decisionBodyAt(1);

  /** A request of three handling units of one metre each; keys come back sorted. */
  async function threeKeysRequest(letterCase: 'lower' | 'upper' = 'lower') {
    const stockKeys = ['A', 'B', 'C'].map((code) => ({
      stockKeyId: letterCase === 'upper' ? uuidv7().toUpperCase() : uuidv7(),
      handlingUnitCode: `UNIT-${code}`,
      quantity: { value: '1', unit: 'MTR' },
    }));
    const lot = { lotCode: 'LOT-1', quantity: { value: '3', unit: 'MTR' }, units: [] };
    // One request per receipt line: a second request needs its own line.
    receiptLines += 1;
    const sourceDocument = {
      module: 'purchasing',
      type: 'goods_receipt',
      id: `GR-${receiptLines}`,
      lineId: `L-${receiptLines}`,
    };
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId: null, stockKeys, lot, sourceDocument }),
    );
    return { requestId: created.requestId, keyIds: stockKeys.map((key) => key.stockKeyId) };
  }

  function confirm(wanted: { dispositionId: string; stockKeyIds: readonly string[] }) {
    return asUser(database, clerk(), (tx) =>
      confirmRelease(tx, { branchId: branchOf(home(), 0).id, ...wanted }),
    );
  }

  it('#990 confirms every key of a release and no key of a reject', async () => {
    const released = await threeKeysRequest();
    const { data: release } = await decideWith(status, decisionBody(released.requestId));
    expect(
      await confirm({ dispositionId: release.dispositionId, stockKeyIds: released.keyIds }),
    ).toHaveLength(3);
    const rejected = await threeKeysRequest();
    const { data: reject } = await decideWith(
      status,
      decisionBody(rejected.requestId, { action: 'reject', reason: REASON }),
    );
    expect(
      await confirm({ dispositionId: reject.dispositionId, stockKeyIds: rejected.keyIds }),
    ).toEqual([]);
  });

  it('#990 confirms only the keys a partial release releases', async () => {
    const { requestId, keyIds } = await threeKeysRequest();
    const [rejectedKey, ...releasedKeys] = keyIds;
    const { data: partial } = await decideWith(
      status,
      decisionBody(requestId, {
        reason: REASON,
        unitActions: [{ stockKeyId: rejectedKey, action: 'reject' }],
      }),
    );
    const confirmed = await confirm({ dispositionId: partial.dispositionId, stockKeyIds: keyIds });
    expect([...confirmed].sort()).toEqual([...releasedKeys].sort());
  });

  it('#990 confirms nothing for a disposition that does not exist or a key it does not cover', async () => {
    const { requestId, keyIds } = await threeKeysRequest();
    const { data: release } = await decideWith(status, decisionBody(requestId));
    expect(await confirm({ dispositionId: uuidv7(), stockKeyIds: keyIds })).toEqual([]);
    expect(
      await confirm({ dispositionId: release.dispositionId, stockKeyIds: [uuidv7()] }),
    ).toEqual([]);
    expect(await confirm({ dispositionId: release.dispositionId, stockKeyIds: [] })).toEqual([]);
  });

  it('#990 confirms nothing for another branch of the same tenant', async () => {
    const { requestId, keyIds } = await threeKeysRequest();
    const { data: release } = await decideWith(status, decisionBody(requestId));
    const otherBranch = await asUser(database, clerk(), (tx) =>
      confirmRelease(tx, {
        branchId: branchOf(home(), 1).id,
        dispositionId: release.dispositionId,
        stockKeyIds: keyIds,
      }),
    );
    expect(otherBranch).toEqual([]);
  });

  it('#990 refuses to decide a request that belongs to another branch than the factory branch', async () => {
    const { requestId } = await threeKeysRequest();
    const otherBranch = branchOf(home(), 1);
    const command = decideDispositionCommand({
      branchId: otherBranch.id,
      companyId: otherBranch.companyId,
      ports: status,
    });
    await expect(
      executeCommand(await callerOf(clerk()), command, decisionBody(requestId)),
    ).rejects.toMatchObject({ code: WriteErrorCode.notFound });
    expect(status.calls).toHaveLength(0);
  });

  it('#2181 TC1 refuses a release or a reject when the factory branch is outside the caller scope', async () => {
    const { requestId } = await threeKeysRequest();
    const otherBranchUser = home().users.branch[1];
    if (!otherBranchUser) {
      throw new Error('the fixture needs a user on branch 1');
    }
    const factory = branchOf(home(), 0);
    const command = decideDispositionCommand({
      branchId: factory.id,
      companyId: factory.companyId,
      ports: status,
    });
    const caller = await callerOf(otherBranchUser);
    await expect(executeCommand(caller, command, decisionBody(requestId))).rejects.toMatchObject({
      code: AuthErrorCode.outsideScope,
    });
    await expect(
      executeCommand(
        caller,
        command,
        decisionBody(requestId, { action: 'reject', reason: REASON }),
      ),
    ).rejects.toMatchObject({ code: AuthErrorCode.outsideScope });
    expect(status.calls).toHaveLength(0);
    expect(await storedDispositions(requestId)).toEqual([]);
  });

  it('#990 confirms keys stored in upper case when asked in lower case, and returns them as asked', async () => {
    const { requestId, keyIds } = await threeKeysRequest('upper');
    const { data: release } = await decideWith(status, decisionBody(requestId));
    const asked = keyIds.map((stockKeyId) => stockKeyId.toLowerCase());
    expect(await confirm({ dispositionId: release.dispositionId, stockKeyIds: asked })).toEqual(
      asked,
    );
  });
});
