import { InMemoryObjectStorage } from '@loomtiq/files';
import { eq } from 'drizzle-orm';
import { PermissionCatalogue } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { permissions, saveSupplierWaitingTermsCommand } from '../../index';
import { supplierWaitingTerms } from '../../infra/schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
} from './command-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const directory = new Directory();
const supplierId = directory.add('SUP-1');

function termsBody(overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    supplierId,
    expectedVersion: null,
    freeMinutes: 120,
    ratePerHour: { amount: '600.00', currency: 'BDT' },
    ...overrides,
  };
}

async function saveTerms(body: object) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveSupplierWaitingTermsCommand(optionsFor(at, directory)),
    body,
  );
}

function storedTerms() {
  return readAs(home().user, (tx) =>
    tx.select().from(supplierWaitingTerms).where(eq(supplierWaitingTerms.supplierId, supplierId)),
  );
}

function requestOf(user: SeededUser, branchId: string | null): PurchasingRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branchId,
    },
  };
}

const supplierRefusal = (message: string) => ({
  code: 'WRITE-001',
  fields: [{ field: 'supplierId', message }],
});

describe('supplier waiting terms', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#118 TC1 stores new terms at version 1 with an audit row', async () => {
    const saved = await saveTerms(termsBody());
    expect(saved.data).toMatchObject({ supplierId, version: 1 });
    const [row] = await storedTerms();
    expect(row).toMatchObject({
      branchId: home().branch.id,
      version: 1,
      freeMinutes: 120,
      rateAmount: '600.0000',
      rateCurrency: 'BDT',
    });
    expect(await auditedValues(home().user, row?.id ?? '', 'free_minutes')).toEqual([120]);
    expect(await auditedValues(home().user, row?.id ?? '', 'rate_amount')).toEqual(['600.00']);
  });

  it('#118 TC2 changes the terms with the version read and audits before and after', async () => {
    await saveTerms(termsBody());
    const changed = await saveTerms(
      termsBody({
        expectedVersion: 1,
        freeMinutes: 90,
        ratePerHour: { amount: '0', currency: 'BDT' },
      }),
    );
    expect(changed.data.version).toBe(2);
    const rows = await storedTerms();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ version: 2, freeMinutes: 90, rateAmount: '0.0000' });
    expect(await auditedValues(home().user, rows[0]?.id ?? '', 'free_minutes')).toEqual([120, 90]);
  });

  it('#118 TC2 refuses a stale version, and no version for existing terms', async () => {
    await saveTerms(termsBody());
    await saveTerms(termsBody({ expectedVersion: 1, freeMinutes: 90 }));
    await expect(
      saveTerms(termsBody({ expectedVersion: 1, freeMinutes: 30 })),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    await expect(saveTerms(termsBody({ expectedVersion: null }))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'expectedVersion' }],
    });
    expect(await storedTerms()).toMatchObject([{ version: 2, freeMinutes: 90 }]);
  });

  it('#118 TC2 refuses a version for terms that do not exist yet', async () => {
    await expect(saveTerms(termsBody({ expectedVersion: 1 }))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'expectedVersion' }],
    });
    expect(await storedTerms()).toEqual([]);
  });

  it('#118 TC6 refuses an unknown or inactive supplier', async () => {
    const refusal = supplierRefusal(purchasingCommandErrors.supplierInactive.message);
    await expect(
      saveTerms(termsBody({ supplierId: directory.add('SUP-OFF', false) })),
    ).rejects.toMatchObject(refusal);
    await expect(saveTerms(termsBody({ supplierId: uuidv7() }))).rejects.toMatchObject(refusal);
    expect(await storedTerms()).toEqual([]);
  });

  it('#118 TC7 stores one row when the same command arrives twice, and refuses a changed body', async () => {
    const body = termsBody();
    const first = await saveTerms(body);
    expect(await saveTerms(body)).toEqual(first);
    expect(await storedTerms()).toHaveLength(1);
    await expect(saveTerms({ ...body, freeMinutes: 60 })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('#118 TC9 refuses a save when no branch is active', async () => {
    const controller = new PurchasingController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(home(), directory).ports,
      storage: new InMemoryObjectStorage(),
    });
    await expect(
      controller.saveSupplierWaitingTerms(requestOf(home().user, null), termsBody()),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    expect(await storedTerms()).toEqual([]);
  });
});
