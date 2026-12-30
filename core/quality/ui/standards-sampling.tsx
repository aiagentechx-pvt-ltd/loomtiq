import { useCallback, useState } from 'react';
import type {
  InspectionSetup,
  InspectionStandard,
  SamplingNumbers,
  SamplingPlan,
  SamplingTable,
} from '@loomtiq/contracts';
import {
  FactList,
  InlineAlert,
  LoadingState,
  SectionCard,
  Stack,
  StatusToast,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { SamplingNumbersApi } from './sampling-numbers-api';
import { SamplingNumbersForm, SamplingNumbersFormOff } from './sampling-numbers-form';
import { numbersFitPlan, planInForce, previewSample, settableNumberKeys } from './sampling-preview';
import {
  lotSizeText,
  numbersOfPlan,
  onUnitFailText,
  previewText,
  samplingNumberText,
  samplingRuleText,
  selectionText,
} from './sampling-words';

/** The lot the preview counts for. */
const PREVIEW_LOT_SIZE = 40;

type SeverityClasses = InspectionSetup['severityClasses'];

interface PlanProps {
  plan: SamplingPlan;
  /** The numbers the tenant set. A key left out keeps the plan's own. */
  own: SamplingNumbers;
}

/** The rule in words, with the numbers in force, and what it takes from a lot. */
function RuleFacts({ plan, own, standard }: PlanProps & { standard: InspectionStandard }) {
  const t = useMessages();
  const applied = planInForce(plan, own);
  const preview = previewSample(applied, standard, PREVIEW_LOT_SIZE);
  return (
    <FactList
      entries={[
        {
          key: 'rule',
          label: t(`quality.standards.sampling.rule.${plan.basis}`),
          value: samplingRuleText({ ...standard, sampling: applied }, t),
          wide: true,
        },
        {
          key: 'selection',
          label: t('quality.standards.sampling.selection'),
          value: selectionText(applied, t),
          wide: true,
        },
        {
          key: 'ifFails',
          label: t('quality.standards.sampling.ifFails'),
          value: onUnitFailText(applied, t),
          wide: true,
        },
        {
          key: 'preview',
          label: t(`quality.standards.sampling.preview.${plan.basis}`, {
            lotSize: PREVIEW_LOT_SIZE,
          }),
          value: previewText(preview, applied, t),
          wide: true,
        },
      ]}
    />
  );
}

/** Each number in force with its source: the tenant's beside the plan's own, or the plan's alone. */
function NumberFacts({ plan, own }: PlanProps) {
  const t = useMessages();
  const packNumbers = numbersOfPlan(plan);
  return (
    <FactList
      entries={settableNumberKeys(plan).map((key) => {
        const packNumber =
          samplingNumberText(packNumbers, key, t) ?? t('quality.standards.sampling.notSet');
        const number = samplingNumberText(own, key, t);
        return {
          key,
          label: t(`quality.standards.sampling.number.${key}`),
          value:
            number === null
              ? t('quality.standards.sampling.source.pack', { number: packNumber })
              : t('quality.standards.sampling.source.own', { number, packNumber }),
          wide: true,
        };
      })}
    />
  );
}

/** Every row of the standard's table, with the accept and reject number of each class. */
function BandsTable({ table, classes }: { table: SamplingTable; classes: SeverityClasses }) {
  const t = useMessages();
  const labelOf = (code: string) => classes.find((entry) => entry.code === code)?.label ?? code;
  return (
    <table className="lq-plan-table" aria-label={table.label}>
      <thead>
        <tr>
          <th scope="col">{t('quality.standards.sampling.band.lotSize')}</th>
          <th scope="col" className="lq-qty">
            {t('quality.standards.sampling.band.sampleSize')}
          </th>
          {table.classCodes.map((code) => (
            <th key={code} scope="col" className="lq-qty">
              {t('quality.standards.sampling.band.class', { class: labelOf(code) })}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.bands.map((band) => (
          <tr key={band.lotSizeFrom}>
            <td>{lotSizeText(band, t)}</td>
            <td className="lq-qty">{band.sampleSize}</td>
            {table.classCodes.map((code) => (
              <td key={code} className="lq-qty">
                {t('quality.standards.sampling.band.limits', {
                  accept: band.accept[code] ?? '',
                  reject: band.reject[code] ?? '',
                })}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface StandardSamplingCardProps {
  samplingNumbers: SamplingNumbersApi;
  canEditNumbers: boolean;
  standard: InspectionStandard;
  /** The classes of the setup: a table's bands name them by code. */
  severityClasses: SeverityClasses;
}

type PlanCardProps = StandardSamplingCardProps & { plan: SamplingPlan };

/** What happened to the last change of the numbers. */
type ChangeNotice = 'saved' | 'stale';

/** The plan as last read. It still shows when the tenant's numbers cannot be read. */
function PlanAsRead({
  plan,
  samplingNumbers,
  canEditNumbers,
  standard,
  severityClasses,
  onSettled,
}: PlanCardProps & { onSettled: (notice: ChangeNotice) => void }) {
  const t = useMessages();
  const { code, samplingTable } = standard;
  const state = useLoaded(useCallback(() => samplingNumbers.read(code), [samplingNumbers, code]));
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  const own = state.kind === 'ready' ? (state.value.current?.numbers ?? {}) : {};
  return (
    <>
      <SectionCard title={t('quality.standards.sampling')} variant="inset">
        <Stack>
          {state.kind === 'failed' ? (
            <InlineAlert tone="warning" title={t('quality.standards.sampling.numbers.error')} />
          ) : null}
          {numbersFitPlan(plan, own) ? (
            <RuleFacts plan={plan} own={own} standard={standard} />
          ) : (
            <InlineAlert tone="error" title={t('quality.standards.sampling.numbers.doNotFit')} />
          )}
          <NumberFacts plan={plan} own={own} />
          {samplingTable === null ? null : (
            <BandsTable table={samplingTable} classes={severityClasses} />
          )}
          {canEditNumbers ? null : <SamplingNumbersFormOff />}
        </Stack>
      </SectionCard>
      {canEditNumbers && state.kind === 'ready' ? (
        <SamplingNumbersForm
          api={samplingNumbers}
          plan={plan}
          numbers={state.value}
          onSaved={() => onSettled('saved')}
          onStale={() => onSettled('stale')}
        />
      ) : null}
    </>
  );
}

/** Reads the numbers again after each change, and after one that somebody else made first. */
function PlanCard(props: PlanCardProps) {
  const t = useMessages();
  const [{ settledCount, notice }, setRound] = useState<{
    settledCount: number;
    notice: ChangeNotice | null;
  }>({ settledCount: 0, notice: null });
  return (
    <>
      {notice === 'stale' ? (
        <InlineAlert tone="warning" title={t('quality.standards.sampling.edit.stale')} />
      ) : null}
      <PlanAsRead
        key={settledCount}
        onSettled={(settled) => setRound({ settledCount: settledCount + 1, notice: settled })}
        {...props}
      />
      <StatusToast
        key={`saved-${settledCount}`}
        open={notice === 'saved'}
        onClose={() => setRound({ settledCount, notice: null })}
      >
        {t('quality.standards.sampling.edit.saved')}
      </StatusToast>
    </>
  );
}

/** How the chosen standard samples a lot, the numbers in force and what a lot would give. */
export function StandardSamplingCard(props: StandardSamplingCardProps) {
  const t = useMessages();
  const { standard } = props;
  return standard.sampling === null ? (
    <SectionCard title={t('quality.standards.sampling')} variant="inset">
      {samplingRuleText(standard, t)}
    </SectionCard>
  ) : (
    <PlanCard key={standard.code} plan={standard.sampling} {...props} />
  );
}
