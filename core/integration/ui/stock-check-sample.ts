import type { StockCheck } from '@loomtiq/contracts';
import { integrationSampleIds, sampleId } from './integration-sample';

const kilograms = (value: string) => ({ value, unit: 'KGM' });

/** The last check of the first sample connection, with one row of each result. */
export const stockCheckSample: StockCheck = {
  checkId: sampleId(71, 1),
  connectionId: integrationSampleIds.healthyConnection,
  snapshot: { id: sampleId(70, 1), takenAt: '2026-12-01T18:00:00.000Z', rowCount: 2310 },
  checkedAt: '2026-12-01T19:30:00.000Z',
  trigger: 'scheduled',
  totals: {
    compared: 2312,
    matched: 2306,
    mismatched: 2,
    inFlight: 1,
    unitDiffers: 1,
    onlyHere: 1,
    onlyThere: 1,
  },
  rows: [
    {
      itemCode: 'item_a',
      locationCode: 'LOC-A',
      here: kilograms('4200'),
      there: kilograms('4180'),
      difference: kilograms('20'),
      result: 'mismatched',
    },
    {
      itemCode: 'item_b',
      locationCode: 'LOC-A',
      here: kilograms('28604.5'),
      there: kilograms('28611'),
      difference: kilograms('-6.5'),
      result: 'mismatched',
    },
    {
      itemCode: 'item_c',
      locationCode: 'LOC-B',
      here: kilograms('150'),
      there: kilograms('100'),
      difference: kilograms('50'),
      result: 'in_flight',
    },
    {
      itemCode: 'item_d',
      locationCode: 'LOC-B',
      here: { value: '300', unit: 'H87' },
      there: kilograms('600'),
      difference: null,
      result: 'unit_differs',
    },
    {
      itemCode: 'item_e',
      locationCode: 'LOC-A',
      here: kilograms('13762'),
      there: null,
      difference: null,
      result: 'only_here',
    },
    {
      itemCode: 'item_f',
      locationCode: 'LOC-C',
      here: null,
      there: kilograms('75'),
      difference: null,
      result: 'only_there',
    },
  ],
};
