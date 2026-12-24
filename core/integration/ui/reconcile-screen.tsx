import {
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  Select,
  Stack,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { CheckProblem } from './check-problem';
import { connectionOptions } from './connection-options';
import type { IntegrationApi } from './integration-api';
import { StockCheckResult } from './stock-check-result';
import { StockFileDialog } from './stock-file-dialog';
import { useReconcileScreen, type ReconcilePage } from './use-reconcile-screen';

const reconcileCrumbs: Crumb[] = [
  { labelKey: 'integration.crumb' },
  { labelKey: 'integration.reconcile.crumb' },
];

export interface ReconcileScreenProps {
  api: IntegrationApi;
  /** The connection to start with. Without it: the first one. */
  connectionId?: string;
  /** Without it a user sees the last check, and can neither upload a file nor run a check. */
  canAct: boolean;
}

function PageActions({
  page: { choice, commands, chooseConnection, openUpload, runCheck },
  connectionId,
  canAct,
}: {
  page: ReconcilePage;
  connectionId: string;
  canAct: boolean;
}) {
  const t = useMessages();
  return (
    <div className="lq-actions">
      <Select
        aria-label={t('integration.flows.filter')}
        width="compact"
        value={connectionId}
        disabled={commands.isLocked}
        options={connectionOptions(choice.connections, connectionId, t)}
        onChange={chooseConnection}
      />
      {canAct ? (
        <>
          <Button disabled={commands.isLocked} onClick={openUpload}>
            {t('integration.stockFile.open')}
          </Button>
          <Button primary disabled={commands.isLocked} onClick={() => runCheck(connectionId)}>
            {t('integration.reconcile.run')}
          </Button>
        </>
      ) : null}
    </div>
  );
}

/** The page before there is a connection to show a check of. */
function NoConnection({ choice: { loadKind, reload } }: Pick<ReconcilePage, 'choice'>) {
  if (loadKind === 'loading') {
    return <LoadingState />;
  }
  return loadKind === 'failed' ? (
    <ErrorState titleKey="integration.hub.loadFailed" onRetry={reload} />
  ) : (
    <EmptyState kind="first-time" titleKey="integration.hub.empty" />
  );
}

function LatestCheck({ page: { latestCheck, reloadCheck } }: { page: ReconcilePage }) {
  if (latestCheck.kind === 'loading') {
    return <LoadingState />;
  }
  if (latestCheck.kind === 'failed') {
    return <ErrorState titleKey="integration.reconcile.loadFailed" onRetry={reloadCheck} />;
  }
  const [check] = latestCheck.rows;
  return check === undefined ? (
    <EmptyState kind="nothing-yet" titleKey="integration.reconcile.noCheck" />
  ) : (
    <StockCheckResult check={check} />
  );
}

/** What stands above the check: why a command did not go through, and what is old or missing. */
function PageNotices({ page }: { page: ReconcilePage }) {
  const t = useMessages();
  const { choice, latestCheck, commands, hasNewFile, isUploadOpen, openUpload } = page;
  const hasCheck = latestCheck.kind === 'ready' && latestCheck.rows.length > 0;
  return (
    <>
      {isUploadOpen ? null : <CheckProblem commands={commands} onUpload={openUpload} />}
      {hasNewFile ? (
        <InlineAlert
          tone="info"
          title={t(
            hasCheck
              ? 'integration.reconcile.importedAfterCheck'
              : 'integration.reconcile.imported',
          )}
        />
      ) : null}
      {choice.loadKind === 'failed' ? (
        <InlineAlert
          tone="warning"
          title={t('integration.hub.loadFailed')}
          action={{ label: t('list.error.retry'), onClick: choice.reload, button: true }}
        />
      ) : null}
    </>
  );
}

/** The stock here against the external system's stock file, one connection at a time. */
export function ReconcileScreen({
  api,
  connectionId: startConnectionId,
  canAct,
}: ReconcileScreenProps) {
  const t = useMessages();
  const page = useReconcileScreen(api, startConnectionId);
  const { connectionId } = page.choice;
  return (
    <PageFrame
      crumbs={reconcileCrumbs}
      titleKey="integration.reconcile.title"
      subtitle={t('integration.reconcile.subtitle')}
      actions={
        connectionId === undefined ? undefined : (
          <PageActions page={page} connectionId={connectionId} canAct={canAct} />
        )
      }
    >
      {connectionId === undefined ? (
        <NoConnection choice={page.choice} />
      ) : (
        <Stack>
          <PageNotices page={page} />
          <LatestCheck page={page} />
        </Stack>
      )}
      {page.isUploadOpen && connectionId !== undefined ? (
        <StockFileDialog
          api={api}
          connectionId={connectionId}
          commands={page.commands}
          onCancel={page.closeUpload}
        />
      ) : null}
    </PageFrame>
  );
}
