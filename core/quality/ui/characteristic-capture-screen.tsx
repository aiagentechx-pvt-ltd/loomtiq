import { useState } from 'react';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { CharacteristicUnitWork, type CaptureWorkProps } from './characteristic-unit-work';
import type { QualityInspectionApi } from './quality-inspection-api';
import { useCharacteristicRun } from './use-characteristic-run';

export interface CharacteristicCaptureScreenProps {
  api: QualityInspectionApi;
  requestId: string;
  /** The user may record readings and finish units. */
  canCapture: boolean;
  /** Called once the server has finished the lot. */
  onFinished: () => void;
}

const captureCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
];

function CaptureWork(work: CaptureWorkProps) {
  const { units } = work.run;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const unit = units.find((candidate) => candidate.inspectionUnitId === selectedId) ?? units[0];
  if (unit === undefined) {
    return <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />;
  }
  return <CharacteristicUnitWork {...work} unit={unit} onSelect={setSelectedId} />;
}

/** Capture screen for a standard that judges each characteristic: pick a unit, record or void its readings, and finish it. */
export function CharacteristicCaptureScreen({
  api,
  requestId,
  canCapture,
  onFinished,
}: CharacteristicCaptureScreenProps) {
  const t = useMessages();
  const { state, refresh, retry } = useCharacteristicRun(api, requestId);
  if (state.kind !== 'ready') {
    return (
      <PageFrame crumbs={captureCrumbs} titleKey="nav.quality.capture">
        {state.kind === 'loading' ? <LoadingState /> : null}
        {state.kind === 'failed' ? (
          <ErrorState titleKey="inspection.capture.error.load" onRetry={retry} />
        ) : null}
        {state.kind === 'none' ? (
          <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />
        ) : null}
        {state.kind === 'unknownStandard' ? (
          <InlineAlert
            tone="error"
            title={t('inspection.characteristics.unknownStandard', { standard: state.label })}
          />
        ) : null}
      </PageFrame>
    );
  }
  const { run, standard, isStale } = state;
  return (
    <PageFrame
      crumbs={[...captureCrumbs, { label: run.standard.label }]}
      titleKey="inspection.capture.heading"
      titleVars={{ standard: run.standard.label }}
    >
      {isStale ? (
        <InlineAlert
          tone="warning"
          title={t('inspection.characteristics.stale')}
          action={{ label: t('list.error.retry'), onClick: () => void refresh() }}
        />
      ) : null}
      <CaptureWork
        api={api}
        run={run}
        standard={standard}
        canCapture={canCapture}
        refresh={refresh}
        onFinished={onFinished}
      />
    </PageFrame>
  );
}
