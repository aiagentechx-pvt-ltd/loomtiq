import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { newCommandId } from '@loomtiq/ui/form';
import { CharacteristicCaptureScreen } from './characteristic-capture-screen';
import { characteristicLimitsSample } from './inspection-sample';
import { MemoryInspectionApi } from './memory-inspection-api';

const requestId = '0199b2a0-7c31-7abc-8def-010000000001';
const businessDate = '2026-12-01';

/** A started inspection whose first unit has the readings given, in the standard's units. */
async function startedApi(length?: string, mass?: string): Promise<MemoryInspectionApi> {
  const api = new MemoryInspectionApi(characteristicLimitsSample);
  await api.startInspection({
    commandId: newCommandId(),
    businessDate,
    requestId,
    expectedRequestVersion: 1,
    standardCode: 'standard_a',
  });
  const run = await api.run(requestId);
  const readings = [
    { characteristicCode: 'length', value: length, unit: 'MTR' },
    { characteristicCode: 'mass', value: mass, unit: 'KGM' },
  ];
  for (const { characteristicCode, value, unit } of readings) {
    const inspectionUnitId = run?.units[0]?.inspectionUnitId;
    if (value === undefined || inspectionUnitId === undefined) continue;
    await api.recordResult({
      commandId: newCommandId(),
      businessDate,
      inspectionUnitId,
      characteristicCode,
      value: { value, unit },
    });
  }
  return api;
}

interface FreshCaptureScreenProps {
  canCapture: boolean;
  length?: string;
  mass?: string;
}

/** Each render gets its own store, so a reading made in one story never leaks into another. */
function FreshCaptureScreen({ canCapture, length, mass }: FreshCaptureScreenProps) {
  const [api, setApi] = useState<MemoryInspectionApi | null>(null);
  useEffect(() => {
    void startedApi(length, mass).then(setApi);
  }, [length, mass]);
  return api === null ? null : (
    <CharacteristicCaptureScreen
      api={api}
      requestId={requestId}
      canCapture={canCapture}
      onFinished={() => undefined}
    />
  );
}

const meta = {
  title: 'Quality/Characteristic capture screen',
  component: FreshCaptureScreen,
  args: { canCapture: true },
} satisfies Meta<typeof FreshCaptureScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing measured yet: one empty row for each characteristic. */
export const Started: Story = {};

/** One value recorded, which only reads and can be voided, and one still to type. */
export const PartlyRecorded: Story = { args: { length: '12.5' } };

/** Every value recorded, ready to finish; the length is above its limit. */
export const ReadyToFinish: Story = { args: { length: '21', mass: '4' } };

/** The user may look but not record. */
export const ReadOnly: Story = { args: { canCapture: false } };
