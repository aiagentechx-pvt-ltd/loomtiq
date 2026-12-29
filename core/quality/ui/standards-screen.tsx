import { useCallback, useEffect, useState } from 'react';
import type { InspectionStandard, StandardLimits } from '@loomtiq/contracts';
import {
  Button,
  DisabledReason,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionCard,
  Stack,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb, type MessageKey } from '@loomtiq/ui/shell';
import type { QualityInspectionApi } from './quality-inspection-api';

export interface StandardsScreenProps {
  api: Pick<QualityInspectionApi, 'setup' | 'limits'>;
  /** Where the limits of a standard are changed. Left out, the screen shows the limits and no link. */
  limitsChangePath?: string;
}

const crumbs: Crumb[] = [{ labelKey: 'nav.quality' }, { labelKey: 'quality.standards.title' }];

const methodWords: Readonly<Record<string, MessageKey>> = {
  characteristic_limits: 'quality.standards.method.characteristic_limits',
  acceptance_count: 'quality.standards.method.acceptance_count',
  count: 'quality.standards.method.count',
};

const limitsMethods = new Set(['characteristic_limits']);

type SetupState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; standards: readonly InspectionStandard[] };

/** The standards of the pack, read once. */
function useStandards(api: StandardsScreenProps['api']) {
  const [state, setState] = useState<SetupState>({ kind: 'loading' });
  const [loadCount, setLoadCount] = useState(0);
  const reload = useCallback(() => {
    setState({ kind: 'loading' });
    setLoadCount((count) => count + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.setup().then(
      (setup) => {
        if (!cancelled) {
          setState({ kind: 'ready', standards: setup.standards });
        }
      },
      () => {
        if (!cancelled) {
          setState({ kind: 'failed' });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, loadCount]);

  return { state, reload };
}

/** The scoring method in the catalogue's words, or the key when the catalogue has none. */
function methodText(key: string, t: ReturnType<typeof useMessages>): string {
  const words = methodWords[key];
  return words === undefined ? key : t(words);
}

/** The limits in force: the tenant's, and the pack's for any limit the tenant left out. */
function limitsInForce(limits: StandardLimits): Readonly<Record<string, string>> {
  if (limits.current === null) {
    return limits.packLimits;
  }
  return { ...limits.packLimits, ...limits.current.limits };
}

function characteristicLabel(standard: InspectionStandard, code: string): string {
  return standard.characteristics.find((item) => item.code === code)?.label ?? code;
}

interface StandardDetailProps {
  api: StandardsScreenProps['api'];
  standard: InspectionStandard;
  limitsChangePath: string | undefined;
  selected: boolean;
  onSelect: () => void;
}

/** The limits in force for the selected standard, when its method has a limits page. */
function StandardLimitsPanel({ api, standard, limitsChangePath }: StandardDetailProps) {
  const [limits, setLimits] = useState<StandardLimits | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!limitsMethods.has(standard.scoringMethodKey) || api.limits === undefined) {
      setLimits(null);
      return;
    }
    let cancelled = false;
    setLimits(undefined);
    setFailed(false);
    api.limits(standard.code).then(
      (found) => {
        if (!cancelled) {
          setLimits(found);
        }
      },
      () => {
        if (!cancelled) {
          setFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, standard.code, standard.scoringMethodKey]);

  if (!limitsMethods.has(standard.scoringMethodKey)) {
    return null;
  }
  if (failed) {
    return <ErrorState titleKey="quality.standards.limits.error" />;
  }
  if (limits === undefined) {
    return <LoadingState />;
  }
  if (limits === null) {
    return null;
  }
  return <LimitsInForce standard={standard} limits={limits} limitsChangePath={limitsChangePath} />;
}

/** The limits in force, each with the pack value when the tenant has set none. */
function LimitsInForce({
  standard,
  limits,
  limitsChangePath,
}: {
  standard: InspectionStandard;
  limits: StandardLimits;
  limitsChangePath: string | undefined;
}) {
  const t = useMessages();
  const inForce = limitsInForce(limits);
  return (
    <SectionCard title={t('quality.standards.limits')} variant="inset">
      <ul>
        {Object.entries(inForce).map(([code, limitValue]) => (
          <li key={code}>
            {characteristicLabel(standard, code)}:{' '}
            {t('quality.standards.limits.own', { value: limitValue })}
            {limits.current === null
              ? ` (${t('quality.standards.limits.pack', { value: limits.packLimits[code] ?? limitValue })})`
              : null}
          </li>
        ))}
      </ul>
      {limitsChangePath === undefined ? null : (
        <a className="lq-code-link" href={limitsChangePath}>
          {t('quality.standards.limits.change')}
        </a>
      )}
    </SectionCard>
  );
}

/** One standard: version, tests with units, scoring method, and limits when it is selected. */
function StandardDetail(props: StandardDetailProps) {
  const t = useMessages();
  const { standard, selected, onSelect } = props;
  return (
    <SectionCard
      title={standard.label}
      headerEnd={
        <Button
          size="small"
          primary={selected}
          aria-current={selected ? true : undefined}
          aria-label={t('quality.standards.selectNamed', { label: standard.label })}
          onClick={onSelect}
        >
          {t('quality.standards.select')}
        </Button>
      }
    >
      <p>{t('quality.standards.version', { version: standard.version })}</p>
      <p>{t('quality.standards.method')}</p>
      <p>{methodText(standard.scoringMethodKey, t)}</p>
      <p>{t('quality.standards.tests')}</p>
      <ul>
        {standard.characteristics.map((characteristic) => (
          <li key={characteristic.code}>
            {t('quality.standards.test', {
              label: characteristic.label,
              unit: characteristic.unit,
            })}
          </li>
        ))}
      </ul>
      {selected ? <StandardLimitsPanel {...props} /> : null}
      {selected ? (
        <Stack>
          <DisabledReason reason={t('quality.standards.saveDraft.reason')}>
            {t('quality.standards.saveDraft')}
          </DisabledReason>
          <DisabledReason reason={t('quality.standards.publish.reason')}>
            {t('quality.standards.publish')}
          </DisabledReason>
        </Stack>
      ) : null}
    </SectionCard>
  );
}

/** Every standard of the pack, with its tests and the limits in force. */
export function StandardsScreen({ api, limitsChangePath }: StandardsScreenProps) {
  const t = useMessages();
  const { state, reload } = useStandards(api);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const standards = state.kind === 'ready' ? state.standards : [];
  const selectedCodeInForce = selectedCode ?? standards[0]?.code ?? null;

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
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="quality.standards.error" onRetry={reload} />
      ) : null}
      {state.kind === 'ready' && standards.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="quality.standards.empty" />
      ) : null}
      {standards.length === 0 ? null : (
        <Stack>
          {standards.map((standard) => (
            <StandardDetail
              key={standard.code}
              api={api}
              standard={standard}
              limitsChangePath={limitsChangePath}
              selected={standard.code === selectedCodeInForce}
              onSelect={() => setSelectedCode(standard.code)}
            />
          ))}
        </Stack>
      )}
    </PageFrame>
  );
}
