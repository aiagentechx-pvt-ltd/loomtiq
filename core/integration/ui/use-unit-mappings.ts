import { useCallback, useEffect, useState } from 'react';
import type { Connection, UnitMappings } from '@loomtiq/contracts';
import { mapWriteFailure } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { IntegrationApi } from './integration-api';
import { rowsOf, saveMappingsCommandOf, type CellProblems, type MappingRow } from './mapping-draft';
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

/** The unit mapping of one connection: its rows, and the one save at a time. */
export function useUnitMappings(api: IntegrationApi, connectionId: string) {
  const t = useMessages();
  const { state, read, reload, changeRows } = useOpenedMappings(api, connectionId);
  const [problems, setProblems] = useState<CellProblems>({});
  /** The server names a refused row by its place in what was sent; rows may move after that. */
  const [sentKeys, setSentKeys] = useState<readonly string[]>([]);
  const commands = useSetupCommands(api, read);

  function save({ rows, saved }: ReadyMappings) {
    const made = saveMappingsCommandOf(rows, saved);
    if ('problems' in made) {
      commands.clearProblem();
      setProblems(made.problems);
      return;
    }
    setProblems({});
    setSentKeys(rows.map((row) => row.key));
    void commands.run({ kind: 'unitMappings', input: made.command });
  }

  /** The text of each cell to correct, and what to say above the table. */
  function correctionsOf(): { errors: Record<string, string>; summary: string | null } {
    const general = t('integration.setup.problem.summary');
    if (commands.problem?.kind === 'refused') {
      const cellOfField = new Map(
        sentKeys.flatMap((key, index) =>
          ['unit', 'externalUnitCode', 'decimals'].map((column) => [
            `rows.${index}.${column}`,
            `${key}/${column}`,
          ]),
        ),
      );
      const { fieldErrors, summary } = mapWriteFailure(commands.problem.failure, [
        ...cellOfField.keys(),
      ]);
      return {
        errors: Object.fromEntries(
          fieldErrors.map(({ field, message }) => [cellOfField.get(field) ?? field, message]),
        ),
        summary: summary ?? general,
      };
    }
    const errors = Object.fromEntries(
      Object.entries(problems).map(([cell, textKey]) => [cell, t(textKey)]),
    );
    return { errors, summary: Object.keys(errors).length > 0 ? general : null };
  }

  return {
    state,
    commands,
    ...correctionsOf(),
    isLocked: commands.isBusy || commands.sendAgain !== null,
    changeRows,
    save,
    dropChanges: () => {
      setProblems({});
      commands.clearProblem();
      reload();
    },
  };
}
