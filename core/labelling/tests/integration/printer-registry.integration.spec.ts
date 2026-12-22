import { eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { labellingErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { parseNetworks, type Ipv4Network } from '@loomtiq/print';
import { asUser, auditEntryProbe, type SeededTenant } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { LabellingController } from '../../api/labelling.controller';
import type { LabellingRequest } from '../../api/request';
import { permissions, printerSave, printerView } from '../../index';
import { printer } from '../../infra/schema';
import { branchOf, database, home, insertPrinter } from './labelling-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const ALL_KEYS = permissions.map(permissionKey);
const VIEW_ONLY = [permissionKey(printerView)];
const SITE_NETWORKS = '192.168.50.0/24';
const SITE_PRINTER = '192.168.50.20';
const OUTSIDE_PRINTER = '10.20.30.40';

/** Names the fixture never gives (it uses "Dock printer N"), so they cannot clash with its rows. */
const PACKING_PRINTER = 'Packing bench printer';

function otherTenant(): SeededTenant {
  const tenant = database.fixture.tenants.find((candidate) => candidate.id !== home().id);
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

function otherBranchOf(tenant: SeededTenant): string {
  const branch = tenant.branches.find((candidate) => candidate.id !== branchOf(tenant));
  if (!branch) {
    throw new Error(`tenant ${tenant.id} needs a second branch`);
  }
  return branch.id;
}

function controllerAllowing(networks: readonly Ipv4Network[]): LabellingController {
  return new LabellingController({
    db: database.app,
    catalogue,
    resolver: database.resolver,
    ports: {
      allowedNetworks: () => networks,
      issueCodes: { issue: async () => [] },
      labelSubjects: async () => [],
      labelTemplates: () => [],
      personNames: async (_tx, ids) => new Map(ids.map((id) => [id, 'Clerk A'])),
      reprintReasons: () => [],
      sender: { send: async () => 'failed' },
    },
  });
}

function requestAtHome(granted: readonly string[] = ALL_KEYS): LabellingRequest {
  const user = home().users.corporate;
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(granted),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branchOf(home()),
    },
  };
}

function printerBody(overrides = {}) {
  return {
    commandId: uuidv7(),
    printerId: null,
    expectedVersion: null,
    name: PACKING_PRINTER,
    host: SITE_PRINTER,
    dpi: 203,
    labelWidthMm: 100,
    labelHeightMm: 150,
    active: true,
    ...overrides,
  };
}

/** The body the filter would send for a refused save. Fails when the save was not refused. */
async function refusalOf(save: Promise<unknown>) {
  try {
    await save;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody();
    }
    throw error;
  }
  throw new Error('the save was not refused');
}

function storedPrinters(branchId = branchOf(home())) {
  return asUser(database, home().users.corporate, (tx) =>
    tx.select().from(printer).where(eq(printer.branchId, branchId)),
  );
}

function printerAudits() {
  return asUser(database, home().users.corporate, (tx) =>
    tx
      .select({
        entityId: auditEntryProbe.entityId,
        changeSetId: auditEntryProbe.changeSetId,
        fieldName: auditEntryProbe.fieldName,
        afterValue: auditEntryProbe.afterValue,
      })
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entity, 'printer')),
  );
}

