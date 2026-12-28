import type { INestApplication } from '@nestjs/common';
import { permissionKey } from '@loomtiq/auth';
import type { PrinterSender } from '@loomtiq/labelling';
import { BRANCH_HEADER } from '@loomtiq/contracts';
import { createTestIssuer, type TestDatabase, type TestIssuer } from '@loomtiq/testing';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { seedDemo } from '../demo/seed';
import { demoRoles } from '../demo/seed-data';
import type { FileStorage } from '../files/storage';
import type { Edition } from '../modules/edition';
import { registeredPermissions } from '../permissions';
import { hostUsers, receiptLinesFor, startHostApiOn } from './host-support';

interface HostRequest {
  method: 'GET' | 'POST' | 'PUT';
  path: string;
  bearer: string;
  body?: unknown;
}

/** What the server answered: the status and the body as sent. */
export interface HostAnswer {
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

export function hostClient(baseUrlOf: () => string) {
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
      ownerIdentity: { tenantId: owner.tenantId, userId: owner.id },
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
    draft: {
      bearer: string;
      supplierId: string;
      expectedReceiptId: string | null;
      lines: unknown[];
    },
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
  host: {
    printNetworks?: string;
    printerSender?: PrinterSender;
    poolMax?: number;
    integrationFileRoot?: string;
    edition?: Edition;
    fileStorage?: FileStorage;
  } = {},
) {
  let app: INestApplication;
  let baseUrl: string;
  let issuer: TestIssuer;

  beforeAll(async () => {
    issuer = await createTestIssuer();
    ({ app, baseUrl } = await startHostApiOn({
      database,
      issuer,
      // A pool size counts only when the api runs on its own resolver.
      ...(host.poolMax === undefined ? { resolver: orgScopeResolver(database.app) } : {}),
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
    /** For a request that is not JSON, such as an upload. */
    baseUrl: () => baseUrl,
    attempt,
    step,
    startShift: shiftStarter(database, () => issuer),
    ...receiptSteps(step),
  };
}

const FABRIC_CODE = 'FAB-WOV-01';

interface FabricRequestRead {
  requestId: string;
  version: number;
  state: string;
  item: { code: string };
  receiptResult: { verdict: string; reasonCode: string | null } | null;
}

/** Saves a draft goods receipt over the seeded fabric delivery. */
export async function draftFabricReceipt(
  host: ReturnType<typeof useInspectionHost>,
  shift: InspectionShift,
  missingReceipt: string,
): Promise<DraftReceipt> {
  const expectedId = shift.seeded.expectedReceiptIds[0];
  if (!expectedId) {
    throw new Error(missingReceipt);
  }
  const expected = await host.step<{
    supplier: { id: string };
    lines: Parameters<typeof receiptLinesFor>[0];
  }>(shift, {
    method: 'GET',
    path: `/v1/purchasing/expected-receipts/${expectedId}`,
    bearer: shift.clerk,
  });
  return host.saveDraftReceipt(shift, {
    bearer: shift.clerk,
    supplierId: expected.supplier.id,
    expectedReceiptId: expectedId,
    lines: receiptLinesFor(expected.lines, FABRIC_CODE, (code) => locationIdOf(shift, code)),
  });
}

/** Confirms the seeded fabric goods receipt and returns its id. */
export async function confirmedFabricReceipt(
  host: ReturnType<typeof useInspectionHost>,
  shift: InspectionShift,
  missingReceipt: string,
): Promise<string> {
  const draft = await draftFabricReceipt(host, shift, missingReceipt);
  await host.confirmReceipt(shift, shift.clerk, draft);
  return draft.goodsReceiptId;
}

/** The fabric request of the confirmed receipt, as the inspector reads it. */
export async function fabricRequestRead(
  host: ReturnType<typeof useInspectionHost>,
  shift: InspectionShift,
  missingRequest: string,
): Promise<FabricRequestRead> {
  const page = await host.step<{ rows: FabricRequestRead[] }>(shift, {
    method: 'GET',
    path: '/v1/quality/worklist',
    bearer: shift.inspector,
  });
  const listed = page.rows.find((row) => row.item.code === FABRIC_CODE);
  if (!listed) {
    throw new Error(missingRequest);
  }
  return host.step<FabricRequestRead>(shift, {
    method: 'GET',
    path: `/v1/quality/requests/${listed.requestId}`,
    bearer: shift.inspector,
  });
}
