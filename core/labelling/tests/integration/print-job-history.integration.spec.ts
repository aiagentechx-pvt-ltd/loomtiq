import { printJobPageSchema } from '@loomtiq/contracts';
import { readPrintJobs } from '../../application/read-print-jobs';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import {
  branchOf,
  database,
  home,
  insertJob,
  insertLabel,
  insertOutcome,
  insertPrinter,
} from './labelling-fixture';
import {
  controllerFor,
  fakeSender,
  otherBranchAtHome,
  otherTenant,
  refusalOf,
  requestAtHome,
} from './print-labels-fixture';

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

const readJobs = (query: unknown = {}, db = database.app) =>
  controllerFor([], fakeSender(), db).jobs(requestAtHome(), query);

/** A job of the home branch with one label per code; `sent` also stores a `sent` outcome. */
function storeJob(
  codes: readonly string[],
  options: { printerId?: string; reprintOfJobId?: string; sent?: boolean } = {},
): Promise<string> {
  const at = home();
  return asUser(database, at.users.corporate, async (tx) => {
    const reprint =
      options.reprintOfJobId === undefined
        ? {}
        : { reprintOfJobId: options.reprintOfJobId, reasonCode: 'label_missing' };
    const jobId = await insertJob(tx, at, {
      ...(options.printerId === undefined ? {} : { printerId: options.printerId }),
      ...reprint,
    });
    for (const subjectCode of codes) {
      await insertLabel(tx, at, { jobId, subjectCode });
    }
    if (options.sent !== false) {
      await insertOutcome(tx, at, jobId);
    }
    return jobId;
  });
}

describe('print job history', () => {
  it('PRT-06b TC1 lists the jobs newest first with who printed, the labels, the reprint reason and the outcome', async () => {
    const first = await storeJob(['HU0001']);
    const second = await storeJob(['HU0002', 'HU0003'], { sent: false });
    const third = await storeJob(['HU0001'], { reprintOfJobId: first });

    const page = printJobPageSchema.parse((await readJobs()).data);

    expect(page.nextPageToken).toBeNull();
    expect(page.rows.map((row) => [row.jobId, row.subjectCode])).toEqual([
      [third, 'HU0001'],
      [second, 'HU0002'],
      [second, 'HU0003'],
      [first, 'HU0001'],
    ]);
    expect(page.rows[0]).toMatchObject({
      kind: 'unit_face',
      printedBy: { id: home().users.corporate.id, name: 'Clerk A' },
      reprintReason: 'label_missing',
      reprintReasonLabel: 'Label is missing',
      outcome: 'sent',
    });
    expect(page.rows[1]).toMatchObject({ reprintReason: null, outcome: 'unknown' });
    expect(page.rows[3]).toMatchObject({
      reprintReason: null,
      reprintReasonLabel: null,
      outcome: 'sent',
    });
  });

  it('PRT-06b TC2 leaves out the jobs of another branch and of another tenant', async () => {
    const own = await storeJob(['HU0001']);
    const elsewhere = otherTenant();
    await asUser(database, elsewhere.users.corporate, async (tx) => {
      const jobId = await insertJob(tx, elsewhere);
      await insertLabel(tx, elsewhere, { jobId, subjectCode: 'HU9999' });
    });
    await asUser(database, home().users.corporate, async (tx) => {
      const branchId = otherBranchAtHome();
      const printerId = await insertPrinter(tx, home(), { branchId });
      const jobId = await insertJob(tx, home(), { branchId, printerId });
      await insertLabel(tx, home(), { jobId, branchId, subjectCode: 'HU8888' });
    });

    const page = printJobPageSchema.parse((await readJobs()).data);

    expect(page.rows.map((row) => row.jobId)).toEqual([own]);
  });

  it('PRT-06b TC3 takes the same statements to list 1 job and 50', async () => {
    const statementsFor = async () => {
      counting.reset();
      await readJobs({}, counting.db);
      return counting.statements();
    };
    await storeJob(['HU0001']);
    const forOne = await statementsFor();
    for (let more = 0; more < 49; more += 1) {
      await storeJob([`HU${more}`, `HU${more}-B`]);
    }

    const forFifty = await statementsFor();

    expect(forFifty).toBe(forOne);
  });

  it('PRT-06b pages through the labels without a gap or a repeat, and refuses a token it did not give', async () => {
    await storeJob(['HU0001', 'HU0002']);
    await storeJob(['HU0003', 'HU0004']);
    const seen: string[] = [];
    let pageToken: string | null = null;

    do {
      const query: { pageSize: number; pageToken?: string } = { pageSize: 3 };
      if (pageToken !== null) {
        query.pageToken = pageToken;
      }
      const page = printJobPageSchema.parse((await readJobs(query)).data);
      seen.push(...page.rows.map((row) => row.subjectCode));
      pageToken = page.nextPageToken;
    } while (pageToken !== null);

    expect(seen).toEqual(['HU0003', 'HU0004', 'HU0001', 'HU0002']);
    expect(await refusalOf(readJobs({ pageToken: 'not-a-token' }))).toMatchObject({
      code: 'WRITE-001',
    });
  });

  it('PRT-06b shows the user id as the name when the port cannot name who printed', async () => {
    await storeJob(['HU0001']);
    const at = home();

    const page = printJobPageSchema.parse(
      await readPrintJobs(
        {
          db: database.app,
          auth: {
            tenantId: at.users.corporate.tenantId,
            userId: at.users.corporate.id,
            assignment: at.users.corporate.assignment,
          },
          resolver: database.resolver,
          branchId: branchOf(at),
          personNames: async () => new Map(),
        },
        {},
      ),
    );

    expect(page.rows.map((row) => row.printedBy)).toEqual([
      { id: at.users.corporate.id, name: at.users.corporate.id },
    ]);
  });

  it('PRT-06b reads the reprint reasons from the pack', async () => {
    const reasons = controllerFor([], fakeSender()).reprintReasons();

    expect(reasons.data).toEqual([
      {
        code: 'label_missing',
        messageKey: 'labelling.reprint.label_missing',
        label: 'Label is missing',
      },
    ]);
  });
});
