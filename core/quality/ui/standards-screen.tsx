import { useCallback, useRef, useState } from 'react';
import type { InspectionSetup, InspectionStandard } from '@loomtiq/contracts';
import {
  DisabledReason,
  EmptyState,
  ErrorState,
  FactList,
  LoadingState,
  MasterDetail,
  MasterDetailList,
  MasterDetailPanel,
  useLoaded,
  type MasterDetailHandle,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { QualityInspectionApi } from './quality-inspection-api';
import type { SamplingNumbersApi } from './sampling-numbers-api';
import { StandardLimitsCard } from './standard-limits-card';
import type { StandardLimitsReads } from './standard-limits-reads';
import { methodText, testTexts } from './standard-words';
import { StandardSamplingCard } from './standards-sampling';
import { StandardsTable } from './standards-table';

export interface StandardsScreenProps {
  api: Pick<QualityInspectionApi, 'setup'>;
  /** Left out when the person may not see the limits. */
  limitsReads?: StandardLimitsReads;
  /** Opens the page that changes the limits. Left out when the person may not change them. */
  onChangeLimits?: () => void;
  /** Left out when the person may not see the numbers of the sampling plans. */
  samplingNumbers?: SamplingNumbersApi;
  /** The person may change those numbers for the whole company. */
  canEditSamplingNumbers?: boolean;
}

const crumbs: Crumb[] = [{ labelKey: 'nav.quality' }, { labelKey: 'quality.standards.title' }];
const PANEL_HEADING_ID = 'quality-standard-heading';

interface StandardDetailProps extends Omit<StandardsScreenProps, 'api'> {
  standard: InspectionStandard;
  severityClasses: InspectionSetup['severityClasses'];
}

/** The chosen standard: its tests, its scoring method, the limits in force and how it samples. */
function StandardDetail({
  standard,
  severityClasses,
  limitsReads,
  onChangeLimits,
  samplingNumbers,
  canEditSamplingNumbers = false,
}: StandardDetailProps) {
  const t = useMessages();
  return (
    <>
      <h2 id={PANEL_HEADING_ID}>{standard.label}</h2>
      <FactList
        entries={[
          {
            key: 'version',
            label: t('quality.standards.column.version'),
            value: t('quality.standards.version', { version: standard.version }),
          },
          {
            key: 'tests',
            label: t('quality.standards.tests'),
            value: testTexts(standard).join(', '),
            wide: true,
          },
          {
            key: 'method',
            label: t('quality.standards.method'),
            value: methodText(standard, t),
            wide: true,
          },
        ]}
      />
      {limitsReads === undefined ? null : (
        <StandardLimitsCard
          limitsReads={limitsReads}
          standard={standard}
          onChangeLimits={onChangeLimits}
        />
      )}
      {samplingNumbers === undefined ? null : (
        <StandardSamplingCard
          samplingNumbers={samplingNumbers}
          canEditNumbers={canEditSamplingNumbers}
          standard={standard}
          severityClasses={severityClasses}
        />
      )}
      <DisabledReason reason={t('quality.standards.saveDraft.reason')}>
        {t('quality.standards.saveDraft')}
      </DisabledReason>
      <DisabledReason reason={t('quality.standards.publish.reason')}>
        {t('quality.standards.publish')}
      </DisabledReason>
    </>
  );
}

/** The table of standards with the chosen one beside it. The first is open at load. */
function StandardsMasterDetail({
  standards,
  firstStandard,
  ...detail
}: Omit<StandardDetailProps, 'standard'> & {
  standards: readonly InspectionStandard[];
  firstStandard: InspectionStandard;
}) {
  const [selected, setSelected] = useState(firstStandard);
  const panel = useRef<MasterDetailHandle>(null);
  const openedFrom = useRef<HTMLButtonElement>(null);
  return (
    <MasterDetail ref={panel}>
      <MasterDetailList>
        <StandardsTable
          standards={standards}
          selectedCode={selected.code}
          onSelect={(standard, event) => {
            openedFrom.current = event.currentTarget;
            setSelected(standard);
            panel.current?.focusPanelHeading();
          }}
        />
      </MasterDetailList>
      <MasterDetailPanel headingId={PANEL_HEADING_ID} onClose={() => openedFrom.current?.focus()}>
        <StandardDetail standard={selected} {...detail} />
      </MasterDetailPanel>
    </MasterDetail>
  );
}

function StandardsBody({
  api,
  onRetry,
  ...detail
}: StandardsScreenProps & { onRetry: () => void }) {
  const state = useLoaded(useCallback(() => api.setup(), [api]));
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="quality.standards.error" onRetry={onRetry} />;
  }
  const { standards, severityClasses } = state.value;
  const [firstStandard] = standards;
  return firstStandard === undefined ? (
    <EmptyState kind="nothing-yet" titleKey="quality.standards.empty" />
  ) : (
    <StandardsMasterDetail
      standards={standards}
      firstStandard={firstStandard}
      severityClasses={severityClasses}
      {...detail}
    />
  );
}

/** Every standard of the pack, with its tests, the limits in force and how it samples a lot. */
export function StandardsScreen(props: StandardsScreenProps) {
  const t = useMessages();
  const [attempt, setAttempt] = useState(0);
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="quality.standards.title"
      subtitle={t('quality.standards.subtitle')}
      actions={
        <DisabledReason reason={t('quality.standards.new.reason')}>
          {t('quality.standards.new')}
        </DisabledReason>
      }
    >
      <StandardsBody key={attempt} onRetry={() => setAttempt((count) => count + 1)} {...props} />
    </PageFrame>
  );
}
