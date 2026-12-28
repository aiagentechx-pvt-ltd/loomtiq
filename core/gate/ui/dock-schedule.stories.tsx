import type { Meta, StoryObj } from '@storybook/react-vite';
import { newCommandId } from '@loomtiq/ui/form';
import { DockSchedule } from './dock-schedule';
import { gateSampleIds, gateSampleScheduleDate, heldReceiptChoice } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

/** The sample schedule at 10:00, with one more booking on door 1. */
async function scheduleApi() {
  const api = new MemoryGateApi({
    withSampleSchedule: true,
    now: () => new Date(`${gateSampleScheduleDate}T10:00:00.000Z`),
  });
  await api.bookDockSlot({
    commandId: newCommandId(),
    businessDate: gateSampleScheduleDate,
    dockDoorId: gateSampleIds.dockDoor,
    slotDate: gateSampleScheduleDate,
    startTime: '11:00',
    endTime: '12:30',
    expectedReceiptIds: [heldReceiptChoice.expectedReceiptId],
  });
  return { api };
}

const meta = {
  title: 'Purchasing/Dock schedule',
  component: DockSchedule,
  parameters: { uiKit: { timeZone: 'UTC' } },
  loaders: [scheduleApi],
  render: (args, { loaded }) => <DockSchedule {...args} api={loaded.api} />,
  args: {
    api: new MemoryGateApi(),
    slotDate: gateSampleScheduleDate,
    canBook: true,
    onBook: () => undefined,
    onOpenSlot: () => undefined,
    unloadingReceiptIds: [gateSampleIds.expectedReceipt],
  },
} satisfies Meta<typeof DockSchedule>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A vehicle that unloads, two booked slots and a late one. */
export const Schedule: Story = {};

/** A person who may only look: no Book on a door. */
export const ReadOnly: Story = { args: { canBook: false } };

/** The page starts later, so a slot of the morning is listed after the grid. */
export const OutsideHours: Story = { args: { firstHour: 12 } };
