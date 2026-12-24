import type {
  SaveUnitMappingsInput,
  SetConnectionStateInput,
  SwitchFlowInput,
} from '@loomtiq/contracts';
import type { SaveCommand } from './connection-draft';
import type { ConnectionResult, IntegrationApi } from './integration-api';
import { useOneCommand } from './use-one-command';

export type SetupCommand =
  | SaveCommand
  | { kind: 'state'; input: SetConnectionStateInput }
  | { kind: 'flow'; input: SwitchFlowInput }
  | { kind: 'unitMappings'; input: SaveUnitMappingsInput };

function post(api: IntegrationApi, command: SetupCommand) {
  switch (command.kind) {
    case 'create':
      return api.createConnection(command.input);
    case 'edit':
      return api.editConnection(command.input);
    case 'state':
      return api.setConnectionState(command.input);
    case 'flow':
      return api.switchFlow(command.input);
    case 'unitMappings':
      return api.saveUnitMappings(command.input);
  }
}

/** The commands of a connection's setup, one at a time. */
export function useSetupCommands(
  api: IntegrationApi,
  onDone: (command: SetupCommand, result: ConnectionResult) => Promise<void>,
) {
  return useOneCommand((command: SetupCommand) => post(api, command), { onDone });
}
