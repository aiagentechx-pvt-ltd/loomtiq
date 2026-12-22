import { permissionKey } from '@loomtiq/auth';
import { labellingErrors } from '@loomtiq/contracts';
import { printSave, reprintSave } from '../../domain/permissions';
import { database } from './labelling-fixture';
import {
  controllerFor,
  fakeSender,
  jobAudits,
  printBody,
  refusalOf,
  reprintBody,
  requestAtHome,
  storedLog,
  storedPrinter,
  unit,
} from './print-labels-fixture';

const PRINT_ONLY = [permissionKey(printSave)];
const REPRINT_ONLY = [permissionKey(reprintSave)];

beforeEach(async () => {
  await database.reset();
});

/** Prints one unit for the first time, so a reprint has something to repeat. */
async function printedUnit(sender = fakeSender()) {
  const units = [unit()];
  const first = printBody(await storedPrinter(), units);
  const controller = controllerFor(units, sender);
  const printed = await controller.print(requestAtHome(), first);
  return { controller, first, units, firstJobId: printed.data.jobId };
}

describe('reprint labels', () => {
  it('PRT-07 a first print by a user with only labelling.print.save is sent and records one outcome', async () => {
    const units = [unit()];
    const sender = fakeSender();
    const body = printBody(await storedPrinter(), units);

    const printed = await controllerFor(units, sender).print(requestAtHome(PRINT_ONLY), body);

    expect(printed.data.outcome).toBe('sent');
    expect((await storedLog()).outcomes).toMatchObject([
      { jobId: printed.data.jobId, outcome: 'sent' },
    ]);
    expect(sender.jobs).toHaveLength(1);
  });

  it('PRT-07 TC1 stores a new job that links to the first print with its reason, audits it and sends once more', async () => {
    const sender = fakeSender();
    const { controller, first, firstJobId } = await printedUnit(sender);

    const reprinted = await controller.reprint(requestAtHome(), reprintBody(first));

    expect(reprinted.data).toMatchObject({ outcome: 'sent', labelCount: 1 });
    expect(reprinted.data.jobId).not.toBe(firstJobId);
    const { jobs, outcomes } = await storedLog();
    const stored = jobs.find((job) => job.id === reprinted.data.jobId);
    expect(stored).toMatchObject({ reprintOfJobId: firstJobId, reasonCode: 'label_missing' });
    expect(jobs.find((job) => job.id === firstJobId)).toMatchObject({
      reprintOfJobId: null,
      reasonCode: null,
    });
    expect(outcomes.filter((outcome) => outcome.jobId === reprinted.data.jobId)).toHaveLength(1);
    expect(sender.jobs).toHaveLength(2);
    const audits = await jobAudits();
    expect(audits).toContainEqual({ fieldName: 'reason_code', afterValue: 'label_missing' });
    expect(audits).toContainEqual({ fieldName: 'reprint_of_job_id', afterValue: firstJobId });
  });

  it('PRT-07 TC2 refuses a reason the pack does not list, storing and sending nothing', async () => {
    const sender = fakeSender();
    const { controller, first } = await printedUnit(sender);

    expect(
      await refusalOf(controller.reprint(requestAtHome(), reprintBody(first, 'because_i_said'))),
    ).toMatchObject({
      code: labellingErrors.reprintReasonUnknown.code,
      fields: [{ field: 'reasonCode', message: expect.stringContaining('because_i_said') }],
    });
    expect((await storedLog()).jobs).toHaveLength(1);
    expect(sender.jobs).toHaveLength(1);
  });

  it('PRT-07 TC3 refuses a unit never printed, naming its code', async () => {
    const units = [unit()];
    const sender = fakeSender();
    const body = reprintBody(printBody(await storedPrinter(), units));

    expect(
      await refusalOf(controllerFor(units, sender).reprint(requestAtHome(), body)),
    ).toMatchObject({
      code: labellingErrors.nothingToReprint.code,
      fields: [{ field: 'subjects', message: expect.stringContaining(units[0]?.code ?? '') }],
    });
    expect((await storedLog()).jobs).toEqual([]);
    expect(sender.jobs).toEqual([]);
  });

  it('PRT-07 TC3 refuses a unit whose only print failed', async () => {
    const units = [unit()];
    const body = printBody(await storedPrinter(), units);
    await refusalOf(controllerFor(units, fakeSender('failed')).print(requestAtHome(), body));
    const sender = fakeSender();

    expect(
      await refusalOf(controllerFor(units, sender).reprint(requestAtHome(), reprintBody(body))),
    ).toMatchObject({ code: labellingErrors.nothingToReprint.code });
    expect(sender.jobs).toEqual([]);
  });

  it('PRT-07 a unit whose print has an unknown outcome can be reprinted, as it counts as printed', async () => {
    const sender = fakeSender('unknown');
    const { controller, first } = await printedUnit(sender);

    const reprinted = await controller.reprint(requestAtHome(), reprintBody(first));

    // The same sender answers both sends, so the reprint's own outcome is unknown too.
    expect(reprinted.data).toMatchObject({ outcome: 'unknown', labelCount: 1 });
    expect(sender.jobs).toHaveLength(2);
  });

  it('PRT-07 TC4 refuses a user with only labelling.print.save, storing nothing', async () => {
    const sender = fakeSender();
    const { controller, first } = await printedUnit(sender);

    await expect(
      controller.reprint(requestAtHome(PRINT_ONLY), reprintBody(first)),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect((await storedLog()).jobs).toHaveLength(1);
    expect(sender.jobs).toHaveLength(1);
  });

  it('PRT-07 a supervisor with only labelling.reprint.save reprints and its outcome is recorded', async () => {
    const { controller, first } = await printedUnit();

    const reprinted = await controller.reprint(requestAtHome(REPRINT_ONLY), reprintBody(first));

    expect(reprinted.data.outcome).toBe('sent');
    expect((await storedLog()).outcomes).toHaveLength(2);
  });

  it('PRT-07 TC5 the same command twice stores one job and sends once', async () => {
    const sender = fakeSender();
    const { controller, first } = await printedUnit(sender);
    const body = reprintBody(first);

    const once = await controller.reprint(requestAtHome(), body);
    const again = await controller.reprint(requestAtHome(), body);

    expect(again).toEqual(once);
    expect((await storedLog()).jobs).toHaveLength(2);
    expect(sender.jobs).toHaveLength(2);
  });

  it('PRT-07 TC6 a second reprint links to the first print, not to the reprint', async () => {
    const { controller, first, firstJobId } = await printedUnit();
    await controller.reprint(requestAtHome(), reprintBody(first));

    await controller.reprint(requestAtHome(), reprintBody(first));

    const { jobs } = await storedLog();
    const reprints = jobs.filter((job) => job.reprintOfJobId !== null);
    expect(reprints).toHaveLength(2);
    expect(reprints.map((job) => job.reprintOfJobId)).toEqual([firstJobId, firstJobId]);
    expect(reprints.map((job) => job.reasonCode)).toEqual(['label_missing', 'label_missing']);
  });
});
