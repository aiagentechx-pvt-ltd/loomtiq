import { useCallback } from 'react';
import type { InspectionStandard, StandardLimits } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import {
  Button,
  ErrorState,
  FactList,
  LoadingState,
  SectionCard,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StandardLimitsReads } from './standard-limits-reads';
import { limitLabel } from './standard-words';

export interface StandardLimitsCardProps {
  limitsReads: StandardLimitsReads;
  standard: InspectionStandard;
  /** Opens the page that changes the limits. Left out when the person may not change them. */
  onChangeLimits?: () => void;
}

const limitText = (limit: string) => plainString(parseDecimal(limit));

/** Each limit that applies now: the tenant's own beside the pack's, or the pack's alone. */
function LimitFacts({
  standard,
  limits,
}: {
  standard: InspectionStandard;
  limits: StandardLimits;
}) {
  const t = useMessages();
  return (
    <FactList
      entries={Object.entries(limits.packLimits).map(([limitCode, packLimit]) => {
        const ownLimit = limits.current?.limits[limitCode];
        return {
          key: limitCode,
          label: limitLabel(standard, limitCode, t),
          value:
            ownLimit === undefined
              ? limitText(packLimit)
              : t('quality.standards.limits.own', {
                  limit: limitText(ownLimit),
                  packLimit: limitText(packLimit),
                }),
        };
      })}
    />
  );
}

function LimitsInForce({ limitsReads, standard, onChangeLimits }: StandardLimitsCardProps) {
  const t = useMessages();
  const { code } = standard;
  const state = useLoaded(useCallback(() => limitsReads.read(code), [limitsReads, code]));
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="quality.standards.limits.error" />;
  }
  return (
    <SectionCard
      title={t('quality.standards.limits')}
      variant="inset"
      headerEnd={
        onChangeLimits === undefined ? undefined : (
          <Button kind="text" onClick={onChangeLimits}>
            {t('quality.standards.limits.change')}
          </Button>
        )
      }
    >
      <LimitFacts standard={standard} limits={state.value} />
    </SectionCard>
  );
}

/** The limits in force of a standard the host lists as having some. Nothing for any other. */
export function StandardLimitsCard(props: StandardLimitsCardProps) {
  const { limitsReads, standard } = props;
  const listed = useLoaded(useCallback(() => limitsReads.standards(), [limitsReads]));
  if (listed.kind === 'loading') {
    return <LoadingState />;
  }
  if (listed.kind === 'failed') {
    return <ErrorState titleKey="quality.standards.limits.error" />;
  }
  return listed.value.some(({ standardCode }) => standardCode === standard.code) ? (
    <LimitsInForce {...props} />
  ) : null;
}
