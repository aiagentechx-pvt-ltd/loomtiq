import { integrationSetupErrors } from '@loomtiq/contracts';
import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { CommandProblem } from './use-setup-commands';

/** Someone else saved first. Only a fresh read shows what they changed. */
const staleCodes: readonly string[] = [
  integrationSetupErrors.connectionChanged.code,
  integrationSetupErrors.unitMappingsChanged.code,
];

export interface SetupProblemProps {
  problem: CommandProblem | null;
  /** The refusal's own words, or a general line when only fields have messages. Null when all is well. */
  summary: string | null;
  /** Null when the last command was judged, so there is nothing to send again. */
  onSendAgain: (() => void) | null;
  onReload: () => void;
}

/** Why the last command did not go through, with the way on: send it again, or reload. */
export function SetupProblem({ problem, summary, onSendAgain, onReload }: SetupProblemProps) {
  const t = useMessages();
  if (problem?.kind === 'notJudged') {
    const action = onSendAgain
      ? { label: t('form.held.sendAgain'), onClick: onSendAgain, button: true }
      : undefined;
    return <InlineAlert tone="error" title={problem.words} action={action} />;
  }
  if (problem !== null && staleCodes.includes(problem.failure.code)) {
    return (
      <InlineAlert
        tone="error"
        title={problem.failure.message}
        description={t('integration.setup.changed')}
        action={{ label: t('integration.setup.reload'), onClick: onReload, button: true }}
      />
    );
  }
  return summary === null ? null : <InlineAlert tone="error" title={summary} />;
}
