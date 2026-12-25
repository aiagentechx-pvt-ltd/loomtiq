import { useCallback, useEffect, useState } from 'react';
import {
  ErrorState,
  LoadingState,
  StatusChip,
  formatPlainDate,
  type ChipTone,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { PlanApi, PlanUsage } from './plan-api';

export interface PlanUsageScreenProps {
  api: PlanApi;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; plan: PlanUsage };

export const STATE: Record<PlanUsage['state'], { key: MessageKey; tone: ChipTone }> = {
  active: { key: 'access.plan.state.active', tone: 'success' },
  suspended: { key: 'access.plan.state.suspended', tone: 'warning' },
  expired: { key: 'access.plan.state.expired', tone: 'error' },
};

export const FEATURE: Readonly<Record<string, MessageKey>> = {
  core: 'access.plan.feature.core',
  'food-ops': 'access.plan.feature.food-ops',
  production: 'access.plan.feature.production',
  portals: 'access.plan.feature.portals',
};

const RESOURCE: Readonly<Record<string, MessageKey>> = {
  'named-user': 'access.plan.resource.named-user',
  site: 'access.plan.resource.site',
};

/** How much of a limit is in use, as a bar. The number beside it is the text. */
function UsageBar({ inUse, limit }: { inUse: number; limit: number }) {
  const t = useMessages();
  const percent = Math.min(100, Math.round((inUse / limit) * 100));
  return (
    <span
      className="lq-meter"
      role="img"
      aria-label={t('access.plan.used', { percent })}
      data-full={inUse >= limit || undefined}
    >
      <span style={{ width: `${percent}%` }} />
    </span>
  );
}

/** Read-only: features, limits, units in use and validity dates (ADR-0019, decision 6). */
export function PlanUsageScreen({ api }: PlanUsageScreenProps) {
  const t = useMessages();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      const result = await api.readPlan();
      setLoad(
        result.ok
          ? { kind: 'ready', plan: result.data }
          : { kind: 'failed', code: result.failure.code },
      );
    } catch {
      setLoad({ kind: 'failed', code: null });
    }
  }, [api]);

  useEffect(() => {
    void read();
  }, [read]);

  if (load.kind === 'loading') {
    return <LoadingState />;
  }
  if (load.kind === 'failed') {
    return (
      <ErrorState
        titleKey={load.code ? 'access.plan.loadFailedCode' : 'access.plan.loadFailed'}
        titleVars={load.code ? { code: load.code } : undefined}
        onRetry={() => void read()}
      />
    );
  }

  const { plan } = load;
  const state = STATE[plan.state];
  return (
    <div className="lq-plan">
      {plan.state === 'active' ? null : (
        <p role="status" className="lq-warning-note">
          {t(
            plan.state === 'suspended'
              ? 'access.plan.notice.suspended'
              : 'access.plan.notice.expired',
          )}
        </p>
      )}
      {plan.isDefault ? <p className="lq-section-note">{t('access.plan.default')}</p> : null}
      <section aria-label={t('access.plan.heading')} className="lq-plan-card">
        <h2>{t('access.plan.heading')}</h2>
        <dl className="lq-fact-grid">
          <dt>{t('access.plan.field.plan')}</dt>
          <dd>{plan.planCode}</dd>
          <dt>{t('access.plan.field.state')}</dt>
          <dd>
            <StatusChip tone={state.tone}>{t(state.key)}</StatusChip>
          </dd>
          <dt>{t('access.plan.field.validFrom')}</dt>
          <dd>{plan.validFrom ? formatPlainDate(plan.validFrom) : t('access.plan.noStartDate')}</dd>
          <dt>{t('access.plan.field.validTo')}</dt>
          <dd>{plan.validTo ? formatPlainDate(plan.validTo) : t('access.plan.noEndDate')}</dd>
        </dl>
      </section>
      <section aria-label={t('access.plan.modules')} className="lq-plan-card">
        <h2>{t('access.plan.modules')}</h2>
        {plan.isDefault ? (
          <p className="lq-section-note">{t('access.plan.allModules')}</p>
        ) : plan.features.length === 0 ? (
          <p className="lq-section-note">{t('access.plan.noModules')}</p>
        ) : (
          <ul aria-label={t('access.plan.modules')} className="lq-module-list">
            {plan.features.map((feature, index) => (
              <li key={`${feature}-${index}`}>
                {t(FEATURE[feature] ?? 'access.plan.feature.other')}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label={t('access.plan.usage')} className="lq-plan-card">
        <h2>{t('access.plan.usage')}</h2>
        <table className="lq-plan-table">
          <thead>
            <tr>
              <th scope="col">{t('access.plan.column.resource')}</th>
              <th scope="col">{t('access.plan.column.limit')}</th>
              <th scope="col">{t('access.plan.column.inUse')}</th>
              <th scope="col">{t('access.plan.column.status')}</th>
            </tr>
          </thead>
          <tbody>
            {plan.resources.map((resource, index) => {
              const reached = resource.limit !== null && resource.inUse >= resource.limit;
              return (
                <tr key={`${resource.kind}-${index}`}>
                  <th scope="row">{t(RESOURCE[resource.kind] ?? 'access.plan.resource.other')}</th>
                  <td>
                    {resource.limit === null ? t('access.plan.noLimit') : String(resource.limit)}
                  </td>
                  <td>
                    <span className="lq-usage">
                      {String(resource.inUse)}
                      {resource.limit !== null && resource.limit > 0 ? (
                        <UsageBar inUse={resource.inUse} limit={resource.limit} />
                      ) : null}
                    </span>
                  </td>
                  <td>
                    {reached ? (
                      <StatusChip tone="warning">{t('access.plan.limitReached')}</StatusChip>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
