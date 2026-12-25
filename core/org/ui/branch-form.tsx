import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { ZodType } from 'zod';
import {
  createBranchSchema,
  branchSchema,
  supportedIanaTimeZones,
  updateBranchSchema,
  type BranchData,
  type BranchCompanyOption,
} from '@loomtiq/contracts';
import {
  AuditMeta,
  Button,
  ConfirmDialog,
  diffConflict,
  EntityPage,
  ErrorState,
  LoadingState,
  LookupSelect,
  mapWriteFailure,
  FormSection,
  NumberField,
  ReadOnlyField,
  SaveConflictView,
  TextField,
  UnsavedChangesGuard,
  zodResolver,
  type ConflictFieldView,
  type WriteFailure,
} from '@loomtiq/ui/form';
import { translate, useMessages } from '@loomtiq/ui/shell';
import type { BranchApi } from './branch-api';
import { useHasLeft } from './use-has-left';

const KNOWN_FIELDS = [
  'code',
  'name',
  'companyId',
  'address',
  'latitude',
  'longitude',
  'timeZone',
  'registeredName',
  'registrationNo',
  'taxNo',
  'registeredAddress',
  'exportCode',
  'customsCode',
] as const;

const DIFF_FIELDS = [
  { name: 'name', label: translate('branch.field.name') },
  { name: 'address', label: translate('branch.field.address') },
  { name: 'latitude', label: translate('branch.field.latitude') },
  { name: 'longitude', label: translate('branch.field.longitude') },
  { name: 'timeZone', label: translate('branch.field.timeZone') },
  { name: 'registeredName', label: translate('branch.field.registeredName') },
  { name: 'registrationNo', label: translate('branch.field.registrationNo') },
  { name: 'taxNo', label: translate('branch.field.taxNo') },
  { name: 'registeredAddress', label: translate('branch.field.registeredAddress') },
  { name: 'exportCode', label: translate('branch.field.exportCode') },
  { name: 'customsCode', label: translate('branch.field.customsCode') },
] as const;

interface BranchDraft {
  code: string;
  name: string;
  companyId: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  timeZone: string;
  registeredName: string;
  registrationNo: string;
  taxNo: string;
  registeredAddress: string;
  exportCode: string;
  customsCode: string;
  version: number;
}

interface BranchConflict {
  changedBy: string;
  changedAt: string;
  fields: ConflictFieldView[];
}

export interface BranchFormProps {
  api: BranchApi;
  code: string | null;
  /** Holds `master-data.branch.save`. */
  canSave: boolean;
  /** Holds `master-data.branch.edit`: edits, status changes and moves. */
  canEdit: boolean;
  defaultCompanyId?: string | null;
  companyOptions: readonly BranchCompanyOption[];
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: (record: BranchData) => void;
  onCancel?: () => void;
  onMoved?: (branchName: string, newCompanyName: string) => void;
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

function emptyDraft(companyId: string | null | undefined): BranchDraft {
  return {
    code: '',
    name: '',
    companyId: companyId ?? '',
    address: '',
    latitude: null,
    longitude: null,
    timeZone: '',
    registeredName: '',
    registrationNo: '',
    taxNo: '',
    registeredAddress: '',
    exportCode: '',
    customsCode: '',
    version: 1,
  };
}

function draftFrom(record: BranchData): BranchDraft {
  return {
    code: record.code,
    name: record.name,
    companyId: record.companyId,
    address: record.address ?? '',
    latitude: record.latitude,
    longitude: record.longitude,
    timeZone: record.timeZone ?? '',
    registeredName: record.registeredName,
    registrationNo: record.registrationNo,
    taxNo: record.taxNo,
    registeredAddress: record.registeredAddress,
    exportCode: record.exportCode ?? '',
    customsCode: record.customsCode ?? '',
    version: record.version,
  };
}

function flat(record: BranchData): Record<string, unknown> {
  return { ...draftFrom(record) };
}

export function BranchForm({
  api,
  code,
  canSave,
  canEdit,
  defaultCompanyId,
  companyOptions,
  onDirtyChange,
  onSaved,
  onCancel,
  onMoved,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
}: BranchFormProps) {
  const t = useMessages();
  const creating = code === null;
  const zones = useMemo(
    () => [...supportedIanaTimeZones()].sort((left, right) => left.localeCompare(right)),
    [],
  );
  const [loading, setLoading] = useState(!creating);
  const [loadError, setLoadError] = useState(false);
  const [missing, setMissing] = useState(false);
  const [record, setRecord] = useState<BranchData | null>(null);
  const [conflict, setConflict] = useState<BranchConflict | null>(null);
  const [failure, setFailure] = useState<WriteFailure | null>(null);
  const [closing, setClosing] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moveCompanyId, setMoveCompanyId] = useState('');
  const baseline = useRef<BranchData | null>(null);
  const recordRef = useRef(record);
  const hasLeft = useHasLeft();
  const onDirtyRef = useRef(onDirtyChange);
  const onSavedRef = useRef(onSaved);
  const onMovedRef = useRef(onMoved);
  recordRef.current = record;
  onDirtyRef.current = onDirtyChange;
  onSavedRef.current = onSaved;
  onMovedRef.current = onMoved;
  const schemaRef = useRef(creating ? createBranchSchema : updateBranchSchema);
  schemaRef.current = creating ? createBranchSchema : updateBranchSchema;
  const form = useForm<BranchDraft>({
    defaultValues: emptyDraft(defaultCompanyId),
    resolver: (values, context, options) =>
      zodResolver(schemaRef.current as unknown as ZodType<BranchDraft>)(values, context, options),
    mode: 'onTouched',
  });
  const { errors, isDirty, submitCount } = form.formState;
  const hasChanges = isDirty || conflict !== null;

