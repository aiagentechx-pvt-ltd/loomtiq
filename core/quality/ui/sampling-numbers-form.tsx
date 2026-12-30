import { useState } from 'react';
import type {
  SamplingPlan,
  StandardSamplingNumbers,
  TenantSamplingNumbers,
} from '@loomtiq/contracts';
import {
  ActionBar,
  Button,
  DisabledReason,
  formatPlainDate,
  InlineAlert,
  PlainDateField,
  SectionCard,
  Stack,
  SwitchField,
  TextField,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { SamplingNumbersApi } from './sampling-numbers-api';
import {
  draftOf,
  isTypedNumber,
  numbersToSend,
  problemsOf,
  type NumberProblems,
  type SamplingNumbersDraft,
} from './sampling-numbers-draft';
import { settableNumberKeys, type SamplingNumberKey } from './sampling-preview';
import { numbersOfPlan, numbersText, samplingNumberText } from './sampling-words';
import { useSamplingNumbersChange } from './use-sampling-numbers-change';

type Change = ReturnType<typeof useSamplingNumbersChange>;

const PERCENTAGE_KEYS: ReadonlySet<SamplingNumberKey> = new Set(['percentage', 'raisedPercentage']);

interface NumberFieldsProps {
  plan: SamplingPlan;
  draft: SamplingNumbersDraft;
  problems: NumberProblems;
  change: Change;
  onChange: (draft: SamplingNumbersDraft) => void;
}

/** One field per number the plan has, with the pack's value as the hint, and the switch. */
function NumberFields({ plan, draft, problems, change, onChange }: NumberFieldsProps) {
  const t = useMessages();
  const { refusal, isLocked } = change;
  const packNumbers = numbersOfPlan(plan);
  const hintOf = (key: SamplingNumberKey) =>
    t('quality.standards.sampling.edit.packNumber', {
      number: samplingNumberText(packNumbers, key, t) ?? t('quality.standards.sampling.notSet'),
    });
  return (
    <>
      {settableNumberKeys(plan)
        .filter(isTypedNumber)
        .map((key) => (
          <TextField
            key={key}
            name={key}
            labelKey={`quality.standards.sampling.number.${key}`}
            inputMode={PERCENTAGE_KEYS.has(key) ? 'decimal' : 'numeric'}
            optional
            value={draft[key]}
            disabled={isLocked}
            error={problems[key] === undefined ? refusal?.fields[key] : t(problems[key])}
            hint={hintOf(key)}
            onChange={(typed) => onChange({ ...draft, [key]: typed })}
          />
        ))}
      <SwitchField
        labelKey="quality.standards.sampling.number.flaggedUnitsJoin"
        checked={draft.flaggedUnitsJoin}
        disabled={isLocked}
        error={refusal?.fields['flaggedUnitsJoin']}
        hint={hintOf('flaggedUnitsJoin')}
        onChange={(flaggedUnitsJoin) => onChange({ ...draft, flaggedUnitsJoin })}
      />
    </>
  );
}

interface NumbersFormProps {
  plan: SamplingPlan;
  numbers: StandardSamplingNumbers;
  change: Change;
}

/** The numbers and the day they start, saved together, and the way back to the pack's. */
function NumbersForm({ plan, numbers, change }: NumbersFormProps) {
  const t = useMessages();
  const { current, asOf } = numbers;
  const [draft, setDraft] = useState(() => draftOf(plan, current));
  const [validFrom, setValidFrom] = useState<string | null>(asOf);
  const [problems, setProblems] = useState<NumberProblems>({});
  const canSave =
    Object.keys(numbersToSend(draft, plan)).length > 0 ||
    Object.keys(problemsOf(draft, plan)).length > 0;

  function save() {
    change.dismissRefusal();
    const found = problemsOf(draft, plan);
    setProblems(found);
    if (Object.keys(found).length === 0 && validFrom !== null) {
      void change.save({ numbers: numbersToSend(draft, plan), validFrom });
    }
  }

  return (
    <Stack>
      <p className="lq-section-note">{t('quality.standards.sampling.edit.note')}</p>
      <NumberFields
        plan={plan}
        draft={draft}
        problems={problems}
        change={change}
        onChange={setDraft}
      />
      <PlainDateField
        name="validFrom"
        labelKey="quality.standards.sampling.edit.validFrom"
        required
        value={validFrom ?? undefined}
        disabled={change.isLocked}
        error={
          validFrom === null
            ? t('quality.standards.sampling.edit.error.date')
            : change.refusal?.fields['validFrom']
        }
        onChange={setValidFrom}
      />
      <ActionBar
        start={
          current === null ? null : (
            <Button disabled={change.isLocked} onClick={() => void change.clear(current)}>
              {t('quality.standards.sampling.edit.backToPack')}
            </Button>
          )
        }
      >
        <Button primary disabled={change.isLocked || !canSave} onClick={save}>
          {t('quality.standards.sampling.edit.save')}
        </Button>
      </ActionBar>
    </Stack>
  );
}

/** A change that starts later. No other can be made before it is cancelled. */
function PlannedChange({ planned, change }: { planned: TenantSamplingNumbers; change: Change }) {
  const t = useMessages();
  return (
    <InlineAlert
      tone="info"
      title={t('quality.standards.sampling.edit.planned', {
        date: formatPlainDate(planned.validFrom),
      })}
      description={`${numbersText(planned.numbers, t)} ${t('quality.standards.sampling.edit.planned.note')}`}
      action={
        change.isLocked
          ? undefined
          : {
              label: t('quality.standards.sampling.edit.cancelPlanned'),
              onClick: () => void change.cancelPlanned(planned),
              button: true,
            }
      }
    />
  );
}

export interface SamplingNumbersFormProps {
  api: SamplingNumbersApi;
  plan: SamplingPlan;
  numbers: StandardSamplingNumbers;
  onSaved: () => void;
  /** Runs when somebody else changed the numbers since they were read. */
  onStale: () => void;
}

/** Changes the tenant's numbers of a sampling plan, now or from a later day. */
export function SamplingNumbersForm(props: SamplingNumbersFormProps) {
  const t = useMessages();
  const change = useSamplingNumbersChange(props);
  const { plan, numbers } = props;
  const { refusal, sendAgain } = change;
  return (
    <SectionCard title={t('quality.standards.sampling.edit')} variant="inset">
      <Stack>
        {refusal?.words ? (
          <InlineAlert
            tone="error"
            title={refusal.words}
            action={
              sendAgain === null
                ? undefined
                : {
                    label: t('quality.standards.sampling.edit.sendAgain'),
                    onClick: sendAgain,
                    button: true,
                  }
            }
          />
        ) : null}
        {numbers.planned === null ? (
          <NumbersForm plan={plan} numbers={numbers} change={change} />
        ) : (
          <PlannedChange planned={numbers.planned} change={change} />
        )}
      </Stack>
    </SectionCard>
  );
}

/** In place of the form for a person who may only read the numbers. */
export function SamplingNumbersFormOff() {
  const t = useMessages();
  return (
    <DisabledReason reason={t('quality.standards.sampling.edit.noRight')}>
      {t('quality.standards.sampling.edit')}
    </DisabledReason>
  );
}
