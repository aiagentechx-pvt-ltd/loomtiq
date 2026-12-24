import { useState } from 'react';
import type { StandardLimits } from '@loomtiq/contracts';
import { ActionBar, Button, PlainDateField, SectionCard, Stack, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  draftOf,
  limitCodes,
  limitLabels,
  problemsOf,
  typedLimits,
  type LimitProblems,
  type LimitsDraft,
} from './limits-draft';
import { limitText } from './score-measures';
import type { useLimitsChange } from './use-limits-change';

interface LimitFieldsProps {
  limits: StandardLimits;
  draft: LimitsDraft;
  problems: LimitProblems;
  disabled: boolean;
  onChange: (draft: LimitsDraft) => void;
}

/** One field per limit the standard has, with the pack's value as the hint. */
function LimitFields({ limits, draft, problems, disabled, onChange }: LimitFieldsProps) {
  const t = useMessages();
  const { standardCode, packLimits } = limits;
  return limitCodes.map((limitCode) => {
    const packLimit = packLimits[limitCode];
    return packLimit === undefined ? null : (
      <TextField
        key={limitCode}
        id={`${standardCode}-${limitCode}`}
        name={limitCode}
        labelKey={limitLabels[limitCode]}
        inputMode="decimal"
        optional
        value={draft[limitCode]}
        disabled={disabled}
        errorKey={problems[limitCode]}
        hint={t('inspection.limits.form.packLimit', { limit: limitText(packLimit) })}
        onChange={(limit) => onChange({ ...draft, [limitCode]: limit })}
      />
    );
  });
}

interface LimitActionsProps {
  current: StandardLimits['current'];
  change: LimitsFormProps['change'];
  canSave: boolean;
  onSave: () => void;
}

/** Save, and the way back to the pack's values for a tenant that has its own. */
function LimitActions({ current, change, canSave, onSave }: LimitActionsProps) {
  const t = useMessages();
  return (
    <ActionBar
      start={
        current === null ? null : (
          <Button
            disabled={change.isLocked}
            onClick={() => void change.returnToPackLimits(current.version)}
          >
            {t('inspection.limits.form.returnToPackLimits')}
          </Button>
        )
      }
    >
      <Button primary disabled={change.isLocked || !canSave} onClick={onSave}>
        {t('inspection.limits.form.save')}
      </Button>
    </ActionBar>
  );
}

export interface LimitsFormProps {
  limits: StandardLimits;
  change: ReturnType<typeof useLimitsChange>;
}

/** The limits to save and the day they start. An empty limit stands for the pack's value. */
export function LimitsForm({ limits, change }: LimitsFormProps) {
  const t = useMessages();
  const { current, packLimits, asOf } = limits;
  const [draft, setDraft] = useState(() => draftOf(current));
  const [validFrom, setValidFrom] = useState<string | null>(asOf);
  const [problems, setProblems] = useState<LimitProblems>({});
  const typed = typedLimits(draft);

  const dateProblem =
    validFrom === null ? t('inspection.limits.error.date') : change.failure?.dateWords;

  function save() {
    change.dismissFailure();
    const found = problemsOf(draft, packLimits);
    setProblems(found);
    if (Object.keys(found).length === 0 && validFrom !== null) {
      void change.save({ limits: typed, validFrom });
    }
  }

  return (
    <SectionCard title={t('inspection.limits.form.title')}>
      <Stack>
        <p className="lq-section-note">{t('inspection.limits.form.note')}</p>
        <div className="lq-form-grid">
          <LimitFields
            limits={limits}
            draft={draft}
            problems={{ ...change.failure?.fields, ...problems }}
            disabled={change.isLocked}
            onChange={setDraft}
          />
          <PlainDateField
            name="validFrom"
            labelKey="inspection.limits.form.validFrom"
            required
            value={validFrom ?? undefined}
            disabled={change.isLocked}
            error={dateProblem}
            onChange={setValidFrom}
          />
        </div>
        <LimitActions
          current={current}
          change={change}
          canSave={Object.keys(typed).length > 0}
          onSave={save}
        />
      </Stack>
    </SectionCard>
  );
}
