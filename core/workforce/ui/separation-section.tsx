import { useEffect, useState } from 'react';
import {
  recordSeparationSchema,
  separationReasons,
  settleFnfSchema,
  updateSeparationSchema,
  type EmployeeData,
  type SeparationData,
  type SeparationReason,
} from '@loomtiq/contracts';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  formatPlainDate,
  LookupSelect,
  PlainDateField,
  TextField,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { FnfChip } from './chips';
import type { EmployeeApi, EmployeeWriteResult } from './employee-api';
import { policyMessageKey } from './status-dialog';

const REASON_KEY = {
  resigned: 'workforce.separation.reason.resigned',
  terminated: 'workforce.separation.reason.terminated',
  retired: 'workforce.separation.reason.retired',
  absconded: 'workforce.separation.reason.absconded',
  other: 'workforce.separation.reason.other',
} as const satisfies Record<SeparationReason, MessageKey>;

export interface SeparationSectionProps {
  api: EmployeeApi;
  employee: EmployeeData;
  canSave: boolean;
  canApprove: boolean;
  onChanged: (updated: EmployeeData) => void;
}

interface Draft {
  lastWorkingDay: string;
  reason: SeparationReason | '';
  remarks: string;
  fnfApplicable: boolean;
}

function draftOf(separation: SeparationData | null): Draft {
  return {
    lastWorkingDay: separation?.lastWorkingDay ?? '',
    reason: separation?.reason ?? '',
    remarks: separation?.remarks ?? '',
    fnfApplicable: separation ? separation.fnfStatus !== 'not_applicable' : true,
  };
}

function issuesOf(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    out[String(issue.path[0] ?? 'form')] ??= issue.message;
  }
  return out;
}

