import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { PageFrame } from '@loomtiq/ui/shell';
import { MemoryInventoryMeasuresApi } from './memory-measures-api';
import type { InventoryMeasuresApi } from './measures-api';
import { StockHealthActions } from './stock-health-actions';
import { stockHealthSample } from './stock-health-sample';
import { StockHealthScreen } from './stock-health-screen';
import { useStockHealth } from './use-stock-health';

interface StockHealthPageProps {
  api: InventoryMeasuresApi;
  /** The person may see stock counts. */
  canSeeCounts: boolean;
}

/** The screen under the header a host gives it. */
function StockHealthPage({ api, canSeeCounts }: StockHealthPageProps) {
  const [chosenDays, setChosenDays] = useState<number>();
  const health = useStockHealth({
    stockApi: api,
    countApi: canSeeCounts ? api : undefined,
    chosenDays,
    onDaysChange: setChosenDays,
  });
  return (
    <PageFrame
      crumbs={[]}
      titleKey="inventory.mis.title"
      actions={
        <StockHealthActions health={health} branchName="Unit P03" businessDate="2026-12-24" />
      }
    >
      <StockHealthScreen health={health} />
    </PageFrame>
  );
}

const meta = {
  title: 'Inventory/Stock health screen',
  component: StockHealthPage,
  args: { api: new MemoryInventoryMeasuresApi(), canSeeCounts: true },
} satisfies Meta<typeof StockHealthPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Six tiles and four cards; one zone is overfull and one has no capacity. */
export const Figures: Story = {};

/** A person who may not see stock counts has no accuracy tile and no accuracy card. */
export const WithoutCounts: Story = { args: { canSeeCounts: false } };

/** An edition whose pack sets no bands and no days. */
export const PackSetsNothing: Story = {
  args: {
    api: new MemoryInventoryMeasuresApi(undefined, undefined, {
      ...stockHealthSample,
      stockAge: { ...stockHealthSample.stockAge, bands: null, oldAfterDays: null },
      idleStock: { ...stockHealthSample.idleStock, days: null, dayChoices: [] },
    }),
  },
};
