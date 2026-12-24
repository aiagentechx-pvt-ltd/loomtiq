import { useState } from 'react';
import type { Connection, ConnectionTest } from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { IntegrationApi } from './integration-api';

export type TestOutcome =
  { kind: 'done'; test: ConnectionTest } | { kind: 'failed'; words: string } | null;

/** Whether the last test of this visit ran every step without a failure. */
export function hasPassed(outcome: TestOutcome): boolean {
  return outcome?.kind === 'done' && outcome.test.steps.every((step) => step.result === 'ok');
}

/** What a test tries. A result says nothing about other settings than these. */
function testedSettings({ settings, sandbox }: Connection): string {
  return JSON.stringify([settings, sandbox]);
}

/** Runs the test of the saved settings. It changes nothing, so a lost answer is just run again. */
export function useConnectionTest(
  api: Pick<IntegrationApi, 'testConnection'>,
  connection: Connection | null,
) {
  const t = useMessages();
  const [isRunning, setIsRunning] = useState(false);
  const [outcome, setOutcome] = useState<TestOutcome>(null);
  const [testedKey, setTestedKey] = useState<string | null>(null);
  const isOfThese = connection !== null && testedSettings(connection) === testedKey;

  async function run(tested: Connection) {
    setOutcome(null);
    setTestedKey(testedSettings(tested));
    setIsRunning(true);
    try {
      const answer = await api.testConnection(tested.connectionId);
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

  /** Null once the settings are no longer the ones tested, whoever changed them. */
  return { run, isRunning, outcome: isOfThese ? outcome : null };
}
