import {
  Button,
  ErrorState,
  InlineAlert,
  LoadingState,
  LockedFields,
  MainAside,
  SectionCard,
  type LookupOption,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { UnitMappings } from '@loomtiq/contracts';
import type { IntegrationApi } from './integration-api';
import { areRowsChanged } from './mapping-draft';
import { QuantityFitCheck } from './quantity-fit-check';
import { SetupProblem } from './setup-problem';
import { UnitMappingTable } from './unit-mapping-table';
import { useUnitMappings, type ReadyMappings } from './use-unit-mappings';

const mappingCrumbs: Crumb[] = [
  { labelKey: 'integration.crumb' },
  { labelKey: 'integration.mapping.crumb' },
];

export interface MappingScreenProps {
  api: IntegrationApi;
  connectionId: string;
  /** Loomtiq's units: the code, and the name to show. */
  units: readonly LookupOption[];
  /** Set when the units could not be read; the page says so and offers a retry. */
  unitsFailed?: { onRetry: () => void };
  /** Without it the page only shows the mapping. */
  canSave: boolean;
}

function useVersionText() {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return ({ version, savedBy, savedAt }: UnitMappings): string => {
    if (version === 0) {
      return t('integration.mapping.noneSaved');
    }
    return savedBy === null || savedAt === null
      ? t('integration.mapping.version', { version })
      : t('integration.mapping.savedBy', {
          version,
          person: savedBy.name,
          time: formatDateTime(savedAt),
        });
  };
}

function MappingForm({
  mappings,
  ready,
  units,
  unitsFailed,
  canSave,
}: Omit<MappingScreenProps, 'api' | 'connectionId'> & {
  mappings: ReturnType<typeof useUnitMappings>;
  ready: ReadyMappings;
}) {
  const t = useMessages();
  return (
    <>
      <SetupProblem
        problem={mappings.commands.problem}
        summary={mappings.summary}
        onSendAgain={mappings.commands.sendAgain}
        onReload={mappings.dropChanges}
      />
      {unitsFailed ? (
        <InlineAlert
          tone="error"
          title={t('integration.mapping.unitsFailed')}
          action={{ label: t('list.error.retry'), onClick: unitsFailed.onRetry, button: true }}
        />
      ) : null}
      <MainAside
        main={
          <SectionCard title={t('integration.mapping.units')}>
            <p className="lq-section-note">{t('integration.mapping.unitsNote')}</p>
            <LockedFields isLocked={!canSave || mappings.isLocked}>
              <UnitMappingTable
                rows={ready.rows}
                units={units}
                errors={mappings.errors}
                onChange={mappings.changeRows}
              />
            </LockedFields>
          </SectionCard>
        }
        aside={<QuantityFitCheck rows={ready.rows} units={units} />}
      />
    </>
  );
}

function MappingPage({ api, connectionId, ...form }: MappingScreenProps) {
  const t = useMessages();
  const versionText = useVersionText();
  const mappings = useUnitMappings(api, connectionId);
  const { state, isLocked } = mappings;
  const ready = state.kind === 'ready' ? state : null;
  // An empty first set would count as mapped, and every document would still stop.
  const isNothingToSave = ready?.saved.version === 0 && ready.rows.length === 0;
  return (
    <PageFrame
      crumbs={mappingCrumbs}
      titleKey={ready ? 'integration.mapping.title' : 'integration.mapping.crumb'}
      titleVars={ready ? { connection: ready.connection.name } : undefined}
      subtitle={ready ? versionText(ready.saved) : undefined}
      actions={
        ready && form.canSave ? (
          <div className="lq-page-actions">
            {areRowsChanged(ready.rows, ready.saved) ? (
              <Button disabled={isLocked} onClick={mappings.dropChanges}>
                {t('integration.setup.discard')}
              </Button>
            ) : null}
            <Button
              primary
              disabled={isLocked || isNothingToSave}
              onClick={() => mappings.save(ready)}
            >
              {t('integration.setup.save')}
            </Button>
          </div>
        ) : undefined
      }
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'notFound' ? <ErrorState titleKey="integration.setup.notFound" /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="integration.mapping.loadFailed" onRetry={mappings.dropChanges} />
      ) : null}
      {ready ? <MappingForm mappings={mappings} ready={ready} {...form} /> : null}
    </PageFrame>
  );
}

/** The units of one connection: their codes and decimals in the external system, saved as a set. */
export function MappingScreen(props: MappingScreenProps) {
  // Another connection starts afresh: no typed row or refusal of the last one stays.
  return <MappingPage key={props.connectionId} {...props} />;
}
