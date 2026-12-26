import { permissionKey } from '@loomtiq/auth';
import {
  gateStopResultSchema,
  turnVehicleAwaySchema,
  type GateStopResult,
  type TurnVehicleAwayInput,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { gateStopEdit } from '../domain/permissions';
import type { GateCommandOptions } from './gate-in';
import { recordStop } from './record-stop';

/** Turns a vehicle away the moment it arrives: a stop that is already decided. */
export function turnVehicleAwayCommand(
  options: GateCommandOptions,
): CommandDefinition<TurnVehicleAwayInput, GateStopResult> {
  return {
    module: 'gate',
    name: 'turn_vehicle_away',
    permission: { kind: 'catalogue', key: permissionKey(gateStopEdit) },
    schema: turnVehicleAwaySchema,
    commandId: (input) => input.commandId,
    resultSchema: gateStopResultSchema,
    handle: (session) => recordStop(session, { ...options, status: 'turned_away' }),
  };
}
