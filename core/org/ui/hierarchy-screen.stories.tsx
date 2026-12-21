import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type {
  CostCentreData,
  UnitDetailData,
  UnitNode,
  UnitParentOptions,
} from '@loomtiq/contracts';
import { HierarchyScreen } from './hierarchy-screen';
import type { UnitApi } from './unit-api';

function uuid(n: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(n).padStart(12, '0')}`;
}

type Level = UnitNode['level'];

function node(
  n: number,
  level: Level,
  code: string,
  name: string,
  parent: number | null,
): UnitNode {
  return {
    id: uuid(n),
    level,
    code,
    name,
    active: true,
    activeFrom: '2026-04-01',
    inactiveFrom: null,
    parentId: parent === null ? null : uuid(parent),
    version: 1,
  };
}

export const SAMPLE_UNITS: UnitNode[] = [
  node(1, 'company', 'DEMO', 'Demo Industries', null),
  node(2, 'division', '10', 'Food division', 1),
  node(3, 'region_zone', '11', 'West region zone', 2),
  node(4, 'region', '111', 'Midlands', 3),
  node(5, 'zone', '1111', 'Riverside zone', 4),
  node(6, 'branch', 'RIV', 'Riverside plant', 5),
  node(7, 'branch', 'LKS', 'Lakeside plant', 5),
  node(8, 'zone', '1112', 'Oakdale zone', 4),
  node(9, 'division', '20', 'Knitting division', 1),
];

function step(n: number) {
  const unit = SAMPLE_UNITS[n - 1];
  if (!unit) {
    throw new Error(`no sample unit ${n}`);
  }
  return { id: unit.id, level: unit.level, code: unit.code, name: unit.name };
}

const riversideZone: UnitDetailData = {
  ...(SAMPLE_UNITS[4] as UnitNode),
  path: [step(1), step(2), step(3), step(4), step(5)],
  parent: step(4),
  address: null,
  changes: [
    {
      effectiveOn: '2026-10-01',
      kind: 'moved',
      parent: { level: 'region', code: '111', name: 'Midlands' },
      previous: { level: 'region', code: '110', name: 'Western Midlands' },
      reason: 'Regional restructure',
      by: 'Priya Nair',
      recordedAt: '2026-09-28T05:00:00.000Z',
    },
    {
      effectiveOn: '2026-04-01',
      kind: 'created',
      parent: { level: 'region', code: '110', name: 'Western Midlands' },
      previous: null,
      reason: null,
      by: 'Priya Nair',
      recordedAt: '2026-03-28T05:00:00.000Z',
    },
  ],
  createdAt: '2026-03-28T05:00:00.000Z',
  updatedAt: '2026-09-28T05:00:00.000Z',
};

function costCentre(n: number, code: string, description: string): CostCentreData {
  return {
    id: uuid(100 + n),
    code,
    description,
    active: true,
    mustBeChosenOn: [],
    mappings: [],
    allMappings: [],
    version: 1,
    createdAt: '2026-04-01T05:00:00.000Z',
    updatedAt: '2026-04-01T05:00:00.000Z',
  };
}

/** Reads the sample tree. Writes are refused, so a story never changes. */
const sample: UnitApi = {
  async tree() {
    return { asOf: '2026-11-24', rows: SAMPLE_UNITS };
  },
  async detail(id) {
    return id === riversideZone.id ? riversideZone : null;
  },
  async parentOptions(level) {
    return { level, parentLevel: 'division', rows: [], nextPageToken: null };
  },
  async costCentres() {
    return [
      costCentre(1, 'CC-110', 'Riverside zone operations'),
      costCentre(2, 'CC-114', 'Riverside zone logistics'),
    ];
  },
  async create() {
    return { ok: false, failure: { code: 'WRITE-001', message: 'Stories do not save.' } };
  },
  async createBranch() {
    return { ok: false, failure: { code: 'WRITE-001', message: 'Stories do not save.' } };
  },
  async move() {
    return { ok: false, failure: { code: 'WRITE-001', message: 'Stories do not save.' } };
  },
  async setInactive() {
    return { ok: false, failure: { code: 'WRITE-001', message: 'Stories do not save.' } };
  },
};

const meta = {
  title: 'Administration/Organisation hierarchy',
  component: HierarchyScreen,
} satisfies Meta<typeof HierarchyScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

const args = {
  api: sample,
  canSave: true,
  canEdit: true,
  canCreateBranch: true,
  today: '2026-11-24',
  onOpenCostCentres: () => {},
};

/** Riverside zone open in the tree. */
export const OrganisationHierarchy: Story = {
  args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /1111\s+Riverside zone/ }));
  },
};

/** Nothing chosen yet. */
export const NoUnitChosen: Story = { args };

function parentPage(rows: UnitParentOptions['rows'], nextPageToken: string | null) {
  return { level: 'branch' as const, parentLevel: 'zone' as const, rows, nextPageToken };
}

const zoneParents: UnitParentOptions['rows'] = [8, 5].map((n) => ({
  ...step(n),
  level: 'zone' as const,
  path: [step(1), step(2), step(3), step(4)],
}));

/** The New unit drawer with its parent list open, the parents read by `parentOptions`. */
function parentPickerStory(parentOptions: UnitApi['parentOptions']): Story {
  return {
    args: { ...args, api: { ...sample, parentOptions } },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(await canvas.findByRole('button', { name: 'New unit' }));
      // The drawer is drawn outside the canvas.
      const page = within(canvasElement.ownerDocument.body);
      await userEvent.click(await page.findByRole('combobox', { name: 'Parent unit' }));
    },
  };
}

/** The first page of parents is still being read. */
export const ParentsLoading = parentPickerStory(() => new Promise(() => {}));

/** Every parent fits on the first page. */
export const ParentsReady = parentPickerStory(async () => parentPage(zoneParents, null));

/** More parents exist: the list ends with Load more. */
export const ParentsMoreAvailable = parentPickerStory(async () =>
  parentPage(zoneParents, 'next-page'),
);

/** No active parent exists for the level. */
export const ParentsEmpty = parentPickerStory(async () => parentPage([], null));

/** The read failed: the picker shows its empty state. */
export const ParentsFailed = parentPickerStory(() => Promise.reject(new Error('offline')));
