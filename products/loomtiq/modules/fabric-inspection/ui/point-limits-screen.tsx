import { useCallback, useState } from 'react';
import type { StandardLimits, StandardPackLimits } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  formatPlainDate,
  InlineAlert,
  LoadingState,
  SectionCard,
  Stack,
  StatusToast,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { LimitsForm } from './limits-form';
import { LimitsTable } from './limits-table';
import type { PointLimitsApi } from './http-point-limits-api';
import { useLimitsChange } from './use-limits-change';
import { useRead } from './use-read';

const crumbs: Crumb[] = [{ labelKey: 'nav.quality' }, { labelKey: 'nav.quality.pointLimits' }];

export interface PointLimitsScreenProps {
  api: PointLimitsApi;
  /** The person may change the limits; without it the screen only shows them. */
  canEdit: boolean;
}

interface LimitsPanelProps extends PointLimitsScreenProps {
  limits: StandardLimits;
  reload: () => void;
  /** Runs once a change is saved. */
  onChanged: () => void;
}

/** The limits of one standard, and the form that changes them unless a change is already planned. */
function LimitsPanel({ api, canEdit, limits, reload, onChanged }: LimitsPanelProps) {
  const t = useMessages();
  const change = useLimitsChange({ api, limits, onChanged });
  const { planned } = limits;
  const { failure, sendAgain } = change;
  const readAgain = failure?.isStale
    ? { label: t('inspection.limits.reload'), onClick: reload, button: true }
    : undefined;
  const failureAction =
    sendAgain === null
      ? readAgain
      : { label: t('inspection.limits.sendAgain'), onClick: () => void sendAgain(), button: true };
  return (
    <>
      <SectionCard title={limits.label}>
        {failure?.words ? (
          <InlineAlert tone="error" title={failure.words} action={failureAction} />
        ) : null}
        {planned === null ? null : (
          <InlineAlert
            tone="info"
            title={t('inspection.limits.planned', { date: formatPlainDate(planned.validFrom) })}
            description={canEdit ? t('inspection.limits.planned.note') : undefined}
            action={
              canEdit && !change.isLocked
                ? {
                    label: t('inspection.limits.cancelPlanned'),
                    onClick: () => void change.cancelPlanned(planned),
                    button: true,
                  }
                : undefined
            }
          />
        )}
        <LimitsTable limits={limits} />
      </SectionCard>
      {canEdit && planned === null ? <LimitsForm limits={limits} change={change} /> : null}
    </>
  );
}

/** One standard of the pack, read on its own. */
function StandardSection({
  standard,
  ...screen
}: PointLimitsScreenProps & { standard: StandardPackLimits }) {
  const t = useMessages();
  const { api } = screen;
  const { standardCode, label } = standard;
  const { state, reload } = useRead(useCallback(() => api.read(standardCode), [api, standardCode]));
  const [savedNotice, setSavedNotice] = useState(0);
  function showSaved() {
    setSavedNotice((count) => count + 1);
    reload();
  }
  return (
    <>
      {state.kind === 'ready' ? (
        <LimitsPanel limits={state.value} reload={reload} onChanged={showSaved} {...screen} />
      ) : (
        <SectionCard title={label}>
          {state.kind === 'loading' ? (
            <LoadingState />
          ) : (
            <ErrorState titleKey="inspection.limits.error.load" onRetry={reload} />
          )}
        </SectionCard>
      )}
      <StatusToast key={savedNotice} open={savedNotice > 0} onClose={() => setSavedNotice(0)}>
        {t('inspection.limits.saved')}
      </StatusToast>
    </>
  );
}

/** The point limits of the tenant: the pack's, what applies now, and a change from a chosen day. */
export function PointLimitsScreen({ api, canEdit }: PointLimitsScreenProps) {
  const t = useMessages();
  const { state, reload } = useRead(useCallback(() => api.standards(), [api]));
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.quality.pointLimits"
      subtitle={t('inspection.limits.subtitle')}
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="inspection.limits.error.load" onRetry={reload} />
      ) : null}
      {state.kind === 'ready' && state.value.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="inspection.limits.empty" />
      ) : null}
      {state.kind === 'ready' ? (
        <Stack>
          {state.value.map((standard) => (
            <StandardSection
              key={standard.standardCode}
              api={api}
              canEdit={canEdit}
              standard={standard}
            />
          ))}
        </Stack>
      ) : null}
    </PageFrame>
  );
}
