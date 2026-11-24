import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { ZodType } from 'zod';
import {
  createEmployeeSchema,
  employeeSchema,
  ownEmploymentSource,
  updateEmployeeSchema,
  type EmployeeData,
  type EmployeeOptions,
} from '@loomtiq/contracts';
import {
  Button,
  EntityDrawer,
  ErrorState,
  formatPlainDate,
  LoadingState,
  LookupSelect,
  mapWriteFailure,
  PlainDateField,
  TextField,
  UnsavedChangesGuard,
  zodResolver,
  type WriteFailure,
} from '@loomtiq/ui/form';
import { translate, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { AccessRequestDialog } from './access-request-dialog';
import { AccessChip, EmployeeStatusChip } from './chips';
import type { EmployeeApi } from './employee-api';
import { SeparationSection } from './separation-section';
import { StatusDialog } from './status-dialog';

const REASON_CODES: Readonly<Record<string, MessageKey>> = {
  separation_approved: 'workforce.reason.separation_approved',
  fnf_settled: 'workforce.reason.fnf_settled',
};

/** The exit policy stores a reason code. An administrator's own reason is shown as typed. */
function reasonText(reason: string): string {
  const key = REASON_CODES[reason];
  return key ? translate(key) : reason;
}

const KNOWN_FIELDS = [
  'code',
  'fullName',
  'designation',
  'dateOfJoining',
  'workEmail',
  'mobile',
  'companyId',
  'homeBranchId',
] as const;

interface Draft {
  code: string;
  fullName: string;
  designation: string;
  dateOfJoining: string;
  workEmail: string;
  mobile: string;
  companyId: string;
  homeBranchId: string;
  version: number;
}

export interface EmployeeDrawerCan {
  save: boolean;
  edit: boolean;
  status: boolean;
  separationView: boolean;
  separationSave: boolean;
  separationApprove: boolean;
}

export interface EmployeeDrawerProps {
  api: EmployeeApi;
  /** `null` creates an employee. */
  code: string | null;
  options: EmployeeOptions;
  can: EmployeeDrawerCan;
  /** The employee changed. The list reloads. */
  onChanged: (record: EmployeeData) => void;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function emptyDraft(): Draft {
  return {
    code: '',
    fullName: '',
    designation: '',
    dateOfJoining: '',
    workEmail: '',
    mobile: '',
    companyId: '',
    homeBranchId: '',
    version: 1,
  };
}

function draftOf(record: EmployeeData): Draft {
  return {
    code: record.code,
    fullName: record.fullName,
    designation: record.designation,
    dateOfJoining: record.dateOfJoining,
    workEmail: record.workEmail ?? '',
    mobile: record.mobile ?? '',
    companyId: record.companyId,
    homeBranchId: record.homeBranchId,
    version: record.version,
  };
}

/** Create and edit an employee, with its status, ERP access request and separation beside the form. */
export function EmployeeDrawer({
  api,
  code,
  options,
  can,
  onChanged,
  onClose,
  onDirtyChange,
}: EmployeeDrawerProps) {
  const t = useMessages();
  const creating = code === null;
  const [loading, setLoading] = useState(!creating);
  const [loadError, setLoadError] = useState(false);
  const [missing, setMissing] = useState(false);
  const [record, setRecord] = useState<EmployeeData | null>(null);
  const [failure, setFailure] = useState<WriteFailure | null>(null);
  const [closing, setClosing] = useState(false);
  const [statusFor, setStatusFor] = useState<EmployeeData | null>(null);
  const [accessFor, setAccessFor] = useState<EmployeeData | null>(null);
  const [busy, setBusy] = useState(false);
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  const schemaRef = useRef<ZodType<Draft>>(createEmployeeSchema as unknown as ZodType<Draft>);
  schemaRef.current = (creating
    ? createEmployeeSchema
    : updateEmployeeSchema) as unknown as ZodType<Draft>;
  const form = useForm<Draft>({
    defaultValues: emptyDraft(),
    resolver: (values, context, resolverOptions) =>
      zodResolver(schemaRef.current)(values, context, resolverOptions),
    mode: 'onTouched',
  });
  const { isDirty } = form.formState;
  const companyId = form.watch('companyId');

  useEffect(() => {
    onDirtyRef.current?.(isDirty);
  }, [isDirty]);

  useEffect(() => {
    if (code === null) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const result = await Promise.resolve(api.get(code));
      if (cancelled) {
        return;
      }
      if (!result.ok) {
        setLoadError(true);
      } else if (!result.data) {
        setMissing(true);
      } else {
        setRecord(result.data);
        form.reset(draftOf(result.data));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [api, code, form]);

  useEffect(() => {
    if (!failure) {
      return;
    }
    const mapped = mapWriteFailure(failure, KNOWN_FIELDS);
    form.clearErrors();
    for (const field of mapped.fieldErrors) {
      form.setError(field.field as keyof Draft, { type: failure.code, message: field.message });
    }
    if (mapped.kind !== 'fields' || mapped.summary) {
      form.setError('root', { type: failure.code, message: mapped.summary ?? failure.message });
    }
  }, [failure, form]);

  const readOnly = creating ? !can.save : !can.edit;
  const branchOptions = useMemo(
    () =>
      options.branches
        .filter((item) => item.companyId === companyId)
        .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` })),
    [options.branches, companyId],
  );
  const companyOptions = options.companies.map((item) => ({
    value: item.id,
    label: `${item.code} · ${item.name}`,
  }));

  async function save(values: Draft): Promise<void> {
    if (readOnly) {
      return;
    }
    setBusy(true);
    const result = await Promise.resolve(
      creating || !record ? api.create(values) : api.update(record.code, values),
    );
    setBusy(false);
    if (result.ok) {
      setFailure(null);
      setRecord(result.data);
      form.reset(draftOf(result.data));
      onChanged(result.data);
      if (creating) {
        onClose();
      }
      return;
    }
    const body = result.failure;
    if (body.code === 'WRITE-003') {
      const server = employeeSchema.safeParse(body.conflict?.server);
      if (server.success) {
        setRecord(server.data);
        form.reset(draftOf(server.data));
      }
    }
    setFailure(body);
  }

  function refreshed(updated: EmployeeData) {
    setRecord(updated);
    form.reset(draftOf(updated));
    setFailure(null);
    onChanged(updated);
  }

  function requestClose() {
    if (isDirty) {
      setClosing(true);
      return;
    }
    onClose();
  }

  const rootError = form.formState.errors.root?.message;
  const openRequest = record?.accessRequest?.state === 'open';

  return (
    <EntityDrawer
      open
      mode={creating ? 'create' : 'edit'}
      width={640}
      formId="employee-form"
      readOnly={readOnly}
      onClose={requestClose}
    >
      {loading ? <LoadingState /> : null}
      {loadError ? (
        <ErrorState titleKey="list.error.load" titleVars={{ Entity: t('workforce.employee.title') }} />
      ) : null}
      {missing ? <p>{t('workforce.error.notFound')}</p> : null}
      {!loading && !loadError && !missing ? (
        <>
          {record ? (
            <p>
              <EmployeeStatusChip status={record.status} />{' '}
              <AccessChip request={record.accessRequest} />
              {record.statusReason && record.statusEffectiveOn ? (
                <span>
                  {' '}
                  {t(
                    record.status === 'inactive'
                      ? 'workforce.employee.inactiveSince'
                      : 'workforce.employee.activeSince',
                    {
                      date: formatPlainDate(record.statusEffectiveOn),
                      reason: reasonText(record.statusReason),
                    },
                  )}
                </span>
              ) : null}
            </p>
          ) : null}
          <form
            id="employee-form"
            noValidate
            onSubmit={(event) => {
              void form.handleSubmit(save)(event);
            }}
          >
            {rootError ? <p role="alert">{rootError}</p> : null}
            <p>{t('form.required.legend')}</p>
            {readOnly ? <p>{t('form.readOnly')}</p> : null}
            {creating ? (
              <Controller
                name="code"
                control={form.control}
                render={({ field, fieldState }) => (
                  <TextField
                    id="employee-code"
                    name="code"
                    labelKey="workforce.employee.field.code"
                    required
                    hint={t('workforce.employee.codeHint')}
                    value={field.value}
                    error={fieldState.error?.message}
                    onBlur={field.onBlur}
                    onChange={field.onChange}
                  />
                )}
              />
            ) : (
              <TextField
                id="employee-code"
                name="code"
                labelKey="workforce.employee.field.code"
                readOnly
                value={record?.code ?? ''}
                hint={t('workforce.employee.codeHint')}
              />
            )}
            {record && record.source !== ownEmploymentSource && record.externalRef ? (
              <p>
                {t('workforce.employee.field.externalRef', { source: record.source })}:{' '}
                {record.externalRef}
              </p>
            ) : null}
            <Controller
              name="fullName"
              control={form.control}
              render={({ field, fieldState }) => (
                <TextField
                  id="employee-full-name"
                  name="fullName"
                  labelKey="workforce.employee.field.fullName"
                  required
                  readOnly={readOnly}
                  value={field.value}
                  error={fieldState.error?.message}
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              name="designation"
              control={form.control}
              render={({ field, fieldState }) => (
                <TextField
                  id="employee-designation"
                  name="designation"
                  labelKey="workforce.employee.field.designation"
                  required
                  readOnly={readOnly}
                  value={field.value}
                  error={fieldState.error?.message}
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              name="dateOfJoining"
              control={form.control}
              render={({ field, fieldState }) => (
                <PlainDateField
                  id="employee-date-of-joining"
                  name="dateOfJoining"
                  labelKey="workforce.employee.field.dateOfJoining"
                  required
                  disabled={readOnly}
                  value={field.value}
                  error={fieldState.error?.message}
                  onChange={(next) => {
                    field.onChange(next ?? '');
                  }}
                />
              )}
            />
            <Controller
              name="workEmail"
              control={form.control}
              render={({ field, fieldState }) => (
                <TextField
                  id="employee-work-email"
                  name="workEmail"
                  labelKey="workforce.employee.field.workEmail"
                  optional
                  readOnly={readOnly}
                  value={field.value}
                  error={fieldState.error?.message}
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              name="mobile"
              control={form.control}
              render={({ field, fieldState }) => (
                <TextField
                  id="employee-mobile"
                  name="mobile"
                  labelKey="workforce.employee.field.mobile"
                  optional
                  readOnly={readOnly}
                  value={field.value}
                  error={fieldState.error?.message}
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              name="companyId"
              control={form.control}
              render={({ field, fieldState }) => (
                <LookupSelect
                  id="employee-company"
                  name="companyId"
                  labelKey="workforce.employee.field.company"
                  required
                  disabled={readOnly}
                  value={field.value}
                  options={companyOptions}
                  error={fieldState.error?.message}
                  onBlur={field.onBlur}
                  onChange={(next) => {
                    field.onChange(next);
                    form.setValue('homeBranchId', '', { shouldDirty: true });
                  }}
                />
              )}
            />
            <Controller
              name="homeBranchId"
              control={form.control}
              render={({ field, fieldState }) => (
                <LookupSelect
                  id="employee-home-branch"
                  name="homeBranchId"
                  labelKey="workforce.employee.field.homeBranch"
                  required
                  disabled={readOnly || !companyId}
                  value={field.value}
                  options={branchOptions}
                  error={fieldState.error?.message}
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />
              )}
            />
            {busy ? <LoadingState /> : null}
          </form>
          {record ? (
            <>
              {can.status ? (
                <p>
                  <Button
                    onClick={() => {
                      setStatusFor(record);
                    }}
                  >
                    {t(
                      record.status === 'active'
                        ? 'workforce.action.makeInactive'
                        : 'workforce.action.makeActive',
                    )}
                  </Button>
                </p>
              ) : null}
              <section aria-label={t('workforce.access.title')}>
                <h3>{t('workforce.access.title')}</h3>
                {record.accessRequest ? (
                  <p>
                    {t(
                      record.accessRequest.state === 'open'
                        ? 'workforce.access.state.open'
                        : record.accessRequest.state === 'fulfilled'
                          ? 'workforce.access.state.fulfilled'
                          : 'workforce.access.state.cancelled',
                    )}
                    {'. '}
                    {record.accessRequest.note}
                  </p>
                ) : (
                  <p>{t('workforce.access.none')}</p>
                )}
                {can.edit && record.status === 'active' && !openRequest ? (
                  <Button
                    onClick={() => {
                      setAccessFor(record);
                    }}
                  >
                    {t('workforce.action.requestAccess')}
                  </Button>
                ) : null}
                {can.edit && openRequest && record.accessRequest ? (
                  <Button
                    onClick={() => {
                      const current = record.accessRequest;
                      if (!current) {
                        return;
                      }
                      void Promise.resolve(
                        api.cancelAccessRequest(record.code, { version: current.version }),
                      ).then((result) => {
                        if (result.ok) {
                          refreshed(result.data);
                        } else {
                          setFailure(result.failure);
                        }
                      });
                    }}
                  >
                    {t('workforce.access.cancel')}
                  </Button>
                ) : null}
              </section>
              {can.separationView || can.separationSave ? (
                <SeparationSection
                  api={api}
                  employee={record}
                  canSave={can.separationSave}
                  canApprove={can.separationApprove}
                  onChanged={refreshed}
                />
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
      <StatusDialog
        api={api}
        employee={statusFor}
        onDone={(updated) => {
          setStatusFor(null);
          refreshed(updated);
        }}
        onCancel={() => {
          setStatusFor(null);
        }}
      />
      <AccessRequestDialog
        api={api}
        employee={accessFor}
        onDone={(updated) => {
          setAccessFor(null);
          refreshed(updated);
        }}
        onCancel={() => {
          setAccessFor(null);
        }}
      />
      <UnsavedChangesGuard
        open={closing}
        record={record?.code ?? translate('workforce.employee.new')}
        onStay={() => {
          setClosing(false);
        }}
        onDiscard={() => {
          setClosing(false);
          form.reset();
          onClose();
        }}
        onSave={() => {
          setClosing(false);
          void form.handleSubmit(save)();
        }}
      />
    </EntityDrawer>
  );
}
