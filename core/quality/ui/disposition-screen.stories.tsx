import { useState } from 'react';
import { userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { WorklistRow } from '@loomtiq/contracts';
import { DispositionScreen, type DispositionScreenProps } from './disposition-screen';
import { MemoryQualityApi } from './memory-quality-api';
import { readyRequestSample } from './quality-decision-sample';
import { inspectionPlacesSample } from './quality-sample';

/** A ready lot whose receiving found nothing outside tolerance. */
const cleanRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000003',
  number: 'INSP-00003',
};

/** A lot with everything the header can say: variant, deadline, place and flags. */
const fullHeaderSample: WorklistRow = {
  ...cleanRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000004',
  number: 'INSP-00004',
  priority: 'urgent',
  isOverdue: true,
  variant: { id: '0199b2a0-7c31-7abc-8def-040000000001', code: 'V-1', label: 'Zinc coated' },
  dueDate: '2026-12-03',
  place: inspectionPlacesSample[0] ?? null,
};

/** Each render gets its own store, so a decision made in one story never leaks into another. */
function FreshDispositionScreen(props: Omit<DispositionScreenProps, 'api'>) {
  const [api] = useState(
    () => new MemoryQualityApi([readyRequestSample, cleanRequestSample, fullHeaderSample]),
  );
  return <DispositionScreen api={api} {...props} />;
}

const meta = {
  title: 'Quality/Disposition screen',
  component: FreshDispositionScreen,
  args: {
    requestId: cleanRequestSample.requestId,
    canDecide: true,
    onDecided: () => undefined,
  },
} satisfies Meta<typeof FreshDispositionScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A lot ready for a decision: the four result tiles, the results card and the Disposition card with Release chosen. */
export const Ready: Story = {};

/** The lot has a package that weighed outside tolerance at receiving; its finding is a card after the results. */
export const WithFindings: Story = {
  args: { requestId: readyRequestSample.requestId },
};

/** The header names the variant, the deadline and the place, and flags Urgent and Overdue. */
export const FullHeader: Story = {
  args: { requestId: fullHeaderSample.requestId },
};

/** Reject the lot is chosen: the remarks become a required reason and the button says Confirm reject. */
export const RejectChosen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('radio', { name: 'Reject the lot' }));
  },
};