/** Context for an exit: record it, approve it, record settlement. The status follows the exit policy, not this screen. */
export function SeparationSection({
  api,
  employee,
  canSave,
  canApprove,
  onChanged,
}: SeparationSectionProps) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const separation = employee.separation;
  const [draft, setDraft] = useState<Draft>(() => draftOf(separation));
  const [settledOn, setSettledOn] = useState('');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(draftOf(separation));
    setSettledOn('');
    setReference('');
    setErrors({});
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only for another record or a new version, not for each new object of the same one
  }, [employee.id, separation?.id, separation?.version]);

  async function run(call: () => EmployeeWriteResult | Promise<EmployeeWriteResult>) {
    setBusy(true);
    setFormError(null);
    const result = await Promise.resolve(call());
    setBusy(false);
    if (result.ok) {
      setErrors({});
      onChanged(result.data);
      return;
    }
    const fields = result.failure.fields ?? [];
    if (fields.length > 0) {
      setErrors(Object.fromEntries(fields.map((item) => [item.field, item.message])));
      return;
    }
    setFormError(result.failure.message);
  }

  async function saveDraft() {
    const body = { ...draft, ...(separation ? { version: separation.version } : {}) };
    const parsed = (separation ? updateSeparationSchema : recordSeparationSchema).safeParse(body);
    if (!parsed.success) {
      setErrors(issuesOf(parsed.error.issues));
      return;
    }
    await run(() =>
      separation
        ? api.updateSeparation(employee.code, parsed.data)
        : api.recordSeparation(employee.code, parsed.data),
    );
  }

  async function settle() {
    if (!separation) {
      return;
    }
    const parsed = settleFnfSchema.safeParse({
      settledOn,
      reference,
      version: separation.version,
    });
    if (!parsed.success) {
      setErrors(issuesOf(parsed.error.issues));
      return;
    }
    await run(() => api.settleFnf(employee.code, parsed.data));
  }

  async function approve() {
    if (!separation) {
      return;
    }
    setConfirming(false);
    await run(() => api.approveSeparation(employee.code, { version: separation.version }));
  }

  const editable = canSave && (!separation || separation.state === 'draft');
  const reasonOptions = separationReasons.map((value) => ({
    value,
    label: t(REASON_KEY[value]),
  }));

  return (
    <section aria-label={t('workforce.separation.title')}>
      <h3>{t('workforce.separation.title')}</h3>
      {formError ? <p role="alert">{formError}</p> : null}
      {!separation && !canSave ? <p>{t('workforce.separation.empty')}</p> : null}
      {separation ? (
        <dl>
          <dt>{t('workforce.separation.field.state')}</dt>
          <dd>
            {t(
              separation.state === 'approved'
                ? 'workforce.separation.state.approved'
                : 'workforce.separation.state.draft',
            )}
          </dd>
          {separation.state === 'approved' && separation.approvedBy && separation.approvedAt ? (
            <dd>
              {t('workforce.separation.approvedBy', {
                name: separation.approvedBy,
                when: formatDateTime(separation.approvedAt),
              })}
            </dd>
          ) : null}
          <dt>{t('workforce.fnf.status')}</dt>
          <dd>
            <FnfChip separation={separation} />
            {separation.fnfStatus === 'settled' && separation.fnfSettledOn ? (
              <span>
                {' '}
                {t('workforce.fnf.settledLine', {
                  date: formatPlainDate(separation.fnfSettledOn),
                  reference: separation.fnfReference ?? '',
                })}
              </span>
            ) : null}
          </dd>
        </dl>
      ) : null}
      {editable ? (
        <div>
          <PlainDateField
            id="separation-last-working-day"
            name="lastWorkingDay"
            labelKey="workforce.separation.field.lastWorkingDay"
            required
            value={draft.lastWorkingDay}
            error={errors.lastWorkingDay}
            onChange={(next) => {
              setDraft({ ...draft, lastWorkingDay: next ?? '' });
            }}
          />
          <LookupSelect
            id="separation-reason"
            name="reason"
            labelKey="workforce.separation.field.reason"
            required
            value={draft.reason}
            options={reasonOptions}
            error={errors.reason}
            onChange={(next) => {
              setDraft({ ...draft, reason: next as SeparationReason });
            }}
          />
          <TextField
            id="separation-remarks"
            name="remarks"
            labelKey="workforce.separation.field.remarks"
            optional
            multiline
            value={draft.remarks}
            error={errors.remarks}
            onChange={(next) => {
              setDraft({ ...draft, remarks: next });
            }}
          />
          <Checkbox
            checked={draft.fnfApplicable}
            onChange={(next) => {
              setDraft({ ...draft, fnfApplicable: next });
            }}
          >
            {t('workforce.separation.field.fnfApplicable')}
          </Checkbox>
          <Button
            primary
            disabled={busy}
            onClick={() => {
              void saveDraft();
            }}
          >
            {t(separation ? 'workforce.separation.save' : 'workforce.separation.record')}
          </Button>
        </div>
      ) : separation ? (
        <dl>
          <dt>{t('workforce.separation.field.lastWorkingDay')}</dt>
          <dd>{formatPlainDate(separation.lastWorkingDay)}</dd>
          <dt>{t('workforce.separation.field.reason')}</dt>
          <dd>{t(REASON_KEY[separation.reason])}</dd>
          {separation.remarks ? (
            <>
              <dt>{t('workforce.separation.field.remarks')}</dt>
              <dd>{separation.remarks}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {separation?.state === 'draft' && canApprove ? (
        <Button
          disabled={busy}
          onClick={() => {
            setConfirming(true);
          }}
        >
          {t('workforce.separation.approve')}
        </Button>
      ) : null}
      {separation?.state === 'approved' && separation.fnfStatus === 'pending' && canApprove ? (
        <div>
          <PlainDateField
            id="fnf-settled-on"
            name="settledOn"
            labelKey="workforce.fnf.settledOn"
            required
            value={settledOn}
            error={errors.settledOn}
            onChange={(next) => {
              setSettledOn(next ?? '');
            }}
          />
          <TextField
            id="fnf-reference"
            name="reference"
            labelKey="workforce.fnf.reference"
            required
            value={reference}
            error={errors.reference}
            onChange={setReference}
          />
          <Button
            primary
            disabled={busy}
            onClick={() => {
              void settle();
            }}
          >
            {t('workforce.separation.settle')}
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming}
        titleKey="workforce.separation.approve.title"
        titleVars={{ name: employee.fullName }}
        body={`${t('workforce.separation.approve.body')} ${t(policyMessageKey(employee.exitPolicy))}`}
        confirmKey="workforce.separation.approve"
        onConfirm={() => {
          void approve();
        }}
        onCancel={() => {
          setConfirming(false);
        }}
      />
    </section>
  );
}
