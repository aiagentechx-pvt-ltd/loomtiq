import { labellingErrors } from '@loomtiq/contracts';
import { PrintRefusedError } from '@loomtiq/print';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { branchOf, database, home, insertPrinter } from './labelling-fixture';
import {
  controllerFor,
  fakeSender,
  jobAudits,
  otherBranchAtHome,
  otherTenant,
  printBody,
  refusalOf,
  requestAtHome,
  storedLog,
  storedPrinter,
  unit,
} from './print-labels-fixture';

/** 100 x 150 mm at 300 dpi, as `renderZpl` rounds it: the label width and length in dots. */
const WIDTH_AT_300_DPI = '^PW1181';
const LENGTH_AT_300_DPI = '^LL1772';
const INJECTED_LOT = '^XA~DG';

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
});

describe('print labels', () => {
  it('PRT-06 TC1 stores one job and three labels, sends ZPL for the printer dpi, and answers sent', async () => {
    const units = [unit(), unit(), unit()];
    const sender = fakeSender();
    const printerId = await storedPrinter();

    const printed = await controllerFor(units, sender).print(
      requestAtHome(),
      printBody(printerId, units),
    );

    expect(printed.data).toMatchObject({
      outcome: 'sent',
      labelCount: 3,
      codes: units.map(({ code }) => code),
    });
    const log = await storedLog();
    expect(log.jobs).toMatchObject([{ id: printed.data.jobId, printerId, kind: 'unit_face' }]);
    expect(log.labels.map(({ subjectId }) => subjectId).sort()).toEqual(
      units.map(({ id }) => id).sort(),
    );
    expect(log.outcomes).toMatchObject([{ jobId: printed.data.jobId, outcome: 'sent' }]);
    expect(sender.jobs).toHaveLength(1);
    expect(sender.jobs[0]?.host).toBe('192.168.50.20');
    expect(sender.jobs[0]?.zpl).toContain(WIDTH_AT_300_DPI);
    expect(sender.jobs[0]?.zpl).toContain(LENGTH_AT_300_DPI);
    expect(await jobAudits()).toContainEqual({ fieldName: 'label_count', afterValue: 3 });
  });

  it('PRT-06 TC2 the same command again returns the stored answer and sends once', async () => {
    const units = [unit()];
    const sender = fakeSender();
    const controller = controllerFor(units, sender);
    const body = printBody(await storedPrinter(), units);
    const first = await controller.print(requestAtHome(), body);

    expect(await controller.print(requestAtHome(), body)).toEqual(first);
    expect(sender.jobs).toHaveLength(1);
    expect((await storedLog()).outcomes).toHaveLength(1);
  });

  it('PRT-06 TC3 a retry of a job stored with no outcome sends once and records it', async () => {
    const units = [unit()];
    const body = printBody(await storedPrinter(), units);
    const stopped = fakeSender(new Error('the server stopped between commit and send'));
    await expect(controllerFor(units, stopped).print(requestAtHome(), body)).rejects.toThrow(
      'the server stopped',
    );
    expect((await storedLog()).outcomes).toEqual([]);

    const sender = fakeSender();
    const retried = await controllerFor(units, sender).print(requestAtHome(), body);

    expect(retried.data.outcome).toBe('sent');
    expect(sender.jobs).toHaveLength(1);
    expect(sender.jobs[0]?.zpl).toContain(units[0]?.code);
    const log = await storedLog();
    expect(log.jobs).toHaveLength(1);
    expect(log.outcomes).toMatchObject([{ outcome: 'sent' }]);
  });

  it('PRT-06 TC4 refuses a subject already printed for this kind, naming its code', async () => {
    const printedBefore = unit();
    const units = [printedBefore, unit()];
    const sender = fakeSender();
    const controller = controllerFor(units, sender);
    const printerId = await storedPrinter();
    await controller.print(requestAtHome(), printBody(printerId, [printedBefore]));

    expect(
      await refusalOf(controller.print(requestAtHome(), printBody(printerId, units))),
    ).toMatchObject({
      code: labellingErrors.alreadyPrinted.code,
      fields: [{ field: 'subjects', message: expect.stringContaining(printedBefore.code) }],
    });
    expect((await storedLog()).jobs).toHaveLength(1);
    expect(sender.jobs).toHaveLength(1);
  });

  it('PRT-06 TC5 a failed send records failed, answers printer_unreachable, and leaves the unit unprinted', async () => {
    const units = [unit()];
    const printerId = await storedPrinter();

    expect(
      await refusalOf(
        controllerFor(units, fakeSender('failed')).print(
          requestAtHome(),
          printBody(printerId, units),
        ),
      ),
    ).toMatchObject({ code: labellingErrors.printerUnreachable.code });
    expect((await storedLog()).outcomes).toMatchObject([{ outcome: 'failed' }]);

    const again = await controllerFor(units, fakeSender()).print(
      requestAtHome(),
      printBody(printerId, units),
    );
    expect(again.data.outcome).toBe('sent');
  });

  it('PRT-06 TC6 an unknown send answers unknown, and the unit then counts as printed', async () => {
    const units = [unit()];
    const printerId = await storedPrinter();
    const controller = controllerFor(units, fakeSender('unknown'));

    const printed = await controller.print(requestAtHome(), printBody(printerId, units));

    expect(printed.data.outcome).toBe('unknown');
    expect(
      await refusalOf(controller.print(requestAtHome(), printBody(printerId, units))),
    ).toMatchObject({ code: labellingErrors.alreadyPrinted.code });
  });

  it.each([
    ['another branch', () => otherBranchAtHome()],
    ['another tenant', () => branchOf(otherTenant())],
  ])(
    'PRT-06 TC7 refuses a subject of %s as not found and stores nothing',
    async (_case, branch) => {
      const stranger = unit({ branchId: branch() });
      const sender = fakeSender();
      const printerId = await storedPrinter();

      expect(
        await refusalOf(
          controllerFor([stranger], sender).print(
            requestAtHome(),
            printBody(printerId, [stranger]),
          ),
        ),
      ).toMatchObject({
        code: labellingErrors.subjectNotFound.code,
        fields: [{ field: 'subjects', message: expect.stringContaining(stranger.id) }],
      });
      expect((await storedLog()).jobs).toEqual([]);
      expect(sender.jobs).toEqual([]);
    },
  );

  it('PRT-06 TC9 a lot code holding printer commands reaches the sender escaped', async () => {
    const units = [unit({ values: { lot: INJECTED_LOT } })];
    const sender = fakeSender();

    await controllerFor(units, sender).print(
      requestAtHome(),
      printBody(await storedPrinter(), units),
    );

    const zpl = sender.jobs[0]?.zpl ?? '';
    expect(zpl.match(/\^XA/g)).toHaveLength(1);
    expect(zpl).not.toContain('~DG');
    expect(zpl).toContain('_5EXA_7EDG');
  });

  it('PRT-06 TC10 fifty subjects take as many statements as one', async () => {
    const printerId = await storedPrinter();
    const countedPrint = async (size: number) => {
      const units = Array.from({ length: size }, () => unit());
      counting.reset();
      await controllerFor(units, fakeSender(), counting.db).print(
        requestAtHome(),
        printBody(printerId, units),
      );
      return counting.statements();
    };

    const one = await countedPrint(1);
    const fifty = await countedPrint(50);

    expect(fifty).toBe(one);
  });

  it('PRT-06 TC8 refuses a printer whose label size differs from the layout, storing nothing', async () => {
    const units = [unit()];
    const printerId = await asUser(database, home().users.corporate, (tx) =>
      insertPrinter(tx, home(), { labelHeightMm: 50 }),
    );

    expect(
      await refusalOf(
        controllerFor(units, fakeSender()).print(requestAtHome(), printBody(printerId, units)),
      ),
    ).toMatchObject({ code: labellingErrors.labelTemplateSizeMismatch.code });
    expect((await storedLog()).jobs).toEqual([]);
  });

  it('PRT-06 a send the guarded sender refuses records failed and answers its reason', async () => {
    const units = [unit()];
    const refusing = fakeSender(
      new PrintRefusedError('printer_address_not_allowed', 'outside the narrowed networks'),
    );

    expect(
      await refusalOf(
        controllerFor(units, refusing).print(
          requestAtHome(),
          printBody(await storedPrinter(), units),
        ),
      ),
    ).toMatchObject({ code: labellingErrors.printerAddressNotAllowed.code });
    expect((await storedLog()).outcomes).toMatchObject([{ outcome: 'failed' }]);
  });

  it('PRT-06 refuses a printer that is switched off and stores nothing', async () => {
    const units = [unit()];
    const printerId = await asUser(database, home().users.corporate, (tx) =>
      insertPrinter(tx, home(), { active: false }),
    );

    expect(
      await refusalOf(
        controllerFor(units, fakeSender()).print(requestAtHome(), printBody(printerId, units)),
      ),
    ).toMatchObject({ code: labellingErrors.printerInactive.code });
    expect((await storedLog()).jobs).toEqual([]);
  });
});
