import { useCallback, useEffect, useState } from 'react';
import { integrationLimits, type Connection, type UnitMappings } from '@loomtiq/contracts';
import { mapWriteFailure } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { IntegrationApi } from './integration-api';
import {
  cellsBySentField,
  rowsOf,
  saveMappingsCommandOf,
  type CellProblems,
  type MappingRow,
} from './mapping-draft';
import type { CommandProblem } from './use-one-command';
import { useSetupCommands } from './use-setup-commands';

export interface ReadyMappings {
  kind: 'ready';
  connection: Connection;
  saved: UnitMappings;
  rows: readonly MappingRow[];
}

type MappingsState =
  { kind: 'loading' } | { kind: 'notFound' } | { kind: 'failed' } | ReadyMappings;

/** The set in force with the rows as typed. */
function useOpenedMappings(api: IntegrationApi, connectionId: string) {
  const [state, setState] = useState<MappingsState>({ kind: 'loading' });

  const read = useCallback(async () => {
    try {
      const { rows } = await api.connections();
      const connection = rows.find((row) => row.connectionId === connectionId);
      if (connection === undefined) {
        setState({ kind: 'notFound' });
        return;
      }
      const saved = await api.unitMappings(connectionId);
      setState({ kind: 'ready', connection, saved, rows: rowsOf(saved) });
    } catch {
      // Every failed read looks the same to the person, and the page offers to read again.
      setState({ kind: 'failed' });
    }
  }, [api, connectionId]);

  useEffect(() => {
    void read();
  }, [read]);

  return {
    state,
    read,
    /** Drops what was typed. The table goes away until the read ends, so nothing is typed meanwhile. */
    reload: () => {
      setState({ kind: 'loading' });
      void read();
    },
    changeRows: (rows: readonly MappingRow[]) =>
      setState((now) => (now.kind === 'ready' ? { ...now, rows } : now)),
  };
}

/** The text of each cell to correct, and what to say above the table. */
function correctionsOf({
  problem,
  draftProblems,
  sentKeys,
  t,
}: {
  problem: CommandProblem | null;
  draftProblems: CellProblems | null;
  sentKeys: readonly string[];
  t: ReturnType<typeof useMessages>;
}): { errors: Record<string, string>; summary: string | null } {
  const general = t('integration.setup.problem.summary');
  if (problem?.kind === 'refused') {
    const cells = cellsBySentField(sentKeys);
    const { fieldErrors, summary } = mapWriteFailure(problem.failure, [...cells.keys()]);
    return {
      errors: Object.fromEntries(
        fieldErrors.map(({ field, message }) => [cells.get(field) ?? field, message]),
      ),
      summary: summary ?? general,
    };
  }
  if (draftProblems === null) {
    return { errors: {}, summary: null };
  }
  const errors = Object.fromEntries(
    Object.entries(draftProblems).map(([cell, textKey]) => [
      cell,
      t(textKey, { limit: integrationLimits.unitMappingsMax }),
    ]),
  );
  return { errors, summary: errors.rows ?? general };
}

/** The unit mapping of one connection: its rows, and the one save at a time. */
export function useUnitMappings(api: IntegrationApi, connectionId: string) {
  const t = useMessages();
  const { state, read, reload, changeRows } = useOpenedMappings(api, connectionId);
  /** Set when the rows were not sent, also when the problem is not in one cell. */
  const [draftProblems, setDraftProblems] = useState<CellProblems | null>(null);
  /** The server names a refused row by its place in what was sent; rows may move after that. */
  const [sentKeys, setSentKeys] = useState<readonly string[]>([]);
  const commands = useSetupCommands(api, read);

  function clearProblems() {
    setDraftProblems(null);
    commands.clearProblem();
  }

  function save({ rows, saved }: ReadyMappings) {
    const made = saveMappingsCommandOf(rows, saved);
    if ('problems' in made) {
      commands.clearProblem();
      setDraftProblems(made.problems);
      return;
    }
    setDraftProblems(null);
    setSentKeys(rows.map((row) => row.key));
    void commands.run({ kind: 'unitMappings', input: made.command });
  }

  const { errors, summary } = correctionsOf({
    problem: commands.problem,
    draftProblems,
    sentKeys,
    t,
  });

  return {
    state,
    commands,
    errors,
    summary,
    isLocked: commands.isBusy || commands.sendAgain !== null,
    changeRows: (rows: readonly MappingRow[]) => {
      if (rows.length === 0) {
        // No row is left to correct.
        clearProblems();
      }
      changeRows(rows);
    },
    save,
    dropChanges: () => {
      clearProblems();
      reload();
    },
  };
}
