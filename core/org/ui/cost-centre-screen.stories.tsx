import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CostCentreData, CostCentreMappingData } from '@loomtiq/contracts';
import type { CostCentreApi } from './cost-centre-api';
import { CostCentreScreen } from './cost-centre-screen';
import { SAMPLE_UNITS } from './hierarchy-screen.stories';

function uuid(n: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(200 + n).padStart(12, '0')}`;
}

function mapping(unitIndex: number): CostCentreMappingData {
  const unit = SAMPLE_UNITS[unitIndex];
  if (!unit) {
    throw new Error(`no sample unit ${unitIndex}`);
  }
  return {
    id: uuid(50 + unitIndex),
    unitId: unit.id,
    level: unit.level,
    unitCode: unit.code,
    unitName: unit.name,
    validFrom: '2026-04-01',
    validTo: null,
  };
}

function centre(
  n: number,
  code: string,
  description: string,
  mapped: readonly number[],
  mustBeChosenOn: string[],
  active = true,
): CostCentreData {
  const mappings = mapped.map(mapping);
  return {
    id: uuid(n),
    code,
    description,
    active,
    mustBeChosenOn,
    mappings,
    allMappings: mappings,
    version: 1,
    createdAt: '2026-04-01T05:00:00.000Z',
    updatedAt: '2026-04-01T05:00:00.000Z',
  };
}

const rows: CostCentreData[] = [
  centre(1, 'CC-100', 'Corporate office', [0], []),
  centre(2, 'CC-110', 'Riverside zone operations', [4], ['stock_issue']),
  centre(3, 'CC-114', 'Riverside zone logistics', [4], ['stock_issue', 'expense_voucher']),
  centre(4, 'CC-210', 'Riverside plant maintenance', [5], ['expense_voucher']),
  centre(5, 'CC-220', 'Lakeside plant', [6], []),
  centre(6, 'CC-410', 'Oakdale transport', [], [], false),
];

/** Lists the sample cost centres. Writes are refused, so a story never changes. */
const sample: CostCentreApi = {
  async list() {
    return { asOf: '2026-11-24', rows, total: rows.length };
  },
  async get(id) {
    return rows.find((row) => row.id === id) ?? null;
  },
  async units() {
    return SAMPLE_UNITS;
  },
  async create() {
    return { ok: false, failure: { code: 'WRITE-001', message: 'Stories do not save.' } };
  },
  async update() {
    return { ok: false, failure: { code: 'WRITE-001', message: 'Stories do not save.' } };
  },
};

const meta = {
  title: 'Administration/Cost centres',
  component: CostCentreScreen,
} satisfies Meta<typeof CostCentreScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The cost centre screen with the sample list. */
export const CostCentres: Story = {
  args: { api: sample, canSave: true, canEdit: true, today: '2026-11-24' },
};
