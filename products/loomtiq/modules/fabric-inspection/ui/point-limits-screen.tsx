import { useCallback } from 'react';
import type { StandardLimits, StandardPackLimits } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  formatPlainDate,
  InlineAlert,
  LoadingState,
  SectionCard,
  Stack,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { LimitsForm } from './limits-form';
import { LimitsTable } from './limits-table';
import type { PointLimitsApi } from './point-limits-api';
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
}

/** The limits of one standard, and the form that changes them unless a change is already planned. */
function LimitsPanel({ api, canEdit, limits, reload }: LimitsPanelProps) {
  const t = useMessages();
  const change = useLimitsChange({ api, limits, onChanged: reload });
  const { planned } = limits;
  const { failure, sendAgain } = change;
  return (
    <>
      <SectionCard title={limits.label}>
        {failure?.words ? (
          <InlineAlert
            tone="error"
            title={failure.words}
            action={
              sendAgain === null
                ? { label: t('inspection.limits.reload'), onClick: reload, button: true }
                : {
                    label: t('inspection.limits.sendAgain'),
                    onClick: () => void sendAgain(),
                    button: true,
                  }
            }
          />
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
  const { api } = screen;
  const { standardCode, label } = standard;
  const { state, reload } = useRead(useCallback(() => api.read(standardCode), [api, standardCode]));
  if (state.kind === 'ready') {
    return <LimitsPanel limits={state.value} reload={reload} {...screen} />;
  }
  return (
    <SectionCard title={label}>
      {state.kind === 'loading' ? (
        <LoadingState />
      ) : (
        <ErrorState titleKey="inspection.limits.error.load" onRetry={reload} />
      )}
    </SectionCard>
  );
}

/** The point limits of the tenant: the defaults, what applies now, and a change from a chosen day. */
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
