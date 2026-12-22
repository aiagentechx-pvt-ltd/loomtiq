import 'reflect-metadata';
import {
  locationListSchema,
  packageLabelsSchema,
  printResultSchema,
  stockPageSchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { escapeFieldData, type PrinterJob } from '@loomtiq/print';
import { useTestDatabase } from '@loomtiq/testing';
import { demoFinishedGoods } from '../demo/seed-data';
import { useInspectionHost } from './inspection-host-support';

const database = useTestDatabase();

const SITE_NETWORK = '192.168.10.0/24';
const PRINTER_ADDRESS = '192.168.10.20';
const METADATA_ADDRESS = '169.254.169.254';
const POLY_BAG_RECEIPT_INDEX = 2;
const SENT = 'sent' as const;

/** Keeps each job it is asked to send and answers that it was sent, so no socket opens. */
function fakeSender() {
  const jobs: PrinterJob[] = [];
  return {
    jobs,
    send: (job: PrinterJob) => {
      jobs.push(job);
      return Promise.resolve(SENT);
    },
  };
}

function printerBody(overrides: object = {}) {
  return {
    commandId: uuidv7(),
    printerId: null,
    expectedVersion: null,
    name: 'Receiving dock',
    host: PRINTER_ADDRESS,
    dpi: 203,
    labelWidthMm: 100,
    labelHeightMm: 150,
    active: true,
    ...overrides,
  };
}

function idIn(ids: Readonly<Record<string, string>>, code: string): string {
  const id = ids[code];
  if (!id) {
    throw new Error(`The seed made no ${code}.`);
  }
  return id;
}

describe('#920 printing through the host', () => {
  const sender = fakeSender();
  const host = useInspectionHost(database, {
    printNetworks: `${SITE_NETWORK},169.254.0.0/16`,
    printerSender: sender,
  });
  const { attempt, step } = host;

  beforeEach(() => {
    sender.jobs.length = 0;
  });

  async function savePrinter(
    shift: { branchId: string; owner: string },
    name: string,
    overrides: object = {},
  ) {
    await step(shift, {
      method: 'POST',
      path: '/v1/labelling/printers',
      bearer: shift.owner,
      body: printerBody({ name, ...overrides }),
    });
    const printers = await step<{ id: string; name: string }[]>(shift, {
      method: 'GET',
      path: '/v1/labelling/printers',
      bearer: shift.owner,
    });
    const saved = printers.find((printer) => printer.name === name);
    if (!saved) {
      throw new Error('The printer was saved but not listed.');
    }
    return saved.id;
  }

  it('#920 TC3 prints a package, a unit and a place with their code or path as the barcode value', async () => {
    const shift = await host.startShift();
    const facePrinterId = await savePrinter(shift, 'Face printer');
    const binPrinterId = await savePrinter(shift, 'Bin printer', {
      host: '192.168.10.21',
      labelHeightMm: 50,
    });

    const receiptId = shift.seeded.expectedReceiptIds[POLY_BAG_RECEIPT_INDEX];
    const labels = packageLabelsSchema.parse(
      await step(shift, {
        method: 'GET',
        path: `/v1/purchasing/expected-receipts/${receiptId}/package-labels`,
        bearer: shift.owner,
      }),
    ).labels;
    const declared = labels[0];

    const finishedStock = stockPageSchema.parse(
      await step(shift, {
        method: 'GET',
        path: `/v1/inventory/stock?itemId=${idIn(shift.seeded.itemIds, demoFinishedGoods.itemCode)}&locationId=${idIn(shift.seeded.locationIds, demoFinishedGoods.locationCode)}&pageSize=50`,
        bearer: shift.owner,
      }),
    );
    const unit = finishedStock.rows.find((line) => line.handlingUnit !== null)?.handlingUnit;

    const places = locationListSchema.parse(
      await step(shift, {
        method: 'GET',
        path: '/v1/inventory/locations?type=storage',
        bearer: shift.owner,
      }),
    );
    const place = places.rows.find((row) => row.code === demoFinishedGoods.locationCode);
    if (!declared || !unit || !place) {
      throw new Error('The seed left no declared package, handling unit or finished-goods place.');
    }

    for (const request of [
      { printerId: facePrinterId, kind: 'unit_face', subject: 'declared_package', id: declared.id },
      { printerId: facePrinterId, kind: 'unit_face', subject: 'handling_unit', id: unit.id },
      { printerId: binPrinterId, kind: 'bin', subject: 'place', id: place.id },
    ]) {
      await step(shift, {
        method: 'POST',
        path: '/v1/labelling/print',
        bearer: shift.storekeeper,
        body: {
          commandId: uuidv7(),
          printerId: request.printerId,
          kind: request.kind,
          copies: 1,
          subjects: [{ kind: request.subject, id: request.id }],
        },
      });
    }

    expect(sender.jobs).toHaveLength(3);
    const [packageJob, unitJob, placeJob] = sender.jobs;
    expect(packageJob?.zpl).toContain(escapeFieldData(declared.packageCode));
    expect(unitJob?.zpl).toContain(escapeFieldData(unit.code));
    expect(placeJob?.zpl).toContain(escapeFieldData(place.path));
  });

  it('#920 prints new pallet labels with codes from the seeded pallet series', async () => {
    const shift = await host.startShift();
    const printerId = await savePrinter(shift, 'Pallet printer');
    const printed = printResultSchema.parse(
      await step(shift, {
        method: 'POST',
        path: '/v1/labelling/new-pallet-labels',
        bearer: shift.storekeeper,
        body: { commandId: uuidv7(), printerId, count: 2 },
      }),
    );
    expect(printed.codes).toEqual(['PAL-000001', 'PAL-000002']);
    expect(printed.outcome).toBe(SENT);
    expect(sender.jobs).toHaveLength(1);
    for (const code of printed.codes) {
      expect(sender.jobs[0]?.zpl).toContain(escapeFieldData(code));
    }
  });

  it('#920 TC4 refuses to register the cloud metadata address even when its range is listed', async () => {
    const shift = await host.startShift();
    const answer = await attempt(shift, {
      method: 'POST',
      path: '/v1/labelling/printers',
      bearer: shift.owner,
      body: printerBody({ host: METADATA_ADDRESS }),
    });
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(answer.body.code).toBe('printer_address_not_allowed');
  });

  it('#920 TC5 answers 403 to a print from a user without labelling.print.save', async () => {
    const shift = await host.startShift();
    const printerId = await savePrinter(shift, 'Face printer');
    const answer = await attempt(shift, {
      method: 'POST',
      path: '/v1/labelling/print',
      bearer: shift.clerk,
      body: {
        commandId: uuidv7(),
        printerId,
        kind: 'unit_face',
        copies: 1,
        subjects: [{ kind: 'handling_unit', id: uuidv7() }],
      },
    });
    expect(answer.status).toBe(403);
    expect(sender.jobs).toEqual([]);
  });
});

describe('#920 printing when no network is allowed', () => {
  const host = useInspectionHost(database, { printNetworks: '' });

  it('#920 TC2 answers printing_not_configured to a printer save', async () => {
    const shift = await host.startShift();
    const answer = await host.attempt(shift, {
      method: 'POST',
      path: '/v1/labelling/printers',
      bearer: shift.owner,
      body: printerBody(),
    });
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(answer.body.code).toBe('printing_not_configured');
  });
});
