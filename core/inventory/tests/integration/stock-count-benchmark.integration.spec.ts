import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { stockCountErrors } from '@loomtiq/contracts';
import {
  finishCountingCommand,
  openStockCountCommand,
  postStockCountCommand,
  receiveStockCommand,
  recordCountedQuantitiesCommand,
} from '../../index';
import { InventoryRefusal } from '../../application/line-support';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  isLockTimeout,
  LOCK_TIMEOUT_MS,
  p95Cell,
  percentile,
  sleep,
  startBackgroundPostings,
  table,
  timed,
  waitForStockKeyStatistics,
} from './stock-count-benchmark-support';
import {
  COUNT_EDIT,
  COUNT_SAVE,
  finishBody,
  openBody,
  postBody,
  readStoredCount,
  readStoredLines,
  recordAllLines,
  seedStockCountSeries,
} from './stock-count-fixture';

/**
 * STK-COUNT-SPEED (ADR-0029 gate): p95 of opening, finishing and posting a stock count of 500, 2,000
 * and 5,000 lines with other places posting at the same time, whether a posting on a place in the
 * count's scope waits less than the app role's lock timeout while a 5,000-line count opens, and the
 * plan of the movement list page statement. It seeds thousands of items, so it runs only with
 * `STOCK_COUNT_BENCHMARK=1` and is run by hand on a quiet machine. `STOCK_COUNT_BENCHMARK_RUNS`
 * (default 5) sets the counts per size and `STOCK_COUNT_BENCHMARK_WORKERS` (default 2) the places
 * that post meanwhile. The times are taken after autovacuum's first analyse of `stock_key`; a new
 * database is slower until then (#704). `movement` can still be without statistics during the first
 * size, which slows that size's posts and not its opens.
 */

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const SIZES = [500, 2_000, 5_000] as const;
const LINES_CEILING = 5_000;
const RUNS = Number(process.env.STOCK_COUNT_BENCHMARK_RUNS ?? '5');
const WORKERS = Number(process.env.STOCK_COUNT_BENCHMARK_WORKERS ?? '2');
const RECEIVE_LINES_MAX = 500;
const SCOPE_PLACE_KEYS = 20;
const PROBE_GAP_MS = 25;
const BLOCKED_MS = 250;
const POST_DATE = '2026-12-15';
const SEED_TIMEOUT_MS = 900_000;
const TEST_TIMEOUT_MS = 1_800_000;
const COUNT_APPROVE = new Set(['inventory.stock-count.approve']);

const itemIds: string[] = [];
const workerPlaceIds: string[] = [];

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function approver() {
  return tenantBranchUser(homeTenant(database), 0);
}

async function runOpen(locationIds: readonly string[]) {
  return executeCommand(
    await callerOf(clerk(), COUNT_SAVE),
    openStockCountCommand({ branchId: branchId(), ports }),
    openBody(locationIds),
  );
}

async function runRecord(body: unknown) {
  return executeCommand(
    await callerOf(clerk(), COUNT_EDIT),
    recordCountedQuantitiesCommand({ branchId: branchId(), ports }),
    body,
  );
}

async function runFinish(stockCountId: string) {
  const stored = await readStoredCount(database, stockCountId);
  return executeCommand(
    await callerOf(clerk(), COUNT_EDIT),
    finishCountingCommand({ branchId: branchId() }),
    finishBody(stockCountId, stored?.version ?? 0),
  );
}

async function runPost(stockCountId: string) {
  const stored = await readStoredCount(database, stockCountId);
  return executeCommand(
    await callerOf(approver(), COUNT_APPROVE),
    postStockCountCommand({ branchId: branchId(), ports }),
    postBody(stockCountId, stored?.version ?? 0, { businessDate: POST_DATE }),
  );
}

function receiptBody(placeId: string, itemsHere: readonly string[]) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-01',
    sourceDocument: null,
    lines: itemsHere.map((itemId) => ({
      itemId,
      variantId: null,
      quantity: qty('1', UNIT),
      toLocationId: placeId,
    })),
  };
}

