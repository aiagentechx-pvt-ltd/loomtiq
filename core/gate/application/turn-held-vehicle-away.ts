import { permissionKey } from '@loomtiq/auth';
import {
  gateStopResultSchema,
  turnHeldVehicleAwaySchema,
  type GateStopResult,
  type TurnHeldVehicleAwayInput,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { gateStopEdit } from '../domain/permissions';
import { decideStopOrRefuse } from './decide-stop';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';
import { assertKnownReason } from './stop-reasons';

/** Turns a held vehicle away. The stop keeps the reason it was held for. */
export function turnHeldVehicleAwayCommand(
  options: GateCommandOptions,
): CommandDefinition<TurnHeldVehicleAwayInput, GateStopResult> {
  return {
    module: 'gate',
    name: 'turn_held_vehicle_away',
    permission: { kind: 'catalogue', key: permissionKey(gateStopEdit) },
    schema: turnHeldVehicleAwaySchema,
    commandId: (input) => input.commandId,
    resultSchema: gateStopResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      assertKnownReason(options.ports, input);
      const { stoppedAt, decidedAt, auditRow } = await decideStopOrRefuse(tx, {
        gateStopId: input.gateStopId,
        branchId: options.branchId,
        status: 'turned_away',
        reasonCode: input.reasonCode,
        note: input.note ?? null,
        decidedBy: { id: actor.id, name: actor.label },
        stamp,
      });
      return {
        result: {
          commandId: input.commandId,
          gateStopId: input.gateStopId,
          status: 'turned_away',
          stoppedAt: stoppedAt.toISOString(),
          decidedAt: decidedAt.toISOString(),
        },
        auditedRows: [auditRow],
      };
    },
  };
}
