import { useState } from 'react';
import type { ConnectionTest } from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { IntegrationApi } from './integration-api';

export type TestOutcome =
  { kind: 'done'; test: ConnectionTest } | { kind: 'failed'; words: string } | null;

/** Whether the last test of this visit ran every step without a failure. */
export function hasPassed(outcome: TestOutcome): boolean {
  return outcome?.kind === 'done' && outcome.test.steps.every((step) => step.result === 'ok');
}

/** Runs the test of the saved settings. It changes nothing, so a lost answer is just run again. */
export function useConnectionTest(api: Pick<IntegrationApi, 'testConnection'>) {
  const t = useMessages();
  const [isRunning, setIsRunning] = useState(false);
  const [outcome, setOutcome] = useState<TestOutcome>(null);

  async function run(connectionId: string) {
    setOutcome(null);
    setIsRunning(true);
    try {
      const answer = await api.testConnection(connectionId);
      setOutcome(
        answer.ok
          ? { kind: 'done', test: answer.result }
          : { kind: 'failed', words: answer.failure.message },
      );
    } catch {
      setOutcome({ kind: 'failed', words: t('integration.setup.test.noResult') });
    } finally {
      setIsRunning(false);
    }
  }

  return { run, isRunning, outcome, clear: () => setOutcome(null) };
}
