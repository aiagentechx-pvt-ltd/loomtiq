import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { WorklistRow } from '@loomtiq/contracts';
import { DispositionScreen, type DispositionScreenProps } from './disposition-screen';
import { MemoryQualityApi } from './memory-quality-api';
import { readyRequestSample } from './quality-decision-sample';

/** A ready lot whose receiving found nothing outside tolerance. */
const cleanRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000003',
  number: 'INSP-00003',
};

/** Each render gets its own store, so a decision made in one story never leaks into another. */
function FreshDispositionScreen(props: Omit<DispositionScreenProps, 'api'>) {
  const [api] = useState(() => new MemoryQualityApi([readyRequestSample, cleanRequestSample]));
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

/** A lot ready for a decision, with the release and reject form. */
export const Ready: Story = {};

/** The lot has a package that weighed outside tolerance at receiving; its finding is listed. */
export const WithFindings: Story = {
  args: { requestId: readyRequestSample.requestId },
};
