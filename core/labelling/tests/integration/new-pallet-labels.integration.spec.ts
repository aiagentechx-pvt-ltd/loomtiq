import { labellingErrors } from '@loomtiq/contracts';
import { NumberingError } from '@loomtiq/numbering';
import { parseNetworks } from '@loomtiq/print';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { LabellingController } from '../../api/labelling.controller';
import type { IssuedSeries } from '../../application/ports';
import type { LabelTemplateEntry } from '../../pack/label-templates-topic';
import { branchOf, database, home } from './labelling-fixture';
import {
  catalogue,
  fakeSender,
  jobAudits,
  refusalOf,
  requestAtHome,
  SITE_NETWORKS,
  storedLog,
  storedPrinter,
} from './print-labels-fixture';

const palletLayout: LabelTemplateEntry = {
  kind: 'pallet',
  handlingUnitTypeKey: null,
  template: {
    widthMm: '100',
    heightMm: '150',
    elements: [{ type: 'text', field: 'code', xMm: '5', yMm: '5', sizeMm: '10' }],
  },
};

const REPRINT_REASON = 'label_missing';

beforeEach(async () => {
  await database.reset();
});

/** Hands out PAL-000001 onwards and records each call, or has no series for the company. */
function fakeIssueCodes(options: { hasSeries: boolean } = { hasSeries: true }) {
  const calls: { branchId: string; series: IssuedSeries; count: number }[] = [];
  let last = 0;
  return {
    calls,
    issue: async (
      _tx: AppDatabase,
      request: { branchId: string; series: IssuedSeries },
      count: number,
    ) => {
      calls.push({ ...request, count });
      if (!options.hasSeries) {
        throw new NumberingError('series_not_found', 'No number series exists for that key.');
      }
      return Array.from({ length: count }, () => {
        last += 1;
        return `PAL-${String(last).padStart(6, '0')}`;
      });
    },
  };
}

function controllerWith(
  issueCodes: ReturnType<typeof fakeIssueCodes>,
  sender: ReturnType<typeof fakeSender>,
): LabellingController {
  return new LabellingController({
    db: database.app,
    catalogue,
    resolver: database.resolver,
    ports: {
      allowedNetworks: () => parseNetworks(SITE_NETWORKS),
      issueCodes,
      labelSubjects: async () => [],
      labelTemplates: () => [palletLayout],
      personNames: async (_tx, ids) => new Map(ids.map((id) => [id, 'Clerk A'])),
      reprintReasons: () => [
        { code: REPRINT_REASON, messageKey: 'labelling.reprint.label_missing' },
      ],
      sender,
    },
  });
}

async function newPalletBody(count: number) {
  return { commandId: uuidv7(), printerId: await storedPrinter(), count };
}

describe('new pallet labels', () => {
  it('PRT-08 TC1 issues five codes in order, stores one job with them and sends five labels with the codes only', async () => {
    const issueCodes = fakeIssueCodes();
    const sender = fakeSender();
    const body = await newPalletBody(5);

    const printed = await controllerWith(issueCodes, sender).newPalletLabels(requestAtHome(), body);

    const codes = ['PAL-000001', 'PAL-000002', 'PAL-000003', 'PAL-000004', 'PAL-000005'];
    expect(printed.data).toMatchObject({ outcome: 'sent', labelCount: 5, codes });
    expect(issueCodes.calls).toEqual([{ branchId: branchOf(home()), series: 'pallet', count: 5 }]);
    const { jobs, labels, outcomes } = await storedLog();
    expect(jobs).toMatchObject([{ id: printed.data.jobId, kind: 'pallet', copies: 1 }]);
    expect(labels.map((label) => label.subjectCode).sort()).toEqual(codes);
    expect(labels.every((label) => label.subjectKind === 'issued_code' && label.subjectId)).toBe(
      true,
    );
    expect(outcomes).toMatchObject([{ jobId: printed.data.jobId, outcome: 'sent' }]);
    expect(sender.jobs).toHaveLength(1);
    const zpl = sender.jobs[0]?.zpl ?? '';
    expect(codes.every((code) => zpl.includes(code))).toBe(true);
    expect(zpl.split('^XA')).toHaveLength(codes.length + 1);
    expect(await jobAudits()).toEqual(
      expect.arrayContaining([{ fieldName: 'label_count', afterValue: 5 }]),
    );
  });

  it('PRT-08 TC2 answers the same five codes to the same commandId and issues nothing new', async () => {
    const issueCodes = fakeIssueCodes();
    const sender = fakeSender();
    const controller = controllerWith(issueCodes, sender);
    const body = await newPalletBody(5);
    const first = await controller.newPalletLabels(requestAtHome(), body);

    const again = await controller.newPalletLabels(requestAtHome(), body);

    expect(again.data).toEqual(first.data);
    expect(issueCodes.calls).toHaveLength(1);
    const { jobs, labels } = await storedLog();
    expect(jobs).toHaveLength(1);
    expect(labels).toHaveLength(5);
    expect(sender.jobs).toHaveLength(1);
  });

  it('PRT-08 TC3 keeps the codes issued when the send fails, and a reprint of an issued code works', async () => {
    const issueCodes = fakeIssueCodes();
    const body = await newPalletBody(2);
    expect(
      await refusalOf(
        controllerWith(issueCodes, fakeSender('failed')).newPalletLabels(requestAtHome(), body),
      ),
    ).toMatchObject({ code: labellingErrors.printerUnreachable.code });
    const { jobs, labels, outcomes } = await storedLog();
    expect(jobs).toHaveLength(1);
    expect(labels.map((label) => label.subjectCode).sort()).toEqual(['PAL-000001', 'PAL-000002']);
    expect(outcomes).toMatchObject([{ outcome: 'failed' }]);
    const issued = labels[0];
    if (!issued?.subjectId) {
      throw new Error('the failed job stored no issued code');
    }
    const sender = fakeSender();

    const reprinted = await controllerWith(issueCodes, sender).reprint(requestAtHome(), {
      commandId: uuidv7(),
      printerId: body.printerId,
      kind: 'pallet',
      copies: 1,
      subjects: [{ kind: 'issued_code', id: issued.subjectId }],
      reasonCode: REPRINT_REASON,
    });

    expect(reprinted.data).toMatchObject({
      outcome: 'sent',
      labelCount: 1,
      codes: [issued.subjectCode],
    });
    expect(sender.jobs[0]?.zpl).toContain(issued.subjectCode);
    expect((await storedLog()).jobs.find((job) => job.id === reprinted.data.jobId)).toMatchObject({
      reprintOfJobId: jobs[0]?.id,
      reasonCode: REPRINT_REASON,
    });
  });

  it('PRT-08 TC4 refuses with series_not_found and writes nothing when the company has no pallet series', async () => {
    const sender = fakeSender();
    const body = await newPalletBody(3);

    await expect(
      controllerWith(fakeIssueCodes({ hasSeries: false }), sender).newPalletLabels(
        requestAtHome(),
        body,
      ),
    ).rejects.toMatchObject({ code: 'series_not_found' });

    const { jobs, labels, outcomes } = await storedLog();
    expect([jobs, labels, outcomes]).toEqual([[], [], []]);
    expect(await jobAudits()).toEqual([]);
    expect(sender.jobs).toHaveLength(0);
  });
});
