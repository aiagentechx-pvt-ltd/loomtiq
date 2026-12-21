import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { ChoiceTiles, type ChoiceTileItem } from '../components/choice-tiles';

const meta = { title: 'ChoiceTiles' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const dispositionLabel = 'Disposition';
const dispositionItems: ChoiceTileItem<string>[] = [
  {
    key: 'partial',
    title: 'Partial release',
    description: 'Release 38 packages; move failed packages to quarantine',
  },
  { key: 'hold', title: 'Hold and re-inspect', description: 'Inspect 30% more packages' },
  {
    key: 'reject',
    title: 'Reject lot',
    description: 'Not allowed — 2 packages failed',
    disabled: true,
  },
  { key: 'concession', title: 'Concession', description: 'Needs QA head approval' },
];

const inspectionLabel = 'Inspection type';
const inspectionItems: ChoiceTileItem<string>[] = [
  { key: 'four', title: '4-point sample', description: 'On the cutting table' },
  { key: 'gsm', title: 'GSM / lab swatch' },
  { key: 'trim', title: 'Trims AQL' },
];

const directionLabel = 'Direction';
const directionItems: ChoiceTileItem<string>[] = [
  { key: 'in', title: 'Inward', icon: 'tray-check', description: 'Source system to Loomtiq' },
  { key: 'out', title: 'Outward', icon: 'megaphone', description: 'Loomtiq to source system' },
];

const grnModeLabel = 'GRN mode';
const grnModeItems: ChoiceTileItem<string>[] = [
  { key: 'full', title: 'Full GRN', description: 'Close the ASN' },
  { key: 'partial', title: 'Partial GRN', description: 'Confirm received packages now' },
];

function DispositionStory() {
  const [value, setValue] = useState('partial');
  return (
    <ChoiceTiles
      aria-label={dispositionLabel}
      value={value}
      onChange={setValue}
      items={dispositionItems}
    />
  );
}

function LargeTapTargetStory() {
  const [value, setValue] = useState('four');
  return (
    <ChoiceTiles
      aria-label={inspectionLabel}
      size="large"
      value={value}
      onChange={setValue}
      items={inspectionItems}
    />
  );
}

function WithIconStory() {
  const [value, setValue] = useState('in');
  return (
    <ChoiceTiles
      aria-label={directionLabel}
      value={value}
      onChange={setValue}
      items={directionItems}
    />
  );
}

function MultipleStory() {
  const [value, setValue] = useState<readonly string[]>(['partial']);
  return (
    <ChoiceTiles
      aria-label={grnModeLabel}
      multiple
      value={value}
      onChange={setValue}
      items={grnModeItems}
    />
  );
}

export const Disposition: Story = { render: () => <DispositionStory /> };

export const LargeTapTarget: Story = { render: () => <LargeTapTargetStory /> };

export const WithIcon: Story = { render: () => <WithIconStory /> };

export const Multiple: Story = { render: () => <MultipleStory /> };
