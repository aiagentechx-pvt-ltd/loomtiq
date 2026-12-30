import { z } from 'zod';
import { useKeptRead, usePlainRead, type ReadResult } from '../lookup/use-read';

const MENU_PATH = '/auth/menu';
const STOP_MENU = { module: 'gate', menu: 'stop' } as const;

const menuSchema = z.object({
  menus: z.array(z.object({ module: z.string(), menu: z.string(), actions: z.array(z.string()) })),
});

/** What the person may do with stops. The server checks each command again. */
export interface StopRights {
  canView: boolean;
  canHold: boolean;
  /** Turning a vehicle away, and letting a held one in. */
  canDecide: boolean;
}

/** The person's rights on vehicles stopped at the gate, from their menu. */
export function useStopRights(round: number): ReadResult<StopRights> {
  const menu = useKeptRead(usePlainRead(MENU_PATH, round, menuSchema));
  if (menu.kind !== 'ready') return menu;
  const actions = menu.value.menus
    .filter((entry) => entry.module === STOP_MENU.module && entry.menu === STOP_MENU.menu)
    .flatMap((entry) => entry.actions);
  return {
    kind: 'ready',
    value: {
      canView: actions.includes('view'),
      canHold: actions.includes('save'),
      canDecide: actions.includes('edit'),
    },
  };
}
