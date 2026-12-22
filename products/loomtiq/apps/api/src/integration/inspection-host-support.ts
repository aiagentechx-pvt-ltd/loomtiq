import type { INestApplication } from '@nestjs/common';
import { permissionKey } from '@loomtiq/auth';
import type { PrinterSender } from '@loomtiq/labelling';
import { BRANCH_HEADER } from '@loomtiq/contracts';
import { createTestIssuer, type TestDatabase, type TestIssuer } from '@loomtiq/testing';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { seedDemo } from '../demo/seed';
import { demoRoles } from '../demo/seed-data';
import { registeredPermissions } from '../permissions';
import { hostUsers, startHostApiOn } from './host-support';

interface HostRequest {
  method: 'GET' | 'POST';
  path: string;
  bearer: string;
  body?: unknown;
}

/** What the server answered: the status and the body as sent. */
interface HostAnswer {
  status: number;
  body: { ['data']?: unknown; code?: string; fields?: { field: string; message: string }[] };
}

/** A draft goods receipt as the save route answers it. */
interface DraftReceipt {
  goodsReceiptId: string;
  version: number;
}

const OWNER_LOGIN = 'DEMO-OWN';

export type Step = <T>(shift: { branchId: string }, request: HostRequest) => Promise<T>;

function hostClient(baseUrlOf: () => string) {
  async function attempt(shift: { branchId: string }, request: HostRequest): Promise<HostAnswer> {
    const response = await fetch(`${baseUrlOf()}${request.path}`, {
      method: request.method,
      headers: {
        authorization: `Bearer ${request.bearer}`,
        [BRANCH_HEADER]: shift.branchId,
        ...(request.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    });
    return { status: response.status, body: (await response.json()) as HostAnswer['body'] };
  }

  async function step<T>(shift: { branchId: string }, request: HostRequest): Promise<T> {
    const answer = await attempt(shift, request);
    if (answer.status >= 400 || answer.body['data'] === undefined) {
      throw new Error(
        `${request.method} ${request.path} answered ${answer.status}: ${JSON.stringify(answer.body)}`,
      );
    }
    return answer.body['data'] as T;
  }

  return { attempt, step };
}

function keysOf(roleCode: string): readonly string[] {
  const role = demoRoles.find((candidate) => candidate.code === roleCode);
  if (!role) {
    throw new Error(`The demo has no role "${roleCode}".`);
  }
  return role.permissionKeys;
}

function shiftStarter(database: TestDatabase, issuerOf: () => TestIssuer) {
  const { makeOwner, makeUser } = hostUsers(database, issuerOf);

  async function tokenOf(code: string, roleCode: string, branchId: string): Promise<string> {
    return (await makeUser(code, keysOf(roleCode), branchId)).token();
  }

  /** Holds every key, as the owner does: a second person where the enterer may not approve. */
  async function approverToken(branchId: string): Promise<string> {
    const approver = await makeUser('APPR-1', registeredPermissions.map(permissionKey), branchId);
    return approver.token();
  }

  return async function startShift() {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    return {
      seeded,
      branchId: seeded.branchId,
      owner: await issuerOf().issueAccessToken({
        id: owner.id,
        tenantId: owner.tenantId,
        loginId: OWNER_LOGIN,
      }),
      approver: await approverToken(seeded.branchId),
      clerk: await tokenOf('CLERK-1', 'receiving-clerk', seeded.branchId),
      inspector: await tokenOf('INSP-1', 'quality-inspector', seeded.branchId),
      storekeeper: await tokenOf('STORE-1', 'storekeeper', seeded.branchId),
    };
  };
}

export type InspectionShift = Awaited<ReturnType<ReturnType<typeof shiftStarter>>>;

export function locationIdOf(shift: InspectionShift, code: string): string {
  const locationId = shift.seeded.locationIds[code];
  if (!locationId) {
    throw new Error(`Location ${code} is missing.`);
  }
  return locationId;
}

function receiptSteps(step: Step) {
  /** Saves a new draft goods receipt over an expected receipt. */
  function saveDraftReceipt(
    shift: InspectionShift,
    draft: { bearer: string; supplierId: string; expectedReceiptId: string; lines: unknown[] },
  ): Promise<DraftReceipt> {
    return step<DraftReceipt>(shift, {
      method: 'POST',
      path: '/v1/purchasing/goods-receipts',
      bearer: draft.bearer,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        supplierId: draft.supplierId,
        expectedReceiptId: draft.expectedReceiptId,
        deliveryNoteRef: 'DN-INS-0001',
        vehicleRef: null,
        goodsReceiptId: null,
        expectedVersion: null,
        lines: draft.lines,
      },
    });
  }

  async function confirmReceipt(
    shift: InspectionShift,
    bearer: string,
    draft: DraftReceipt,
  ): Promise<void> {
    await step(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${draft.goodsReceiptId}/confirm`,
      bearer,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId: draft.goodsReceiptId,
        expectedVersion: draft.version,
      },
    });
  }

  return { saveDraftReceipt, confirmReceipt };
}

/**
 * Starts the host api over the test database for the specs of one describe block, and gives them
 * the steps that read and write through its routes. A step must succeed; a refusal names the
 * request and the server's answer.
 */
export function useInspectionHost(
  database: TestDatabase,
  host: { printNetworks?: string; printerSender?: PrinterSender } = {},
) {
  let app: INestApplication;
  let baseUrl: string;
  let issuer: TestIssuer;

  beforeAll(async () => {
    issuer = await createTestIssuer();
    ({ app, baseUrl } = await startHostApiOn({
      database,
      issuer,
      resolver: orgScopeResolver(database.app),
      ...host,
    }));
  });

  beforeEach(async () => {
    await database.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  const { attempt, step } = hostClient(() => baseUrl);
  return {
    /** The token issuer of this host, for a spec that makes users of its own roles. */
    issuer: () => issuer,
    attempt,
    step,
    startShift: shiftStarter(database, () => issuer),
    ...receiptSteps(step),
  };
}
