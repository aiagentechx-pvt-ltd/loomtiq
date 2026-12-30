import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { PageFrame } from '@loomtiq/ui/shell';
import { MemorySupplierQualityApi } from './memory-measures-api';
import { SupplierQualityActions } from './supplier-quality-actions';
import type { SupplierQualityApi } from './supplier-quality-api';
import { qualityTrendSample, supplierQualitySample } from './supplier-quality-sample';
import { SupplierQualityScreen } from './supplier-quality-screen';
import { useSupplierQuality } from './use-supplier-quality';

/** The screen under the header a host gives it. */
function SupplierQualityPage({ api }: { api: SupplierQualityApi }) {
  const [months, setMonths] = useState(3);
  const [supplierId, setSupplierId] = useState<string>();
  const report = useSupplierQuality({
    api,
    months,
    supplierId,
    onMonthsChange: setMonths,
    onSupplierChange: setSupplierId,
  });
  return (
    <PageFrame
      crumbs={[]}
      titleKey="quality.mis.title"
      actions={
        <SupplierQualityActions report={report} branchName="Unit P03" businessDate="2026-12-24" />
      }
    >
      <SupplierQualityScreen report={report} />
    </PageFrame>
  );
}

const meta = {
  title: 'Quality/Supplier quality screen',
  component: SupplierQualityPage,
  args: { api: new MemorySupplierQualityApi() },
} satisfies Meta<typeof SupplierQualityPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Three suppliers, one of them without a score; a week without a scored lot leaves a gap. */
export const Figures: Story = {};

/** The branch keeps figures only since December, and the pack sets no limit. */
export const LateStart: Story = {
  args: {
    api: new MemorySupplierQualityApi(
      { ...supplierQualitySample, figuresStartOn: '2026-12-01' },
      { ...qualityTrendSample, limit: null },
    ),
  },
};
