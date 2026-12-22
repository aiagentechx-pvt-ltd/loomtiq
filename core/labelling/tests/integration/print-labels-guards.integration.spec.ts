import { AuthErrorCode } from '@loomtiq/auth';
import { labellingErrors } from '@loomtiq/contracts';
import { PrintRefusedError } from '@loomtiq/print';
import { asUser } from '@loomtiq/testing';
import { printFlowErrors } from '../../application/refusal';
import { database, home, insertPrinter } from './labelling-fixture';
import {
  controllerFor,
  fakeSender,
  otherBranchAtHome,
  printBody,
  refusalOf,
  requestAs,
  requestAtHome,
  storedLog,
  storedPrinter,
  unit,
} from './print-labels-fixture';

const outsideScope = { code: AuthErrorCode.outsideScope };

beforeEach(async () => {
  await database.reset();
});

/** Prints once with a send that stops part way, leaving the job stored with no outcome. */
async function printLeftWithoutOutcome(body: ReturnType<typeof printBody>, units = [unit()]) {
  const stopped = fakeSender(new Error('the server stopped between commit and send'));
  await expect(controllerFor(units, stopped).print(requestAtHome(), body)).rejects.toThrow(
    'the server stopped',
  );
}

describe('print labels: sending window and guards', () => {
  it('PRT-06 refuses a second first print of a unit while the first is still being sent', async () => {
    const units = [unit()];
    const printerId = await storedPrinter();
    let secondPrint: unknown;
    const sender = fakeSender(async () => {
      secondPrint = await refusalOf(
        controllerFor(units, fakeSender()).print(requestAtHome(), printBody(printerId, units)),
      );
      return 'sent';
    });

    await controllerFor(units, sender).print(requestAtHome(), printBody(printerId, units));

    expect(secondPrint).toMatchObject({ code: labellingErrors.alreadyPrinted.code });
    expect((await storedLog()).jobs).toHaveLength(1);
  });

  it('PRT-06 a job left with no outcome blocks a new first print of its unit', async () => {
    const units = [unit()];
    const printerId = await storedPrinter();
    await printLeftWithoutOutcome(printBody(printerId, units), units);

    expect(
      await refusalOf(
        controllerFor(units, fakeSender()).print(requestAtHome(), printBody(printerId, units)),
      ),
    ).toMatchObject({ code: labellingErrors.alreadyPrinted.code });
  });

  it('PRT-06 two sends of one command id end with one stored outcome and no conflict', async () => {
    const units = [unit()];
    const body = printBody(await storedPrinter(), units);
    await printLeftWithoutOutcome(body, units);
    let concurrentOutcome: string | undefined;
    const sender = fakeSender(async () => {
      const concurrent = await controllerFor(units, fakeSender('unknown')).print(
        requestAtHome(),
        body,
      );
      concurrentOutcome = concurrent.data.outcome;
      return 'sent';
    });

    const answer = await controllerFor(units, sender).print(requestAtHome(), body);

    expect(answer.data.outcome).toBe('unknown');
    expect(concurrentOutcome).toBe('unknown');
    expect((await storedLog()).outcomes).toMatchObject([{ outcome: 'unknown' }]);
  });

  it('PRT-06 a retry from another active branch is refused before anything is sent', async () => {
    const units = [unit()];
    const body = printBody(await storedPrinter(), units);
    await printLeftWithoutOutcome(body, units);
    const sender = fakeSender();
    const elsewhere = requestAs(home().users.corporate, otherBranchAtHome());

    await expect(controllerFor(units, sender).print(elsewhere, body)).rejects.toMatchObject(
      outsideScope,
    );
    expect(sender.jobs).toEqual([]);
    expect((await storedLog()).outcomes).toEqual([]);
  });

  it('PRT-06 a job over the sender size limit records failed and answers print_job_too_large', async () => {
    const units = [unit()];
    const tooLarge = fakeSender(new PrintRefusedError('print_job_too_large', 'over 65536 bytes'));

    expect(
      await refusalOf(
        controllerFor(units, tooLarge).print(
          requestAtHome(),
          printBody(await storedPrinter(), units),
        ),
      ),
    ).toMatchObject({ code: printFlowErrors.printJobTooLarge.code });
    expect((await storedLog()).outcomes).toMatchObject([{ outcome: 'failed' }]);
  });

  it('PRT-06 a layout value the subject lacks is refused as label_value_missing, storing nothing', async () => {
    const units = [unit({ values: {} })];

    expect(
      await refusalOf(
        controllerFor(units, fakeSender()).print(
          requestAtHome(),
          printBody(await storedPrinter(), units),
        ),
      ),
    ).toMatchObject({
      code: printFlowErrors.labelValueMissing.code,
      fields: [{ field: 'subjects', message: expect.stringContaining('lot') }],
    });
    expect((await storedLog()).jobs).toEqual([]);
  });

  it('PRT-06 refuses a bin label for a unit as kind_not_for_subject', async () => {
    const units = [unit()];
    const body = { ...printBody(await storedPrinter(), units), kind: 'bin' };

    expect(
      await refusalOf(controllerFor(units, fakeSender()).print(requestAtHome(), body)),
    ).toMatchObject({ code: labellingErrors.kindNotForSubject.code });
    expect((await storedLog()).jobs).toEqual([]);
  });

  it('PRT-06 refuses a branch user printing at a branch outside their scope', async () => {
    const otherBranch = otherBranchAtHome();
    const units = [unit({ branchId: otherBranch })];
    const printerId = await asUser(database, home().users.corporate, (tx) =>
      insertPrinter(tx, home(), { branchId: otherBranch }),
    );
    const [branchUser] = home().users.branch;
    if (!branchUser) {
      throw new Error('the fixture needs a branch user');
    }
    const sender = fakeSender();

    await expect(
      controllerFor(units, sender).print(
        requestAs(branchUser, otherBranch),
        printBody(printerId, units),
      ),
    ).rejects.toMatchObject(outsideScope);
    expect(sender.jobs).toEqual([]);
  });
});
