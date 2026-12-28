import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { newCommandId } from '@loomtiq/ui/form';
import { DockDoorScreen } from './dock-door-screen';
import { gateSampleIds } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

/** Three doors, with the sample vehicle on the second. */
function doorsWithVehicle(): MemoryGateApi {
  const api = new MemoryGateApi({ withSampleVisit: true, withSampleDoors: true });
  void api.assignDockDoor({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    gateVisitId: gateSampleIds.visit,
    dockDoorId: gateSampleIds.dockDoorOther,
  });
  return api;
}

const meta = {
  title: 'Purchasing/Dock doors',
  component: DockDoorScreen,
  args: { api: doorsWithVehicle(), canSave: true },
} satisfies Meta<typeof DockDoorScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Three doors, one of them with a vehicle. */
export const Doors: Story = {};

/** A person who may only look: no Add door and no Edit. */
export const ReadOnly: Story = { args: { canSave: false } };

/** The drawer of a door. */
export const EditDoor: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Edit DOCK-1 Dock 1' }),
    );
  },
};