  useEffect(() => {
    onDirtyRef.current?.(hasChanges);
  }, [hasChanges]);

  useEffect(() => {
    if (creating) {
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
        setLoading(false);
        return;
      }
      if (!result.data) {
        setMissing(true);
        setLoading(false);
        return;
      }
      baseline.current = result.data;
      setRecord(result.data);
      form.reset(draftFrom(result.data));
      const other = companyOptions.find((item) => item.id !== result.data?.companyId);
      setMoveCompanyId(other?.id ?? '');
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [api, code, creating, form, companyOptions]);

  useEffect(() => {
    if (!failure) {
      return;
    }
    const mapped = mapWriteFailure(failure, KNOWN_FIELDS);
    if (mapped.kind === 'conflict') {
      return;
    }
    form.clearErrors();
    for (const field of mapped.fieldErrors) {
      form.setError(field.field as keyof BranchDraft, {
        type: failure.code,
        message: field.message,
      });
    }
    if (mapped.summary) {
      form.setError('root', { type: failure.code, message: mapped.summary });
    }
  }, [failure, form]);

  const readOnly = creating ? !canSave : !canEdit;
  const others = companyOptions.filter((item) => item.id !== record?.companyId);
  const target = others.find((item) => item.id === moveCompanyId) ?? others[0];
  const sameCompany = Boolean(record && target && target.id === record.companyId);

  async function save(values: BranchDraft): Promise<boolean> {
    if (readOnly) {
      return false;
    }
    const current = recordRef.current;
    const result = await Promise.resolve(
      creating || !current ? api.create(values) : api.update(current.code, values),
    );
    if (hasLeft.current) {
      return false;
    }
    if (result.ok) {
      baseline.current = result.data;
      setRecord(result.data);
      form.reset(draftFrom(result.data));
      setConflict(null);
      setFailure(null);
      onDirtyRef.current?.(false);
      onSavedRef.current?.(result.data);
      return true;
    }
    const body = result.failure;
    const server =
      body.code === 'WRITE-003' && body.conflict
        ? branchSchema.safeParse(body.conflict.server)
        : null;
    if (body.code === 'WRITE-003' && body.conflict && server?.success && current) {
      const loaded = baseline.current ?? current;
      const fields = diffConflict({
        loaded: flat(loaded),
        draft: { ...values },
        server: flat(server.data),
        fields: DIFF_FIELDS,
      });
      baseline.current = server.data;
      setRecord(server.data);
      form.reset(draftFrom(server.data));
      setConflict({
        changedBy: body.conflict.changedBy.displayName,
        changedAt: body.conflict.changedAt,
        fields,
      });
      setFailure(null);
      return false;
    }
    setConflict(null);
    setFailure(body.code === 'WRITE-003' ? { code: body.code, message: body.message } : body);
    return false;
  }

  function requestCancel() {
    if (hasChanges) {
      setClosing(true);
      return;
    }
    onCancel?.();
  }

  function stay() {
    setClosing(false);
    onLeavingStay?.();
  }

  function discard() {
    const wasLeaving = leaving;
    setConflict(null);
    setFailure(null);
    setClosing(false);
    onDirtyRef.current?.(false);
    if (wasLeaving) {
      onLeavingLeave?.();
      return;
    }
    onCancel?.();
  }

  function saveFromGuard() {
    // With invalid fields, the question closes too, so that the user sees them.
    void form.handleSubmit(async (values) => {
      const isSaved = await save(values);
      if (hasLeft.current) {
        return;
      }
      if (!isSaved) {
        stay();
        return;
      }
      setClosing(false);
      onLeavingLeave?.();
    }, stay)();
  }

  async function confirmMove() {
    const current = recordRef.current;
    if (!current || !target) {
      return;
    }
    setMoveError(null);
    const result = await Promise.resolve(
      api.move(current.code, { version: current.version, companyId: target.id }),
    );
    if (hasLeft.current) {
      return;
    }
    if (!result.ok) {
      if (result.failure.code === 'WRITE-003') {
        setMoveError(result.failure.message);
      } else {
        setMoveError(result.failure.fields?.[0]?.message ?? result.failure.message);
      }
      setMoveOpen(false);
      return;
    }
    setMoveOpen(false);
    onDirtyRef.current?.(false);
    onMovedRef.current?.(result.data.name, result.data.companyName);
  }

  const entries: { name: string; message: string }[] = KNOWN_FIELDS.flatMap((name) => {
    const message = errors[name]?.message;
    return message ? [{ name, message }] : [];
  });
  if (errors.root?.message) {
    entries.push({ name: 'root', message: errors.root.message });
  }
  const showSummary = submitCount > 0 && entries.length > 0;
  const recordLabel = record?.code ?? t('branch.new');
  const moveBody =
    record && target
      ? t('branch.move.body', {
          branch: record.name,
          newCompany: target.name,
          oldCompany: record.companyName,
        })
      : '';

  if (loading) {
    return <LoadingState />;
  }
  if (loadError) {
    return <ErrorState titleKey="list.error.load" titleVars={{ Entity: t('branch.title') }} />;
  }
  if (missing) {
    return <p>{t('form.notFound')}</p>;
  }

  const fields = (
    <>
      {showSummary ? (
        <div className="lq-form-summary" role="alert">
          <p>{t('form.validation.summary')}</p>
          <ul>
            {entries.map((entry) => (
              <li key={entry.name}>{entry.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="lq-form-legend">{t('form.required.legend')}</p>
      {readOnly ? <p className="lq-form-legend">{t('form.readOnly')}</p> : null}
      <FormSection titleKey="form.section.general">
        {creating ? (
          <Controller
            name="code"
            control={form.control}
            render={({ field, fieldState }) => (
              <TextField
                id="code"
                name="code"
                labelKey="branch.field.code"
                required
                value={field.value}
                error={fieldState.error?.message}
                onBlur={field.onBlur}
                onChange={field.onChange}
              />
            )}
          />
        ) : (
          <TextField
            id="code"
            name="code"
            labelKey="branch.field.code"
            required
            readOnly
            value={record?.code ?? ''}
          />
        )}
        <Controller
          name="name"
          control={form.control}
          render={({ field, fieldState }) => (
            <TextField
              id="name"
              name="name"
              labelKey="branch.field.name"
              required
              readOnly={readOnly}
              value={field.value}
              error={fieldState.error?.message}
              onBlur={field.onBlur}
              onChange={field.onChange}
            />
          )}
        />
        {creating ? (
          <Controller
            name="companyId"
            control={form.control}
            render={({ field, fieldState }) => (
              <LookupSelect
                id="companyId"
                name="companyId"
                labelKey="branch.field.company"
                required
                value={field.value}
                error={fieldState.error?.message}
                options={companyOptions.map((item) => ({
                  value: item.id,
                  label: `${item.code} · ${item.name}`,
                }))}
                onBlur={field.onBlur}
                onChange={field.onChange}
              />
            )}
          />
        ) : (
          <ReadOnlyField labelKey="branch.field.company" value={record?.companyName ?? ''} />
        )}
      </FormSection>
      <FormSection titleKey="branch.section.location">
        <Controller
          name="address"
          control={form.control}
          render={({ field, fieldState }) => (
            <TextField
              id="address"
              name="address"
              labelKey="branch.field.address"
              required
              multiline
              readOnly={readOnly}
              value={field.value}
              error={fieldState.error?.message}
              onBlur={field.onBlur}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          name="latitude"
          control={form.control}
          render={({ field, fieldState }) => (
            <NumberField
              id="latitude"
              name="latitude"
              labelKey="branch.field.latitude"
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
          name="longitude"
          control={form.control}
          render={({ field, fieldState }) => (
            <NumberField
              id="longitude"
              name="longitude"
              labelKey="branch.field.longitude"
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
          name="timeZone"
          control={form.control}
          render={({ field, fieldState }) => (
            <LookupSelect
              id="timeZone"
              name="timeZone"
              labelKey="branch.field.timeZone"
              required
              disabled={readOnly}
              value={field.value}
              error={fieldState.error?.message}
              options={zones.map((zone) => ({ value: zone, label: zone }))}
              onBlur={field.onBlur}
              onChange={field.onChange}
            />
          )}
        />
      </FormSection>
      <FormSection titleKey="form.section.legal" noteKey="branch.legal.note">
        {(
          [
            ['registeredName', 'branch.field.registeredName', true],
            ['registrationNo', 'branch.field.registrationNo', true],
            ['taxNo', 'branch.field.taxNo', true],
            ['exportCode', 'branch.field.exportCode', false],
            ['customsCode', 'branch.field.customsCode', false],
          ] as const
        ).map(([name, labelKey, required]) => (
          <Controller
            key={name}
            name={name}
            control={form.control}
            render={({ field, fieldState }) => (
              <TextField
                id={name}
                name={name}
                labelKey={labelKey}
                required={required}
                optional={!required}
                readOnly={readOnly}
                value={field.value}
                error={fieldState.error?.message}
                onBlur={field.onBlur}
                onChange={field.onChange}
              />
            )}
          />
        ))}
        <Controller
          name="registeredAddress"
          control={form.control}
          render={({ field, fieldState }) => (
            <TextField
              id="registeredAddress"
              name="registeredAddress"
              labelKey="branch.field.registeredAddress"
              required
              multiline
              readOnly={readOnly}
              value={field.value}
              error={fieldState.error?.message}
              onBlur={field.onBlur}
              onChange={field.onChange}
            />
          )}
        />
      </FormSection>
      {!creating && canEdit && record ? (
        <FormSection titleKey="branch.section.move">
          <LookupSelect
            id="moveCompanyId"
            name="moveCompanyId"
            labelKey="branch.move.to"
            value={target?.id ?? ''}
            options={others.map((item) => ({
              value: item.id,
              label: `${item.code} · ${item.name}`,
            }))}
            onChange={setMoveCompanyId}
          />
          <div className="lq-form-row-end">
            <Button
              disabled={!target || sameCompany || hasChanges}
              onClick={() => setMoveOpen(true)}
            >
              {t('branch.move.action')}
            </Button>
          </div>
          {hasChanges ? <p className="lq-form-legend">{t('branch.move.unsaved')}</p> : null}
          {sameCompany ? (
            <p className="lq-field-error" role="alert">
              {t('branch.move.sameCompany')}
            </p>
          ) : null}
          {moveError ? (
            <p className="lq-field-error" role="alert">
              {moveError}
            </p>
          ) : null}
        </FormSection>
      ) : null}
      {record ? (
        <AuditMeta
          createdBy={record.createdBy}
          createdAt={record.createdAt}
          updatedBy={record.updatedBy}
          updatedAt={record.updatedAt}
          version={record.version}
        />
      ) : null}
    </>
  );

  return (
    <>
      <EntityPage
        readOnly={readOnly || conflict !== null}
        saveKey={conflict ? 'conflict.save' : 'form.save'}
        onSave={() => {
          void form.handleSubmit(async (values) => {
            await save(values);
          })();
        }}
        onCancel={requestCancel}
      >
        {conflict ? (
          <SaveConflictView
            changedBy={conflict.changedBy}
            changedAt={conflict.changedAt}
            fields={conflict.fields}
            onReapply={(id) => {
              const field = conflict.fields.find((item) => item.id === id);
              if (!field || field.userValue === undefined) {
                return;
              }
              form.setValue(id as keyof BranchDraft, coerce(id, field.userValue), {
                shouldDirty: true,
              });
            }}
            onReapplyAll={() => {
              for (const field of conflict.fields) {
                if (field.userEdited && field.userValue !== undefined) {
                  form.setValue(field.id as keyof BranchDraft, coerce(field.id, field.userValue), {
                    shouldDirty: true,
                  });
                }
              }
            }}
            onSave={() => {
              void form.handleSubmit(async (values) => {
                await save(values);
              })();
            }}
          >
            {fields}
          </SaveConflictView>
        ) : (
          fields
        )}
      </EntityPage>
      <UnsavedChangesGuard
        open={closing || leaving}
        record={recordLabel}
        onStay={stay}
        onDiscard={discard}
        onSave={saveFromGuard}
      />
      <ConfirmDialog
        open={moveOpen}
        danger
        titleKey="form.confirm.moveTitle"
        body={moveBody}
        expectedCode={record?.code}
        confirmKey="form.confirm.move"
        onConfirm={() => {
          void confirmMove();
        }}
        onCancel={() => setMoveOpen(false)}
      />
    </>
  );
}

function coerce(name: string, value: string): BranchDraft[keyof BranchDraft] {
  if (name === 'latitude' || name === 'longitude') {
    if (value === '') {
      return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (name === 'version') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 1;
  }
  return value;
}
