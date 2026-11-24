import { useEffect, useState } from 'react';
import { requestAccessSchema, type EmployeeData } from '@loomtiq/contracts';
import { FormDialog, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { EmployeeApi } from './employee-api';

export interface AccessRequestDialogProps {
  api: EmployeeApi;
  /** The employee who needs access. The dialog is closed when this is null. */
  employee: EmployeeData | null;
  onDone: (updated: EmployeeData) => void;
  onCancel: () => void;
}

/** Record that an employee needs ERP access. The access module fulfils it later. */
export function AccessRequestDialog({ api, employee, onDone, onCancel }: AccessRequestDialogProps) {
  const t = useMessages();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const code = employee?.code;

  useEffect(() => {
    setNote('');
    setError(undefined);
    setFormError(null);
    setBusy(false);
  }, [code]);

  if (!employee) {
    return null;
  }

  async function confirm() {
    if (!employee) {
      return;
    }
    const parsed = requestAccessSchema.safeParse({ note });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    setFormError(null);
    setBusy(true);
    const result = await Promise.resolve(api.requestAccess(employee.code, parsed.data));
    setBusy(false);
    if (result.ok) {
      onDone(result.data);
      return;
    }
    setFormError(result.failure.fields?.[0]?.message ?? result.failure.message);
  }

  return (
    <FormDialog
      open
      title={t('workforce.access.request.title', { name: employee.fullName })}
      confirmLabel={t('workforce.access.request')}
      busy={busy}
      onConfirm={() => {
        void confirm();
      }}
      onCancel={onCancel}
    >
      {formError ? <p role="alert">{formError}</p> : null}
      <TextField
        id="access-note"
        name="note"
        labelKey="workforce.access.field.note"
        required
        multiline
        value={note}
        error={error}
        onChange={setNote}
      />
    </FormDialog>
  );
}
