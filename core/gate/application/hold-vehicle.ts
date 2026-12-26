import { permissionKey } from '@loomtiq/auth';
import {
  gateStopResultSchema,
  holdVehicleSchema,
  type GateStopResult,
  type HoldVehicleInput,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { gateStopSave } from '../domain/permissions';
import type { GateCommandOptions } from './gate-in';
import { recordStop } from './record-stop';

/** Stops a vehicle at the gate, to be let in or turned away later. It is not on site. */
export function holdVehicleCommand(
  options: GateCommandOptions,
): CommandDefinition<HoldVehicleInput, GateStopResult> {
  return {
    module: 'gate',
    name: 'hold_vehicle',
    permission: { kind: 'catalogue', key: permissionKey(gateStopSave) },
    schema: holdVehicleSchema,
    commandId: (input) => input.commandId,
    resultSchema: gateStopResultSchema,
    handle: (session) => recordStop(session, { ...options, status: 'held' }),
  };
}