describe('printer registry', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('PRT-05 TC1 stores a printer in the allow-list with one audit row', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const saved = await controller.savePrinter(requestAtHome(), printerBody());

    expect(saved.data).toMatchObject({
      name: PACKING_PRINTER,
      host: SITE_PRINTER,
      dpi: 203,
      widthMm: 100,
      heightMm: 150,
      active: true,
      version: 1,
    });
    expect(await storedPrinters()).toMatchObject([
      { id: saved.data.id, name: PACKING_PRINTER, host: SITE_PRINTER, version: 1 },
    ]);
    const audits = await printerAudits();
    expect(new Set(audits.map((audit) => audit.entityId))).toEqual(new Set([saved.data.id]));
    expect(new Set(audits.map((audit) => audit.changeSetId)).size).toBe(1);
    expect(audits).toContainEqual(expect.objectContaining({ fieldName: 'host' }));
  });

  it('PRT-05 TC1 changes and switches off a printer at the version read', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const saved = await controller.savePrinter(requestAtHome(), printerBody());
    const changed = await controller.savePrinter(
      requestAtHome(),
      printerBody({
        printerId: saved.data.id,
        expectedVersion: 1,
        host: '192.168.50.21',
        active: false,
      }),
    );

    expect(changed.data).toMatchObject({ host: '192.168.50.21', active: false, version: 2 });
    expect(await storedPrinters()).toMatchObject([
      { host: '192.168.50.21', active: false, version: 2 },
    ]);
    expect(new Set((await printerAudits()).map((audit) => audit.changeSetId)).size).toBe(2);
  });

  it('PRT-05 TC1 returns the stored printer when the same command arrives twice', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const body = printerBody();
    const first = await controller.savePrinter(requestAtHome(), body);

    expect(await controller.savePrinter(requestAtHome(), body)).toEqual(first);
    expect(await storedPrinters()).toHaveLength(1);
  });

  it('PRT-05 refuses a second printer of the branch with the same name in another letter case', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    await controller.savePrinter(requestAtHome(), printerBody());
    const twin = printerBody({ name: PACKING_PRINTER.toUpperCase(), host: '192.168.50.22' });

    expect(await refusalOf(controller.savePrinter(requestAtHome(), twin))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'name' }],
    });
    expect(await storedPrinters()).toHaveLength(1);
  });

  it.each([
    ['outside the allow-list', SITE_NETWORKS, '10.20.30.40'],
    ['link-local, even when every address is allowed', '0.0.0.0/0', '169.254.169.254'],
    ['loopback, even when every address is allowed', '0.0.0.0/0', '127.0.0.1'],
  ])('PRT-05 TC2 refuses an address %s and writes nothing', async (_case, networks, host) => {
    const controller = controllerAllowing(parseNetworks(networks));

    expect(
      await refusalOf(controller.savePrinter(requestAtHome(), printerBody({ host }))),
    ).toMatchObject({
      code: labellingErrors.printerAddressNotAllowed.code,
      fields: [{ field: 'host' }],
    });
    expect(await storedPrinters()).toEqual([]);
    expect(await printerAudits()).toEqual([]);
  });

  it('PRT-05 TC2 refuses moving a printer out of the allow-list and keeps the stored one', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const saved = await controller.savePrinter(requestAtHome(), printerBody());
    const moved = printerBody({
      printerId: saved.data.id,
      expectedVersion: 1,
      host: '10.20.30.40',
    });

    expect(await refusalOf(controller.savePrinter(requestAtHome(), moved))).toMatchObject({
      code: labellingErrors.printerAddressNotAllowed.code,
    });
    expect(await storedPrinters()).toMatchObject([{ host: SITE_PRINTER, version: 1 }]);
  });

  /** A printer stored at an address outside the site's networks, as if the list was narrowed since. */
  async function printerOutsideTheList(): Promise<string> {
    return asUser(database, home().users.corporate, (tx) =>
      insertPrinter(tx, home(), { name: 'Packing bench old', host: OUTSIDE_PRINTER }),
    );
  }

  const switchOff = (printerId: string, overrides = {}) =>
    printerBody({
      printerId,
      expectedVersion: 1,
      name: 'Packing bench old',
      host: OUTSIDE_PRINTER,
      active: false,
      ...overrides,
    });

  it('PRT-05 TC2 switches off a printer outside the allow-list when its address is kept', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const printerId = await printerOutsideTheList();

    const saved = await controller.savePrinter(requestAtHome(), switchOff(printerId));

    expect(saved.data).toMatchObject({ host: OUTSIDE_PRINTER, active: false, version: 2 });
    expect(await storedPrinters()).toMatchObject([{ active: false, version: 2 }]);
  });

  it('PRT-05 TC3 switches off a printer when printing is not set up', async () => {
    const controller = controllerAllowing(parseNetworks(''));
    const printerId = await printerOutsideTheList();

    const saved = await controller.savePrinter(requestAtHome(), switchOff(printerId));

    expect(saved.data).toMatchObject({ active: false, version: 2 });
  });

  it('PRT-05 TC2 checks the address of a switch-off that also changes it', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const printerId = await printerOutsideTheList();
    const moved = switchOff(printerId, { host: '10.20.30.41' });

    expect(await refusalOf(controller.savePrinter(requestAtHome(), moved))).toMatchObject({
      code: labellingErrors.printerAddressNotAllowed.code,
    });
    expect(await storedPrinters()).toMatchObject([{ host: OUTSIDE_PRINTER, version: 1 }]);
  });

  it('PRT-05 TC2 refuses switching a printer outside the allow-list on again', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const printerId = await printerOutsideTheList();
    await controller.savePrinter(requestAtHome(), switchOff(printerId));
    const switchOn = switchOff(printerId, { expectedVersion: 2, active: true });

    expect(await refusalOf(controller.savePrinter(requestAtHome(), switchOn))).toMatchObject({
      code: labellingErrors.printerAddressNotAllowed.code,
    });
    expect(await storedPrinters()).toMatchObject([{ active: false, version: 2 }]);
  });

  it('PRT-05 TC3 refuses a save when the deployment allows no printer network', async () => {
    const controller = controllerAllowing(parseNetworks(''));

    expect(await refusalOf(controller.savePrinter(requestAtHome(), printerBody()))).toMatchObject({
      code: labellingErrors.printingNotConfigured.code,
    });
    expect(await storedPrinters()).toEqual([]);
    expect(await printerAudits()).toEqual([]);
  });

  it('PRT-05 TC4 refuses a change at a stale version', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const saved = await controller.savePrinter(requestAtHome(), printerBody());
    const change = (name: string) =>
      printerBody({ printerId: saved.data.id, expectedVersion: 1, name });
    await controller.savePrinter(requestAtHome(), change('Packing bench left'));

    await expect(
      controller.savePrinter(requestAtHome(), change('Packing bench right')),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    expect(await storedPrinters()).toMatchObject([{ name: 'Packing bench left', version: 2 }]);
  });

  it('PRT-05 TC5 refuses a save without labelling.printer.save, and a viewer reads the printers', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const fixturePrinterId = await asUser(database, home().users.corporate, (tx) =>
      insertPrinter(tx, home()),
    );

    await expect(
      controller.savePrinter(requestAtHome(VIEW_ONLY), printerBody()),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(VIEW_ONLY).not.toContain(permissionKey(printerSave));
    const read = await controller.printers(requestAtHome(VIEW_ONLY));
    expect(read.data.map((row) => row.id)).toEqual([fixturePrinterId]);
  });

  it('PRT-05 TC6 does not find a printer of another branch of the tenant', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const elsewhereId = await asUser(database, home().users.corporate, (tx) =>
      insertPrinter(tx, home(), { branchId: otherBranchOf(home()) }),
    );
    const change = printerBody({ printerId: elsewhereId, expectedVersion: 1 });

    expect(await refusalOf(controller.savePrinter(requestAtHome(), change))).toMatchObject({
      code: labellingErrors.printerNotFound.code,
    });
    expect((await controller.printers(requestAtHome())).data).toEqual([]);
    expect(await storedPrinters(otherBranchOf(home()))).toMatchObject([{ version: 1 }]);
  });

  it('PRT-05 TC6 refuses a save at a branch outside the scope of the user and writes nothing', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const elsewhere = home().users.branch[1];
    if (!elsewhere) {
      throw new Error('the fixture needs a user of the second branch');
    }
    const request: LabellingRequest = {
      accessPrincipal: {
        loginId: elsewhere.email,
        permissions: new Set(ALL_KEYS),
        auth: {
          tenantId: elsewhere.tenantId,
          userId: elsewhere.id,
          assignment: elsewhere.assignment,
        },
        activeBranchId: branchOf(home()),
      },
    };

    await expect(controller.savePrinter(request, printerBody())).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    expect(await storedPrinters()).toEqual([]);
  });

  it('PRT-05 TC6 does not find a printer of another tenant', async () => {
    const controller = controllerAllowing(parseNetworks(SITE_NETWORKS));
    const foreign = otherTenant();
    const foreignId = await asUser(database, foreign.users.corporate, (tx) =>
      insertPrinter(tx, foreign),
    );
    const change = printerBody({ printerId: foreignId, expectedVersion: 1 });

    expect(await refusalOf(controller.savePrinter(requestAtHome(), change))).toMatchObject({
      code: labellingErrors.printerNotFound.code,
    });
    expect((await controller.printers(requestAtHome())).data).toEqual([]);
  });
});
