import type { ConnectionTest } from '@loomtiq/contracts';
import {
  Button,
  DisabledReason,
  InlineAlert,
  SectionCard,
  StatusChip,
  StatusRows,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { catalogueText } from './integration-words';
import type { TestOutcome } from './use-connection-test';

const resultLooks = {
  ok: { tone: 'success', wordKey: 'integration.setup.test.ok' },
  failed: { tone: 'error', wordKey: 'integration.setup.test.failed' },
} as const;

function TestSteps({ test }: { test: ConnectionTest }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <>
      <p className="lq-section-note">
        {t('integration.setup.test.testedAt', { time: formatDateTime(test.testedAt) })}
      </p>
      <StatusRows
        rows={test.steps.map((step) => {
          const look = resultLooks[step.result];
          return {
            key: step.key,
            label: catalogueText(`integration.test.step.${step.key}`, t, step.key),
            detail: step.message ?? undefined,
            chip: <StatusChip tone={look.tone}>{t(look.wordKey)}</StatusChip>,
          };
        })}
      />
    </>
  );
}

export interface ConnectionTestCardProps {
  outcome: TestOutcome;
  isRunning: boolean;
  /** A command or the test itself is running, or a command has no known result. */
  isLocked: boolean;
  /** Why the test cannot run now, or null when it can. */
  offReasonKey: MessageKey | null;
  onRun: () => void;
}

/** Tries the saved settings and lists what each step found. */
export function ConnectionTestCard({
  outcome,
  isRunning,
  isLocked,
  offReasonKey,
  onRun,
}: ConnectionTestCardProps) {
  const t = useMessages();
  return (
    <SectionCard title={t('integration.setup.test.title')}>
      {offReasonKey === null ? (
        <div>
          <Button primary busy={isRunning} disabled={isLocked && !isRunning} onClick={onRun}>
            {t('integration.setup.test.run')}
          </Button>
        </div>
      ) : (
        <DisabledReason primary reason={t(offReasonKey)}>
          {t('integration.setup.test.run')}
        </DisabledReason>
      )}
      {outcome?.kind === 'failed' ? <InlineAlert tone="error" title={outcome.words} /> : null}
      <div role="status">{outcome?.kind === 'done' ? <TestSteps test={outcome.test} /> : null}</div>
      <p className="lq-section-note">{t('integration.setup.test.note')}</p>
    </SectionCard>
  );
}
