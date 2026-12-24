import { integrationSetupErrors } from '@loomtiq/contracts';
import { InlineAlert, mapWriteFailure } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { CommandProblem } from './use-setup-commands';

/** The refusal's messages by field path. A setting may come as `settings.folder` or as `folder`. */
export function refusedFields(
  failure: WriteFailureBody,
  fieldPaths: readonly string[],
): { errors: Record<string, string>; summary: string | undefined } {
  const fields = failure.fields?.map(({ field, message }) => ({
    field: fieldPaths.includes(field) ? field : `settings.${field}`,
    message,
  }));
  const mapped = mapWriteFailure({ ...failure, fields }, fieldPaths);
  return {
    errors: Object.fromEntries(mapped.fieldErrors.map(({ field, message }) => [field, message])),
    summary: mapped.summary,
  };
}

export interface SetupProblemProps {
  problem: CommandProblem | null;
  /** Said when fields carry their own messages and the refusal has nothing more to say. */
  fieldSummary: string | null;
  /** Null when the last command was judged, so there is nothing to send again. */
  onSendAgain: (() => void) | null;
  onReload: () => void;
}

/** Why the last command did not go through, with the way on: send it again, or reload. */
export function SetupProblem({ problem, fieldSummary, onSendAgain, onReload }: SetupProblemProps) {
  const t = useMessages();
  if (problem?.kind === 'notJudged') {
    const action = onSendAgain
      ? { label: t('form.held.sendAgain'), onClick: onSendAgain, button: true }
      : undefined;
    return <InlineAlert tone="error" title={problem.words} action={action} />;
  }
  if (problem?.failure.code === integrationSetupErrors.connectionChanged.code) {
    return (
      <InlineAlert
        tone="error"
        title={problem.failure.message}
        description={t('integration.setup.changed')}
        action={{ label: t('integration.setup.reload'), onClick: onReload, button: true }}
      />
    );
  }
  return fieldSummary === null ? null : <InlineAlert tone="error" title={fieldSummary} />;
}
