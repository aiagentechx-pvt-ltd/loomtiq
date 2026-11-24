import { useEffect, useState } from 'react';
import {
  setEmployeeStatusSchema,
  type EmployeeData,
  type EmployeeStatus,
} from '@loomtiq/contracts';
import { FormDialog, PlainDateField, TextField } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { todayIn } from './dates';
import type { EmployeeApi } from './employee-api';

const POLICY_KEY = {
  manual: 'workforce.policy.manual',
  on_separation_approved: 'workforce.policy.on_separation_approved',
  on_fnf_settled: 'workforce.policy.on_fnf_settled',
} as const satisfies Record<EmployeeData['exitPolicy'], MessageKey>;

export function policyMessageKey(policy: EmployeeData['exitPolicy']): MessageKey {
  return POLICY_KEY[policy];
}

export interface StatusDialogProps {
  api: EmployeeApi;
  /** The employee to change. The dialog is closed when this is null. */
  employee: EmployeeData | null;
  onDone: (updated: EmployeeData) => void;
  onCancel: () => void;
}

/** Make inactive, or make active (a rehire or a correction). The reason is mandatory. */
export function StatusDialog({ api, employee, onDone, onCancel }: StatusDialogProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [reason, setReason] = useState('');
  const [effectiveOn, setEffectiveOn] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const code = employee?.code;

  useEffect(() => {
    setReason('');
    setEffectiveOn(todayIn(timeZone));
    setErrors({});
    setFormError(null);
    setBusy(false);
  }, [code, timeZone]);

  if (!employee) {
    return null;
  }
  const target: EmployeeStatus = employee.status === 'active' ? 'inactive' : 'active';

  async function confirm() {
    if (!employee) {
      return;
    }
    const parsed = setEmployeeStatusSchema.safeParse({
      status: target,
      reason,
      effectiveOn,
      version: employee.version,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form');
        next[field] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setFormError(null);
    setBusy(true);
    const result = await Promise.resolve(api.setStatus(employee.code, parsed.data));
    setBusy(false);
    if (result.ok) {
      onDone(result.data);
      return;
    }
    const fields = result.failure.fields ?? [];
    if (fields.length > 0) {
      setErrors(Object.fromEntries(fields.map((item) => [item.field, item.message])));
      return;
    }
    setFormError(result.failure.message);
  }

  return (
    <FormDialog
      open
      title={t(target === 'inactive' ? 'workforce.status.inactive.title' : 'workforce.status.active.title', {
        name: employee.fullName,
      })}
      confirmLabel={t(target === 'inactive' ? 'workforce.action.makeInactive' : 'workforce.action.makeActive')}
      busy={busy}
      onConfirm={() => {
        void confirm();
      }}
      onCancel={onCancel}
    >
      <p>{t(policyMessageKey(employee.exitPolicy))}</p>
      <p>{t(target === 'inactive' ? 'workforce.status.inactive.note' : 'workforce.status.active.note')}</p>
      {formError ? <p role="alert">{formError}</p> : null}
      <TextField
        id="status-reason"
        name="reason"
        labelKey="workforce.status.reason"
        required
        multiline
        value={reason}
        error={errors.reason ?? errors.status}
        onChange={setReason}
      />
      <PlainDateField
        id="status-effective-on"
        name="effectiveOn"
        labelKey="workforce.status.effectiveOn"
        required
        value={effectiveOn}
        error={errors.effectiveOn}
        onChange={(next) => {
          setEffectiveOn(next ?? '');
        }}
      />
    </FormDialog>
  );
}
