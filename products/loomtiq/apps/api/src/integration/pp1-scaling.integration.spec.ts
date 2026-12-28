import 'reflect-metadata';
import { recipePaths, type Recipe, type SaveRecipeVersionResult } from '@loomtiq/contracts';
import { addDecimal } from '@loomtiq/decimal';
import { useTestDatabase } from '@loomtiq/testing';
import {
  kilograms,
  readBatchRecipe,
  readOrder,
  releaseBatch,
  usePaintsPlant,
  type Plant,
} from './paints-host-support';

const database = useTestDatabase();

/** The recipe of the demo in percent, times 1,000 kg. */
const LINES_OF_1000_KG = {
  'RM-WATER': '200',
  'RM-DISPERSANT': '10',
  'RM-DEFOAMER': '5',
  'RM-TITANIUM': '220',
  'RM-CALCIUM': '140',
  'RM-EMULSION': '380',
  'RM-COALESCENT': '20',
  'RM-THICKENER': '15',
  'RM-TINT-BLUE': '6',
  'RM-BIOCIDE': '4',
};

describe('PP1 a batch order scaled from its recipe', () => {
  const startPlant = usePaintsPlant(database);

  async function linesOf(plant: Plant, orderId: string): Promise<Record<string, string>> {
    const { lines } = await readOrder(plant, orderId);
    return Object.fromEntries(lines.map(({ item, rounded }) => [item.code, rounded?.value ?? '']));
  }

  const totalOf = (lines: Record<string, string>) =>
    Object.values(lines).reduce((sum, value) => addDecimal(sum, value), '0');

  /** A new version of the recipe with half of its emulsion replaced by water, published. */
  async function publishNewVersion(plant: Plant): Promise<void> {
    const { recipeId } = await readBatchRecipe(plant);
    const planner = plant.as('PLAN-1');
    const path = recipePaths.detail.replace('{recipeId}', recipeId);
    const [published] = (await planner.get<Recipe>(path)).versions;
    if (published?.basis !== 'by_percentage') {
      throw new Error('The demo recipe is not by percentage.');
    }
    const changed: Record<string, string> = { 'RM-WATER': '39', 'RM-EMULSION': '19' };
    const draft = await planner.post<SaveRecipeVersionResult>(recipePaths.saveVersion, {
      recipe: { kind: 'existing', recipeId },
      basis: 'by_percentage',
      batchUnit: published.batchUnit,
      lines: published.lines.map(({ item, percentage, tolerance, balance }) => ({
        itemId: item.id,
        percentage: changed[item.code] ?? percentage,
        tolerance,
        balance,
      })),
      outputs: published.outputs.map(({ role, item, expected }) => ({
        role,
        itemId: item.id,
        expected,
      })),
    });
    await plant.as('MGR-1').post(recipePaths.publishVersion, {
      recipeVersionId: draft.recipeVersionId,
      expectedVersion: draft.version,
    });
  }

  it('PP1 TC1, TC2, TC3 1,000 kg gives every line its exact quantity, and a number of the series', async () => {
    const plant = await startPlant();
    const { orderId, number } = await releaseBatch(plant, { kilos: '1000' });

    const lines = await linesOf(plant, orderId);
    expect(lines).toEqual(LINES_OF_1000_KG);
    expect(totalOf(lines)).toBe('1000');
    expect(number).toBe('PB-00001');
  });

  it('PP1 TC2 the water takes what rounding leaves of 333 kg', async () => {
    const plant = await startPlant();
    const { orderId } = await releaseBatch(plant, { kilos: '333' });

    const { residue } = await readOrder(plant, orderId);
    const lines = await linesOf(plant, orderId);
    expect(totalOf(lines)).toBe('333');
    expect(lines).toMatchObject({ 'RM-WATER': '66.59', 'RM-TINT-BLUE': '2', 'RM-BIOCIDE': '1.33' });
    expect(residue).toEqual({ quantity: kilograms('-0.01'), lineNo: 1 });
  });

  it('PP1 TC4 a later recipe version leaves a released order as it was', async () => {
    const plant = await startPlant();
    const first = await releaseBatch(plant, { kilos: '1000' });
    const released = await readOrder(plant, first.orderId);
    await publishNewVersion(plant);

    expect(await readOrder(plant, first.orderId)).toEqual(released);
    const second = await releaseBatch(plant, { kilos: '1000' });
    expect(await linesOf(plant, second.orderId)).toMatchObject({
      'RM-WATER': '390',
      'RM-EMULSION': '190',
    });
  });
});
