import { eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { parseNetworks, type PrinterJob, type SendOutcome } from '@loomtiq/print';
import { asUser, auditEntryProbe, type SeededTenant } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { LabellingController } from '../../api/labelling.controller';
import type { LabellingRequest } from '../../api/request';
import type { LabelSubject } from '../../application/ports';
import { permissions } from '../../index';
import type { LabelTemplateEntry } from '../../pack/label-templates-topic';
import { printJob, printJobLabel, printJobOutcome } from '../../infra/schema';
import { branchOf, database, home, insertPrinter } from './labelling-fixture';

export const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const ALL_KEYS = permissions.map(permissionKey);
export const SITE_NETWORKS = '192.168.50.0/24';

/** The one reason the fixture's pack lists. */
const REPRINT_REASON = 'label_missing';

const unitLayout: LabelTemplateEntry = {
  kind: 'unit_face',
  handlingUnitTypeKey: null,
  template: {
    widthMm: '100',
    heightMm: '150',
    elements: [
      {
        type: 'code128',
        field: 'code',
        xMm: '5',
        yMm: '5',
        widthMm: '90',
        heightMm: '20',
        onlyIfFits: false,
      },
      { type: 'text', field: 'code', xMm: '5', yMm: '30', sizeMm: '6' },
      { type: 'text', field: 'lot', xMm: '5', yMm: '40', sizeMm: '4' },
    ],
  },
};

export function otherTenant(): SeededTenant {
  const tenant = database.fixture.tenants.find((candidate) => candidate.id !== home().id);
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

export function otherBranchAtHome(): string {
  const branch = home().branches.find((candidate) => candidate.id !== branchOf(home()));
  if (!branch) {
    throw new Error(`tenant ${home().id} needs a second branch`);
  }
  return branch.id;
}

let unitCount = 0;

/** A received unit of the home branch, as the owning module would describe it. */
export function unit(overrides: Partial<LabelSubject> = {}): LabelSubject {
  unitCount += 1;
  return {
    kind: 'handling_unit',
    id: uuidv7(),
    branchId: branchOf(home()),
    code: `HU-${String(unitCount).padStart(6, '0')}`,
    handlingUnitTypeKey: null,
    values: { lot: 'LOT-1' },
    ...overrides,
  };
}

/**
 * Records every job and answers with `outcome`, throws it as if the server stopped mid-send, or
 * runs it, so a test can act while the send is under way.
 */
export function fakeSender(outcome: SendOutcome | Error | (() => Promise<SendOutcome>) = 'sent') {
  const jobs: PrinterJob[] = [];
  return {
    jobs,
    send: async (job: PrinterJob): Promise<SendOutcome> => {
      jobs.push(job);
      if (outcome instanceof Error) {
        throw outcome;
      }
      return typeof outcome === 'function' ? outcome() : outcome;
    },
  };
}

/**
 * The host's subject port. It hands back every subject asked for whatever its branch, so the
 * module's own branch check is what these tests see.
 */
export function controllerFor(
  known: readonly LabelSubject[],
  sender: ReturnType<typeof fakeSender>,
  db = database.app,
): LabellingController {
  return new LabellingController({
    db,
    catalogue,
    resolver: database.resolver,
    ports: {
      allowedNetworks: () => parseNetworks(SITE_NETWORKS),
      issueCodes: { issue: async () => [] },
      labelSubjects: async (_tx, _branchId, refs) =>
        known.filter((subject) => refs.some((ref) => ref.id === subject.id)),
      labelTemplates: () => [unitLayout],
      personNames: async (_tx, ids) => new Map(ids.map((id) => [id, 'Clerk A'])),
      reprintReasons: () => [
        { code: REPRINT_REASON, messageKey: 'labelling.reprint.label_missing' },
      ],
      reprintReasonLabels: new Map([[REPRINT_REASON, 'Label is missing']]),
      sender,
    },
  });
}

type SeededUser = SeededTenant['users']['corporate'] | SeededTenant['users']['branch'][number];

/** A signed-in user with the given keys (every labelling key by default), working at `activeBranchId`. */
export function requestAs(
  user: SeededUser,
  activeBranchId: string,
  keys: readonly string[] = ALL_KEYS,
): LabellingRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(keys),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId,
    },
  };
}

export function requestAtHome(keys: readonly string[] = ALL_KEYS): LabellingRequest {
  return requestAs(home().users.corporate, branchOf(home()), keys);
}

export function printBody(printerId: string, subjects: readonly LabelSubject[]) {
  return {
    commandId: uuidv7(),
    printerId,
    kind: 'unit_face',
    copies: 1,
    subjects: subjects.map(({ kind, id }) => ({ kind, id })),
  };
}

export function reprintBody(first: ReturnType<typeof printBody>, reasonCode = REPRINT_REASON) {
  return { ...first, commandId: uuidv7(), reasonCode };
}

export function storedPrinter(): Promise<string> {
  return asUser(database, home().users.corporate, (tx) =>
    insertPrinter(tx, home(), { host: '192.168.50.20', dpi: 300 }),
  );
}

export async function refusalOf(print: Promise<unknown>) {
  try {
    await print;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody();
    }
    throw error;
  }
  throw new Error('the print was not refused');
}

export function storedLog() {
  return asUser(database, home().users.corporate, async (tx) => ({
    jobs: await tx.select().from(printJob),
    labels: await tx.select().from(printJobLabel),
    outcomes: await tx.select().from(printJobOutcome),
  }));
}

export function jobAudits() {
  return asUser(database, home().users.corporate, (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName, afterValue: auditEntryProbe.afterValue })
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entity, 'print_job')),
  );
}
