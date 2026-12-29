import { samplingPlanSchema } from '@loomtiq/contracts';
import { createDatabase, uuidv7 } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { Pool } from 'pg';
import { NEEDED_SEED_KEYS } from './grants';
import { seedDemo } from './seed';
import { demoItems, demoItemsKeptInUnits } from './seed-data';
import { declaredPackagesOf } from './seed-documents';
import { demoSamplingPlan } from './seed-quality-data';
import { demoSampledRollOrder } from './seed-roll-data';

/** A typed database no test reaches: its pool never connects unless a query runs, and none runs. */
const unusedDatabase = createDatabase(
  new Pool({ connectionString: 'postgresql://unused@127.0.0.1:1/unused' }),
);

describe('#2277 the sampled inspection of the demo seed', () => {
  it('#2277 TC1 the plan passes the contract', () => {
    expect(samplingPlanSchema.safeParse(demoSamplingPlan).error).toBeUndefined();
  });

  it('#2277 TC1 ten rolls of an inspected fabric add up to the order line', () => {
    const [line] = demoSampledRollOrder.lines;
    const rolls = declaredPackagesOf(line);
    const total = rolls.reduce((sum, roll) => addDecimal(sum, roll.quantity.value), '0');
    expect(compareDecimal(total, line.value)).toBe(0);
    expect(new Set(rolls.map(({ label }) => label)).size).toBe(10);
    expect(demoItemsKeptInUnits).toContain(line.itemCode);
    expect(demoItems.find(({ code }) => code === line.itemCode)).toMatchObject({
      inspectionRequired: true,
    });
  });

  it('#2277 TC4 a seeding user without the key that starts inspections is stopped, naming it', async () => {
    const withoutInspection = new Set<string>(NEEDED_SEED_KEYS);
    withoutInspection.delete('quality.inspection.save');

    await expect(
      seedDemo({
        db: unusedDatabase,
        tenantId: uuidv7(),
        userId: uuidv7(),
        granted: withoutInspection,
      }),
    ).rejects.toThrow(/quality\.inspection\.save/);
  });
});
