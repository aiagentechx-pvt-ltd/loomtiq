import {
  integrationOperationErrors,
  type StockCheck,
  type StockSnapshotResult,
} from '@loomtiq/contracts';
import { refusalSentence } from '@loomtiq/write/envelope';
import type {
  ImportStockSnapshot,
  IntegrationApi,
  IntegrationWriteResult,
  StockCheckRequest,
} from './integration-api';
import { useOneCommand, type CommandProblem } from './use-one-command';

export type CheckCommand =
  { kind: 'import'; input: ImportStockSnapshot } | { kind: 'run'; input: StockCheckRequest };

export type CheckCommandsApi = Pick<IntegrationApi, 'importStockSnapshot' | 'runStockCheck'>;

/** Only another stock file helps after these. */
const newFileCodes: readonly string[] = [
  integrationOperationErrors.noSnapshot.code,
  integrationOperationErrors.snapshotRowRepeated.code,
];

function post(
  api: CheckCommandsApi,
  command: CheckCommand,
): Promise<IntegrationWriteResult<StockSnapshotResult | StockCheck>> {
  return command.kind === 'import'
    ? api.importStockSnapshot(command.input)
    : api.runStockCheck(command.input);
}

function textOf(problem: CommandProblem): string {
  return problem.kind === 'notJudged' ? problem.words : refusalSentence(problem.failure);
}

/** The import of a stock file and the check, one at a time. */
export function useCheckCommands(api: CheckCommandsApi, onDone: (command: CheckCommand) => void) {
  const { run, problem, clearProblem, isBusy, sendAgain } = useOneCommand(
    (command: CheckCommand) => post(api, command),
    { onDone },
  );
  return {
    run,
    problemText: problem === null ? null : textOf(problem),
    needsNewFile: problem?.kind === 'refused' && newFileCodes.includes(problem.failure.code),
    clearProblem,
    isBusy,
    isLocked: isBusy || sendAgain !== null,
    sendAgain,
  };
}

export type CheckCommands = ReturnType<typeof useCheckCommands>;
