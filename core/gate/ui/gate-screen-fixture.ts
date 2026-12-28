import { createElement } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { CommandOwnerProvider, UiKitProvider } from '@loomtiq/ui/shell';
import { createGateSample, gateSampleStopReasons, heldReceiptChoice } from './gate-sample';
import { GateScreen, type GateScreenProps } from './gate-screen';

/** Eight in the morning at the gate: the sample vehicle has been held for 42 minutes. */
export const gateClock = () => new Date('2026-12-01T08:00:00.000Z');

/** jsdom has none, and the kit's selects ask for one. */
class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** Lets the kit's selects open in jsdom. */
export function stubResizeObserver() {
  vi.stubGlobal('ResizeObserver', NoResizeObserver);
}

/** The gate screen of a person who may hold, turn away and see the held vehicles. */
export function renderGateStops(
  props: Partial<GateScreenProps> & Pick<GateScreenProps, 'api'>,
  colorScheme: 'light' | 'dark' = 'light',
): HTMLElement {
  stubResizeObserver();
  const view = render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme,
      children: createElement(CommandOwnerProvider, {
        owner: { tenantId: 'tenant-1', personId: 'person-1', branchId: 'branch-1' },
        children: createElement(GateScreen, {
          expectedReceiptChoices: [createGateSample().choice, heldReceiptChoice],
          loadWaiting: async () => [],
          canRecordGateIn: false,
          canRecordGateOut: true,
          canViewStops: true,
          canHold: true,
          canTurnAway: true,
          stopReasons: gateSampleStopReasons,
          ...props,
        }),
      }),
    }),
  );
  return view.container;
}

export function typeInto(name: RegExp, value: string, container: HTMLElement = document.body) {
  fireEvent.change(within(container).getByRole('textbox', { name }), { target: { value } });
}

export async function chooseReason(label: string, container: HTMLElement = document.body) {
  fireEvent.mouseDown(within(container).getByRole('combobox', { name: 'Reason' }));
  fireEvent.click(await screen.findByTitle(label));
}

export async function findHeldRow(vehicleRef: string): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: 'Held at the gate' });
  const row = (await within(table).findByText(vehicleRef)).closest('tr');
  if (!row) throw new Error(`${vehicleRef} is not in a row of the held list`);
  return row;
}