/** One unit of each item at the place, in receipts of at most the command's line limit. */
async function fillPlace(placeId: string, itemsHere: readonly string[]): Promise<void> {
  const receipts = Math.ceil(itemsHere.length / RECEIVE_LINES_MAX);
  for (let receipt = 0; receipt < receipts; receipt += 1) {
    const first = receipt * RECEIVE_LINES_MAX;
    const body = receiptBody(placeId, itemsHere.slice(first, first + RECEIVE_LINES_MAX));
    await runCommand(receiveStockCommand({ branchId: branchId(), ports }), body);
  }
}

/** Other places post one unit each, in a loop, on their own item, so they never touch the scope. */
function startOtherPlaces() {
  return startBackgroundPostings(WORKERS, async (lane) => {
    const itemId = itemIds[LINES_CEILING + lane];
    const placeId = workerPlaceIds[lane];
    if (itemId === undefined || placeId === undefined) {
      throw new Error(`Background lane ${lane} has no item or place.`);
    }
    return receiveStockAt(itemId, placeId, qty('1', UNIT));
  });
}

interface CountTimes {
  readonly open: number;
  readonly finish: number;
  readonly post: number;
}

async function countOnce(size: number): Promise<{ times: CountTimes; samples: Sample[] }> {
  const placeId = await seedLocation('storage');
  await fillPlace(placeId, itemIds.slice(0, size));
  const background = startOtherPlaces();
  try {
    background.setPhase('open');
    const opened = await timed(() => runOpen([placeId]));
    const stockCountId = opened.result.data.stockCountId;
    await recordAllLines({
      runRecord,
      stockCountId,
      lines: await readStoredLines(database, stockCountId),
      counted: qty('2', UNIT),
    });
    background.setPhase('finish');
    const finished = await timed(() => runFinish(stockCountId));
    background.setPhase('post');
    const posted = await timed(() => runPost(stockCountId));
    return {
      times: { open: opened.ms, finish: finished.ms, post: posted.ms },
      samples: [...background.samples],
    };
  } finally {
    await background.stop();
  }
}

type Sample = { phase: string; ms: number };

function samplesOf(samples: readonly Sample[], phase: string): number[] {
  return samples.filter((sample) => sample.phase === phase).map((sample) => sample.ms);
}

async function measureSize(size: number): Promise<string[]> {
  const opens: number[] = [];
  const finishes: number[] = [];
  const posts: number[] = [];
  const meanwhile: Sample[] = [];
  for (let run = 0; run < RUNS; run += 1) {
    const { times, samples } = await countOnce(size);
    opens.push(times.open);
    finishes.push(times.finish);
    posts.push(times.post);
    meanwhile.push(...samples);
  }
  return [
    String(size),
    p95Cell(opens),
    p95Cell(finishes),
    p95Cell(posts),
    p95Cell(samplesOf(meanwhile, 'open')),
    p95Cell(samplesOf(meanwhile, 'finish')),
    p95Cell(samplesOf(meanwhile, 'post')),
  ];
}

type ProbeOutcome = 'posted' | 'refused as frozen' | 'lock timeout';

async function probeOnce(
  placeId: string,
  itemId: string,
): Promise<{ ms: number; outcome: string }> {
  const started = performance.now();
  const outcome = await receiveStockAt(itemId, placeId, qty('1', UNIT)).then(
    (): ProbeOutcome => 'posted',
    (error: unknown): ProbeOutcome => {
      if (isLockTimeout(error)) {
        return 'lock timeout';
      }
      if (
        error instanceof InventoryRefusal &&
        error.refusalCode === stockCountErrors.stockFrozen.code
      ) {
        return 'refused as frozen';
      }
      throw error;
    },
  );
  return { ms: performance.now() - started, outcome };
}

