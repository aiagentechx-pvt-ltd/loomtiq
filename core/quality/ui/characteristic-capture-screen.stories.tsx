import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { newCommandId } from '@loomtiq/ui/form';
import { CharacteristicCaptureScreen } from './characteristic-capture-screen';
import {
  characteristicLimitsSample,
  samplingSample,
  type InspectionSample,
} from './inspection-sample';
import { MemoryInspectionApi } from './memory-inspection-api';

const requestId = '0199b2a0-7c31-7abc-8def-010000000001';
const businessDate = '2026-12-01';

interface StartedInspection {
  length?: string;
  mass?: string;
  sample?: InspectionSample;
}

/** A started inspection whose first unit has the readings given, in the standard's units. */
async function startedApi({
  length,
  mass,
  sample = characteristicLimitsSample,
}: StartedInspection): Promise<MemoryInspectionApi> {
  const api = new MemoryInspectionApi(sample);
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

async function takeSecondOut(api: MemoryInspectionApi): Promise<void> {
  const run = await api.run(requestId);
  await api.removeSampleUnit({
    commandId: newCommandId(),
    inspectionUnitId: run?.units[1]?.inspectionUnitId ?? '',
    reasonCode: 'not_found',
  });
}

interface FreshCaptureScreenProps extends StartedInspection {
  canCapture: boolean;
  /** One unit of the sample was taken out. */
  hasTakenOut?: boolean;
}

/** Each render gets its own store, so a reading made in one story never leaks into another. */
function FreshCaptureScreen({
  canCapture,
  length,
  mass,
  sample,
  hasTakenOut = false,
}: FreshCaptureScreenProps) {
  const [api, setApi] = useState<MemoryInspectionApi | null>(null);
  useEffect(() => {
    void startedApi({ length, mass, sample }).then(async (started) => {
      if (hasTakenOut) await takeSecondOut(started);
      setApi(started);
    });
  }, [length, mass, sample, hasTakenOut]);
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

/** With a sampling plan: the sample first, a unit taken out of it, and the other units behind a button. */
export const Sampled: Story = { args: { sample: samplingSample, hasTakenOut: true } };
