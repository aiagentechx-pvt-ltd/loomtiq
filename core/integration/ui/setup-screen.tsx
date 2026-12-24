import type { Connection } from '@loomtiq/contracts';
import {
  Button,
  ErrorState,
  LoadingState,
  LockedFields,
  MainAside,
  mapWriteFailure,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb, type MessageKey } from '@loomtiq/ui/shell';
import { isDraftChanged } from './connection-draft';
import { ConnectionTestCard } from './connection-test-card';
import { FlowSwitches } from './flow-switches';
import type { IntegrationApi } from './integration-api';
import { AdapterCard, ConnectionSettingsCard, RetryCard } from './setup-cards';
import { SetupProblem } from './setup-problem';
import { SetupSteps } from './setup-steps';
import { hasPassed } from './use-connection-test';
import type { ReadySetup } from './use-opened-connection';
import { useSetup, type Setup } from './use-setup';

const setupCrumbs: Crumb[] = [
  { labelKey: 'integration.crumb' },
  { labelKey: 'integration.setup.crumb' },
];

export interface SetupScreenProps {
  api: IntegrationApi;
  /** Null sets up a new connection. */
  connectionId: string | null;
  /** Without it the page only shows the setup. */
  canSave: boolean;
  /** A new connection was saved. Without it the page goes on with that connection itself. */
  onCreated?: (connectionId: string) => void;
  /** Given only for a user who may open the unit mapping. */
  onOpenMapping?: (connectionId: string) => void;
}

function SetupActions({ setup, ready }: { setup: Setup; ready: ReadySetup }) {
  const t = useMessages();
  const { connection, draft } = ready.opened;
  return (
    <div className="lq-page-actions">
      {connection !== null && isDraftChanged(draft, connection) ? (
        <Button
          disabled={setup.isLocked}
          onClick={() => setup.dropChanges(connection.connectionId)}
        >
          {t('integration.setup.discard')}
        </Button>
      ) : null}
      {connection !== null ? (
        <Button disabled={setup.isLocked} onClick={() => setup.togglePause(connection)}>
          {t(
            connection.state === 'paused' ? 'integration.setup.resume' : 'integration.setup.pause',
          )}
        </Button>
      ) : null}
      <Button primary disabled={setup.isLocked} onClick={() => setup.save(ready)}>
        {t('integration.setup.save')}
      </Button>
    </div>
  );
}

/** The texts of the fields to correct: from the check before sending, or from the server's refusal. */
function useFieldErrors(setup: Setup, settingKeys: readonly string[]) {
  const t = useMessages();
  const { problem } = setup.commands;
  if (problem?.kind === 'refused') {
    const { fieldErrors, summary } = mapWriteFailure(problem.failure, [
      'name',
      'adapterKey',
      'retryWaitsMinutes',
      'sendsInParallelMax',
      ...settingKeys.map((key) => `settings.${key}`),
    ]);
    return {
      errors: Object.fromEntries(fieldErrors.map(({ field, message }) => [field, message])),
      summary: summary ?? t('integration.setup.problem.summary'),
    };
  }
  const errors = Object.fromEntries(
    Object.entries(setup.problems).map(([path, textKey]) => [path, t(textKey)]),
  );
  const hasErrors = Object.keys(errors).length > 0;
  return { errors, summary: hasErrors ? t('integration.setup.problem.summary') : null };
}

function testOffReason(connection: Connection | null, isChanged: boolean, canSave: boolean) {
  if (!canSave) {
    return 'integration.setup.test.viewOnly';
  }
  if (connection === null) {
    return 'integration.setup.test.saveFirst';
  }
  return isChanged ? 'integration.setup.test.saveChanges' : null;
}

