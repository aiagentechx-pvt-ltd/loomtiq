import 'reflect-metadata';
import { permissionKey } from '@loomtiq/auth';
import { BRANCH_HEADER, type UploadTicket } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { InMemoryObjectStorage, parseObjectKey } from '@loomtiq/files';
import { orgScopeResolver } from '@loomtiq/org';
import { useTestDatabase } from '@loomtiq/testing';
import { seedDemo } from '../demo/seed';
import { demoReceivedRollOrder } from '../demo/seed-roll-data';
import { registeredPermissions } from '../permissions';
import { hostUsers } from './host-support';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';
import { rollInspectionSteps } from './roll-inspection-support';
import { insertSupplierUser } from './supplier-user.sql-escape';

const database = useTestDatabase();
const OBJECT_URL_PREFIX = 'memory://objects/';
const PHOTO_TYPE = 'image/png';
const PHOTO_BYTES = new Uint8Array([137, 80, 78, 71]);
const [{ itemCode: SEEDED_FABRIC }] = demoReceivedRollOrder.lines;

describe('#2068 the photo of a defect through the host', () => {
  const storage = new InMemoryObjectStorage();
  const host = useInspectionHost(database, { fileStorage: { storage, presigner: storage } });
  const { step, startShift } = host;
  const { rollRequest, startInspection, readRun } = rollInspectionSteps(host);

  /** The three steps of an upload, with the bytes put straight into the storage. */
  async function uploadPhoto(shift: InspectionShift): Promise<string> {
    const ticket = await step<UploadTicket>(shift, {
      method: 'POST',
      path: '/v1/files/uploads',
      bearer: shift.inspector,
      body: { name: 'flaw.png', contentType: PHOTO_TYPE, size: PHOTO_BYTES.length },
    });
    const key = ticket.url.slice(OBJECT_URL_PREFIX.length).split('?')[0] ?? '';
    await storage.put(parseObjectKey(key, shift.ownerIdentity.tenantId), PHOTO_BYTES, {
      contentType: PHOTO_TYPE,
    });
    await step(shift, {
      method: 'POST',
      path: `/v1/files/uploads/${ticket.uploadId}/complete`,
      bearer: shift.inspector,
    });
    return ticket.uploadId;
  }

  /** Records a hole with a photo on the first roll, and gives the address of the photo. */
  async function photographedDefect(shift: InspectionShift): Promise<string> {
    const held = await rollRequest(shift, SEEDED_FABRIC);
    await startInspection(shift, held);
    const [roll] = (await readRun(shift, held.requestId)).units;
    if (!roll) {
      throw new Error('The seeded request has no roll.');
    }
    const fileId = await uploadPhoto(shift);
    const unitPath = `/v1/quality/inspection-units/${roll.inspectionUnitId}`;
    const { lineId } = await step<{ lineId: string }>(shift, {
      method: 'POST',
      path: `${unitPath}/defects`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        inspectionUnitId: roll.inspectionUnitId,
        defectCode: 'hole',
        severityClass: 'points_4',
        along: null,
        zone: null,
        photoFileIds: [fileId],
      },
    });
    return `${unitPath}/defects/${lineId}/photos/${fileId}`;
  }

  /** An owner in the second tenant of the fixture, with an organisation and a branch of its own. */
  async function otherTenantOwner(): Promise<{ bearer: string; branchId: string }> {
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('The fixture has no second tenant.');
    }
    const { id, tenantId } = await hostUsers(database, host.issuer).makeOwner(otherTenant);
    const { branchId } = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId,
      userId: id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const bearer = await host.issuer().issueAccessToken({ id, tenantId, loginId: 'DEMO-OWN' });
    return { bearer, branchId };
  }

  function fetchPhoto(path: string, bearer: string, branchId: string): Promise<Response> {
    return fetch(`${host.baseUrl()}${path}`, {
      headers: { authorization: `Bearer ${bearer}`, [BRANCH_HEADER]: branchId },
    });
  }

  it('#2068 TC1 gives back the bytes that were uploaded', async () => {
    const shift = await startShift();
    const path = await photographedDefect(shift);

    const photo = await fetchPhoto(path, shift.inspector, shift.branchId);

    expect(photo.status).toBe(200);
    expect(photo.headers.get('content-type')).toBe(PHOTO_TYPE);
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(PHOTO_BYTES);
  });

  it('#2068 TC2 is not found for a user of another tenant', async () => {
    const shift = await startShift();
    const path = await photographedDefect(shift);
    const stranger = await otherTenantOwner();

    const photo = await fetchPhoto(path, stranger.bearer, stranger.branchId);

    expect(photo.status).toBe(404);
  });

  it('#2068 TC3 is refused to a user who may not view inspections', async () => {
    const shift = await startShift();
    const path = await photographedDefect(shift);

    const photo = await fetchPhoto(path, shift.clerk, shift.branchId);

    expect(photo.status).toBe(403);
    expect(await photo.json()).toMatchObject({ code: 'AUTH-005' });
  });

  it('#2068 TC4 is refused to a supplier user', async () => {
    const shift = await startShift();
    const path = await photographedDefect(shift);
    const { tenantId } = shift.ownerIdentity;
    const { supplierCode } = demoReceivedRollOrder;
    const loginId = `${supplierCode}.dispatch`;
    const supplierUserId = await insertSupplierUser({
      adminUrl: database.adminUrl,
      tenantId,
      loginId,
      partyId: shift.seeded.supplierIds[supplierCode] ?? '',
      branchId: shift.branchId,
      roleCode: 'supplier-dispatch',
    });
    const bearer = await host.issuer().issueAccessToken({ id: supplierUserId, tenantId, loginId });

    const photo = await fetchPhoto(path, bearer, shift.branchId);

    expect(photo.status).toBe(403);
  });
});
