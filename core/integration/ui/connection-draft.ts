import {
  createConnectionSchema,
  editConnectionSchema,
  type Connection,
  type CreateConnectionInput,
  type EditConnectionInput,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { Adapter } from './integration-api';

/** What the person typed. It becomes a command only when it fits the contract. */
export interface ConnectionDraft {
  name: string;
  /** Null until an adapter is chosen. */
  adapterKey: string | null;
  sandbox: boolean;
  settings: Record<string, string>;
  /** Minutes, separated by commas: "5, 15, 60". */
  retryWaits: string;
  sendsInParallelMax: number | null;
}

export type SaveCommand =
  { kind: 'create'; input: CreateConnectionInput } | { kind: 'edit'; input: EditConnectionInput };

/** The text of each field that does not fit, by the field's path: `name`, `settings.folder`. */
export type DraftProblems = Record<string, MessageKey>;

/** The version the person's changes are based on. */
export interface EditedConnection {
  connection: Connection;
  editVersion: number;
}

export const newConnectionDraft: ConnectionDraft = {
  name: '',
  adapterKey: null,
  sandbox: false,
  settings: {},
  retryWaits: '5, 15, 60',
  sendsInParallelMax: 1,
};

const problemOfField: Record<string, MessageKey> = {
  name: 'integration.setup.problem.name',
  adapterKey: 'integration.setup.problem.adapter',
  settings: 'integration.setup.problem.setting',
  retryWaitsMinutes: 'integration.setup.problem.retryWaits',
  sendsInParallelMax: 'integration.setup.problem.sendsInParallel',
};

export function draftOf(connection: Connection): ConnectionDraft {
  return {
    name: connection.name,
    adapterKey: connection.adapterKey,
    sandbox: connection.sandbox,
    settings: { ...connection.settings },
    retryWaits: connection.retryWaitsMinutes.join(', '),
    sendsInParallelMax: connection.sendsInParallelMax,
  };
}

/** Whether the draft holds anything that is not saved. */
export function isDraftChanged(draft: ConnectionDraft, connection: Connection | null): boolean {
  const saved = connection === null ? newConnectionDraft : draftOf(connection);
  return JSON.stringify(draft) !== JSON.stringify(saved);
}

function missingSettings(settings: Record<string, string>, adapter: Adapter | undefined) {
  const missing = (adapter?.settingFields ?? []).filter(
    (field) => field.required && settings[field.key] === undefined,
  );
  return Object.fromEntries(
    missing.map((field) => [
      `settings.${field.key}`,
      'integration.setup.problem.settingMissing' as const,
    ]),
  );
}

function draftProblems(issues: readonly { path: PropertyKey[] }[]): DraftProblems {
  const problems: DraftProblems = {};
  for (const { path } of issues) {
    const [field, settingKey] = path.map(String);
    const problem = problemOfField[field ?? ''];
    if (field !== undefined && problem !== undefined) {
      problems[settingKey !== undefined && field === 'settings' ? path.join('.') : field] = problem;
    }
  }
  return problems;
}

/** The command that saves the draft, or what does not fit. `edited` is null for a new connection. */
export function saveCommandOf(
  draft: ConnectionDraft,
  edited: EditedConnection | null,
  adapter: Adapter | undefined,
): { command: SaveCommand } | { problems: DraftProblems } {
  const filled = Object.entries(draft.settings)
    .map(([key, value]) => [key, value.trim()] as const)
    .filter(([, value]) => value !== '');
  const settings = Object.fromEntries(filled);
  const setup = {
    commandId: newCommandId(),
    name: draft.name,
    settings,
    sandbox: draft.sandbox,
    retryWaitsMinutes: draft.retryWaits.split(',').map(Number),
    sendsInParallelMax: draft.sendsInParallelMax,
  };
  const missing = missingSettings(settings, adapter);
  const hasEverySetting = Object.keys(missing).length === 0;
  if (edited === null) {
    const parsed = createConnectionSchema.safeParse({ ...setup, adapterKey: draft.adapterKey });
    return parsed.success && hasEverySetting
      ? { command: { kind: 'create', input: parsed.data } }
      : { problems: { ...draftProblems(parsed.error?.issues ?? []), ...missing } };
  }
  const parsed = editConnectionSchema.safeParse({
    ...setup,
    connectionId: edited.connection.connectionId,
    version: edited.editVersion,
    // The screen has no field for it, so the stored limit goes back as it is.
    adapterTimeoutSeconds: edited.connection.adapterTimeoutSeconds,
  });
  return parsed.success && hasEverySetting
    ? { command: { kind: 'edit', input: parsed.data } }
    : { problems: { ...draftProblems(parsed.error?.issues ?? []), ...missing } };
}