function SetupForm({
  setup,
  ready,
  canSave,
  onOpenMapping,
}: Pick<SetupScreenProps, 'canSave' | 'onOpenMapping'> & { setup: Setup; ready: ReadySetup }) {
  const { commands, test } = setup;
  const { connection, draft } = ready.opened;
  const adapter = ready.adapters.find((installed) => installed.adapterKey === draft.adapterKey);
  const { errors, summary } = useFieldErrors(
    setup,
    (adapter?.settingFields ?? []).map((field) => field.key),
  );
  const form = { draft, errors, onChange: setup.changeDraft };
  const isLocked = !canSave || setup.isLocked;
  return (
    <>
      <SetupProblem
        problem={commands.problem}
        summary={summary}
        onSendAgain={commands.sendAgain}
        onReload={() => connection !== null && setup.dropChanges(connection.connectionId)}
      />
      <SetupSteps
        connection={connection}
        hasAdapter={adapter !== undefined}
        hasPassedTest={hasPassed(test.outcome)}
      />
      <LockedFields isLocked={isLocked}>
        <AdapterCard adapters={ready.adapters} isSaved={connection !== null} {...form} />
      </LockedFields>
      <MainAside
        main={
          <LockedFields isLocked={isLocked}>
            <ConnectionSettingsCard adapter={adapter} {...form} />
          </LockedFields>
        }
        aside={
          <ConnectionTestCard
            outcome={test.outcome}
            isRunning={test.isRunning}
            isLocked={setup.isLocked}
            offReasonKey={testOffReason(connection, isDraftChanged(draft, connection), canSave)}
            onRun={() => connection !== null && void test.run(connection)}
          />
        }
      />
      <FlowSwitches
        adapter={adapter}
        connection={connection}
        isLocked={isLocked}
        onSwitch={setup.switchFlow}
        onOpenMapping={onOpenMapping}
      />
      <LockedFields isLocked={isLocked}>
        <RetryCard {...form} />
      </LockedFields>
    </>
  );
}

function useSubtitle(connection: Connection | null): string | undefined {
  const t = useMessages();
  if (connection === null) {
    return undefined;
  }
  return t('integration.setup.subtitle', {
    branch: connection.branch.code,
    environment: t(
      connection.sandbox ? 'integration.setup.sandbox' : 'integration.setup.production',
    ),
    state: t(
      connection.state === 'paused' ? 'integration.health.paused' : 'integration.setup.active',
    ),
  });
}

/** While the connection is not on screen, the title does not say whether it is a new one. */
function titleKeyOf(state: Setup['state']): MessageKey {
  if (state.kind !== 'ready') {
    return 'integration.setup.crumb';
  }
  return state.opened.connection === null
    ? 'integration.setup.newTitle'
    : 'integration.setup.title';
}

/** One connection's setup: its adapter, settings, test, flows and retries, on one page. */
export function SetupScreen(props: SetupScreenProps) {
  // Another connection starts afresh: no draft, refusal or test of the last one stays.
  return <SetupPage key={props.connectionId} {...props} />;
}

function SetupPage({ api, connectionId, canSave, onCreated, onOpenMapping }: SetupScreenProps) {
  const setup = useSetup(api, connectionId, onCreated);
  const { state } = setup;
  const connection = state.kind === 'ready' ? state.opened.connection : null;
  const subtitle = useSubtitle(connection);
  return (
    <PageFrame
      crumbs={setupCrumbs}
      titleKey={titleKeyOf(state)}
      titleVars={connection === null ? undefined : { connection: connection.name }}
      subtitle={subtitle}
      actions={
        state.kind === 'ready' && canSave ? <SetupActions setup={setup} ready={state} /> : undefined
      }
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'notFound' ? <ErrorState titleKey="integration.setup.notFound" /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="integration.setup.loadFailed" onRetry={state.retry} />
      ) : null}
      {state.kind === 'ready' ? (
        <SetupForm setup={setup} ready={state} canSave={canSave} onOpenMapping={onOpenMapping} />
      ) : null}
    </PageFrame>
  );
}