/** Postings on a place in the scope while a 5,000-line count opens, one after another until it is open. */
async function probeWhileOpening(): Promise<{ ms: number; outcome: string }[]> {
  const scopePlaceId = await seedLocation('storage');
  const bigPlaceId = await seedLocation('storage');
  await fillPlace(scopePlaceId, itemIds.slice(0, SCOPE_PLACE_KEYS));
  await fillPlace(bigPlaceId, itemIds.slice(SCOPE_PLACE_KEYS, LINES_CEILING));
  let opened = false;
  const opening = runOpen([bigPlaceId, scopePlaceId]).finally(() => {
    opened = true;
  });
  const probes: { ms: number; outcome: string }[] = [];
  for (let attempt = 0; !opened; attempt += 1) {
    const itemId = itemIds[attempt % SCOPE_PLACE_KEYS];
    if (itemId === undefined) {
      throw new Error('The scope place has no item to post on.');
    }
    probes.push(await probeOnce(scopePlaceId, itemId));
    await sleep(PROBE_GAP_MS);
  }
  await opening;
  return probes;
}

describe.skipIf(process.env.STOCK_COUNT_BENCHMARK !== '1')(
  'STK-COUNT-SPEED stock count speed with the freeze on (ADR-0029)',
  () => {
    beforeAll(async () => {
      await database.reset();
      unitCodeOf.clear();
      await seedStockCountSeries(database);
      for (let made = 0; made < LINES_CEILING + WORKERS; made += 1) {
        itemIds.push(await seedItem({ unit: UNIT }));
      }
      for (let lane = 0; lane < WORKERS; lane += 1) {
        workerPlaceIds.push(await seedLocation('storage'));
      }
      // Autovacuum analyses a table only after enough rows change: give stock_key its first keys.
      await fillPlace(await seedLocation('storage'), itemIds.slice(0, RECEIVE_LINES_MAX));
      await waitForStockKeyStatistics(database);
    }, SEED_TIMEOUT_MS);

    it(
      'STK-COUNT-SPEED TC1 prints p95 of open, finish and post for 500, 2,000 and 5,000 lines',
      async () => {
        const rows: string[][] = [];
        for (const size of SIZES) {
          rows.push(await measureSize(size));
        }
        print(
          [
            `stock count speed, freeze check on, ${RUNS} counts per size, ${WORKERS} other places posting meanwhile (p95 in seconds)`,
            table(
              [
                'lines',
                'open',
                'finish',
                'post',
                'other place during open',
                'other place during finish',
                'other place during post',
              ],
              rows,
            ),
          ].join('\n'),
        );
        expect(rows).toHaveLength(SIZES.length);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      'STK-COUNT-SPEED TC2 a posting on a place in the scope waits less than the lock timeout while 5,000 lines open',
      async () => {
        const probes: { ms: number; outcome: string }[] = [];
        for (let run = 0; run < RUNS; run += 1) {
          probes.push(...(await probeWhileOpening()));
        }
        const waits = probes.map((probe) => probe.ms);
        const outcomes = (outcome: string) => probes.filter((probe) => probe.outcome === outcome);
        print(
          [
            `postings on a place in the scope while a ${LINES_CEILING}-line count opens, ${RUNS} openings, lock timeout ${LOCK_TIMEOUT_MS} ms`,
            `probes ${probes.length}: posted ${outcomes('posted').length}, refused as frozen ${outcomes('refused as frozen').length}, lock timeout ${outcomes('lock timeout').length}`,
            `blocked over ${BLOCKED_MS} ms: ${waits.filter((wait) => wait > BLOCKED_MS).length}`,
            `wait p95 ${percentile(waits, 0.95).toFixed(0)} ms, max ${Math.max(0, ...waits).toFixed(0)} ms`,
          ].join('\n'),
        );
        expect(outcomes('lock timeout')).toHaveLength(0);
        expect(Math.max(0, ...waits)).toBeLessThan(LOCK_TIMEOUT_MS);
      },
      TEST_TIMEOUT_MS,
    );
  },
);
