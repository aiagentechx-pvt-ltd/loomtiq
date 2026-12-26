import type { InspectionStandard } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { measuredSubjects, recordMeasuredValues } from '../application/measured-attributes';
import type { AttributeLink } from '../application/ports';

const COMMAND_ID = '01890000-0000-7000-8000-000000000001';
const REQUEST_ID = '01890000-0000-7000-8000-000000000002';
const links: AttributeLink[] = [{ characteristicCode: 'length', attributeCode: 'attr_a' }];

const units = [
  { id: 'unit-1', stockKeyId: 'key-1', state: 'finished' },
  { id: 'unit-2', stockKeyId: 'key-2', state: 'finished' },
];
const lengthOf = (unitId: string, value: string) => ({
  unitId,
  characteristicCode: 'length',
  value,
  unit: 'MTR',
});

describe('measuredSubjects', () => {
  it('#1420 TC1 gives each finished unit its linked measurement, as it was entered', () => {
    const measurements = [
      lengthOf('unit-1', '12.500000'),
      { unitId: 'unit-1', characteristicCode: 'pieces', value: '3.000000', unit: 'H87' },
      lengthOf('unit-2', '11.000000'),
    ];

    expect(measuredSubjects(COMMAND_ID, { links, units, measurements })).toEqual([
      {
        commandId: expect.any(String),
        stockKeyId: 'key-1',
        values: [{ attributeCode: 'attr_a', value: '12.5', unit: 'MTR' }],
      },
      {
        commandId: expect.any(String),
        stockKeyId: 'key-2',
        values: [{ attributeCode: 'attr_a', value: '11', unit: 'MTR' }],
      },
    ]);
  });

  describe('command ids', () => {
    const commandIds = () =>
      measuredSubjects(COMMAND_ID, {
        links,
        units,
        measurements: [lengthOf('unit-1', '12.5'), lengthOf('unit-2', '11')],
      }).map((subject) => subject.commandId);

    it('#1420 TC7 repeats the command ids for a retried decision', () => {
      expect(commandIds()).toEqual(commandIds());
    });

    it('#1420 TC7 gives each unit its own command id', () => {
      expect(new Set(commandIds()).size).toBe(units.length);
    });
  });
});

describe('recordMeasuredValues', () => {
  const standard: InspectionStandard = {
    code: 'standard_a',
    version: 1,
    packVersion: '1',
    label: 'Standard A',
    isDefault: true,
    unitLabel: 'Unit',
    minimumUnits: 1,
    characteristics: [{ code: 'length', label: 'Length', unit: 'MTR', required: true }],
    measures: [],
    scoringMethodKey: 'method_a',
    sampling: null,
    samplingTable: null,
  };
  // An empty object: any read through it fails the test.
  const session = {
    tx: {} as AppDatabase,
    input: { commandId: COMMAND_ID, requestId: REQUEST_ID },
    executeNested: vi.fn(),
  };

  it('#1420 TC6 reads nothing and calls no port when no standard has a link', async () => {
    const recordMeasuredAttributes = vi.fn();

    await recordMeasuredValues(session, 'branch-1', {
      standards: () => [{ standard, parameters: {} }],
      recordMeasuredAttributes,
    });

    expect(recordMeasuredAttributes).not.toHaveBeenCalled();
  });

  it('#1420 TC6 reads nothing when the host wires no port', async () => {
    const standards = () => [{ standard, parameters: {}, attributeLinks: links }];

    await expect(recordMeasuredValues(session, 'branch-1', { standards })).resolves.toBeUndefined();
  });
});
