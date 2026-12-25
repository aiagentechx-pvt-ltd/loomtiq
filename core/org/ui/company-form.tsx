import { useEffect, useRef, useState } from 'react';
import {
  createCompanySchema,
  companySchema,
  updateCompanySchema,
  type CreateCompanyInput,
  type CompanyData,
  type UpdateCompanyInput,
} from '@loomtiq/contracts';
import {
  AuditMeta,
  diffConflict,
  EntityForm,
  EntityPage,
  ErrorState,
  LoadingState,
  SaveConflictView,
  TextField,
  UnsavedChangesGuard,
  type ChangedMark,
  type ConflictFieldView,
  type EntityFormHandle,
  type FormField,
  type WriteFailure,
} from '@loomtiq/ui/form';
import { translate, useMessages } from '@loomtiq/ui/shell';
import type { CompanyApi } from './company-api';
import { useHasLeft } from './use-has-left';

const GENERAL = { titleKey: 'form.section.general' } as const;

const CREATE_FIELDS = [
  { name: 'code', labelKey: 'company.field.code', required: true, section: GENERAL },
  { name: 'name', labelKey: 'company.field.name', required: true },
  {
    name: 'registeredName',
    labelKey: 'company.field.registeredName',
    required: true,
    section: { titleKey: 'form.section.legal', noteKey: 'company.legal.note' },
  },
  { name: 'registrationNo', labelKey: 'company.field.registrationNo', required: true },
  { name: 'taxNo', labelKey: 'company.field.taxNo', required: true },
  {
    name: 'registeredAddress',
    labelKey: 'company.field.registeredAddress',
    required: true,
    multiline: true,
  },
] as const satisfies readonly FormField[];

// The code cannot change: the form shows it read-only, as the General section's first item.
const EDIT_FIELDS = CREATE_FIELDS.filter((field) => field.name !== 'code').map((field) =>
  field.name === 'name' ? { ...field, section: GENERAL } : field,
);

const DIFF_FIELDS = [
  { name: 'name', label: translate('company.field.name') },
  { name: 'registeredName', label: translate('company.field.registeredName') },
  { name: 'registrationNo', label: translate('company.field.registrationNo') },
  { name: 'taxNo', label: translate('company.field.taxNo') },
  { name: 'registeredAddress', label: translate('company.field.registeredAddress') },
] as const;

export interface CompanyFormProps {
  api: CompanyApi;
  code: string | null;
  /** Holds `master-data.company.save`. */
  canSave: boolean;
  /** Holds `master-data.company.edit`. */
  canEdit: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: (record: CompanyData) => void;
  onCancel?: () => void;
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

interface CompanyConflict {
  changedBy: string;
  changedAt: string;
  fields: ConflictFieldView[];
}

interface CompanyDraft {
  name: string;
  registeredName: string;
  registrationNo: string;
  taxNo: string;
  registeredAddress: string;
}

function flat(record: CompanyData): CompanyDraft {
  return {
    name: record.name,
    registeredName: record.registeredName,
    registrationNo: record.registrationNo,
    taxNo: record.taxNo,
    registeredAddress: record.registeredAddress,
  };
}

function changedMarks(fields: readonly ConflictFieldView[]): ChangedMark[] {
  return fields
    .filter((field) => field.serverChanged)
    .map((field) => ({
      name: field.id,
      previous: field.previous ?? '',
      untouched: Boolean(field.previous) && !field.userEdited,
    }));
}

export function CompanyForm({
  api,
  code,
  canSave,
  canEdit,
  onDirtyChange,
  onSaved,
  onCancel,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
}: CompanyFormProps) {
  const t = useMessages();
  const creating = code === null;
  const [loading, setLoading] = useState(!creating);
  const [loadError, setLoadError] = useState(false);
  const [missing, setMissing] = useState(false);
  const [record, setRecord] = useState<CompanyData | null>(null);
  const [conflict, setConflict] = useState<CompanyConflict | null>(null);
  const [failure, setFailure] = useState<WriteFailure | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [closing, setClosing] = useState(false);
  const [generation, setGeneration] = useState(0);
  const baseline = useRef<CompanyData | null>(null);
  const formRef = useRef<EntityFormHandle>(null);
  const recordRef = useRef(record);
  const hasLeft = useHasLeft();
  const onDirtyRef = useRef(onDirtyChange);
  const onSavedRef = useRef(onSaved);
  recordRef.current = record;
  onDirtyRef.current = onDirtyChange;
  onSavedRef.current = onSaved;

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
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [api, code, creating]);

  const dirty = formDirty || conflict !== null;
  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);

  const readOnly = creating ? !canSave : !canEdit;
  const recordLabel = record?.code ?? t('company.new');

  async function save(values: CreateCompanyInput | UpdateCompanyInput): Promise<boolean> {
    if (readOnly) {
      return false;
    }
    const current = recordRef.current;
    const result = await Promise.resolve(
      creating || !current
        ? api.create(values)
        : api.update(current.code, { ...values, version: current.version }),
    );
    if (hasLeft.current) {
      return false;
    }
    if (result.ok) {
      baseline.current = result.data;
      setRecord(result.data);
      setConflict(null);
      setFailure(null);
      setFormDirty(false);
      onDirtyRef.current?.(false);
      setGeneration((value) => value + 1);
      onSavedRef.current?.(result.data);
      return true;
    }
    const body = result.failure;
    const server =
      body.code === 'WRITE-003' && body.conflict
        ? companySchema.safeParse(body.conflict.server)
        : null;
    if (body.code === 'WRITE-003' && body.conflict && server?.success && current) {
      const loaded = baseline.current ?? current;
      const draft = values as CompanyDraft;
      const fields = diffConflict({
        loaded: { ...flat(loaded) },
        draft: { ...draft },
        server: { ...flat(server.data) },
        fields: DIFF_FIELDS,
      });
      baseline.current = server.data;
      setRecord(server.data);
      setConflict({
        changedBy: body.conflict.changedBy.displayName,
        changedAt: body.conflict.changedAt,
        fields,
      });
      setFailure(null);
      setGeneration((value) => value + 1);
      return false;
    }
    setConflict(null);
    setFailure(body.code === 'WRITE-003' ? { code: body.code, message: body.message } : body);
    return false;
  }

  function requestCancel() {
    if (formDirty || conflict) {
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
    setFormDirty(false);
    setClosing(false);
    onDirtyRef.current?.(false);
    if (wasLeaving) {
      onLeavingLeave?.();
      return;
    }
    onCancel?.();
  }

  async function saveFromGuard() {
    const ok = await formRef.current?.submit();
    if (hasLeft.current) {
      return;
    }
    setClosing(false);
    if (ok) {
      onLeavingLeave?.();
      return;
    }
    onLeavingStay?.();
  }

  function reapply(id: string) {
    const field = conflict?.fields.find((item) => item.id === id);
    if (!field || field.userValue === undefined) {
      return;
    }
    formRef.current?.setField(id, field.userValue);
    formRef.current?.focusField(id);
  }

  function reapplyAll() {
    for (const field of conflict?.fields ?? []) {
      if (field.userEdited && field.userValue !== undefined) {
        formRef.current?.setField(field.id, field.userValue);
      }
    }
  }

  if (loading) {
    return <LoadingState />;
  }
  if (loadError) {
    return <ErrorState titleKey="list.error.load" titleVars={{ Entity: t('company.title') }} />;
  }
  if (missing) {
    return <p>{t('form.notFound')}</p>;
  }

  const formKey = `${record?.id ?? 'new'}:${record?.version ?? 0}:${generation}`;
  const marks = conflict ? changedMarks(conflict.fields) : undefined;
  const form = record ? (
    <EntityForm<UpdateCompanyInput>
      key={formKey}
      id="company-form"
      schema={updateCompanySchema}
      defaultValues={{ ...flat(record), version: record.version }}
      fields={EDIT_FIELDS}
      lead={
        <TextField
          id="code"
          name="code"
          labelKey="company.field.code"
          required
          readOnly
          value={record.code}
        />
      }
      readOnly={readOnly}
      hideActions
      failure={failure}
      changed={marks}
      formRef={formRef}
      onDirtyChange={setFormDirty}
      onSubmit={save}
    />
  ) : (
    <EntityForm<CreateCompanyInput>
      key={formKey}
      id="company-form"
      schema={createCompanySchema}
      defaultValues={{
        code: '',
        name: '',
        registeredName: '',
        registrationNo: '',
        taxNo: '',
        registeredAddress: '',
      }}
      fields={CREATE_FIELDS}
      readOnly={readOnly}
      hideActions
      failure={failure}
      formRef={formRef}
      onDirtyChange={setFormDirty}
      onSubmit={save}
    />
  );

  return (
    <>
      <EntityPage
        readOnly={readOnly || conflict !== null}
        saveKey={conflict ? 'conflict.save' : 'form.save'}
        onSave={() => {
          void formRef.current?.submit();
        }}
        onCancel={requestCancel}
      >
        {conflict ? (
          <SaveConflictView
            changedBy={conflict.changedBy}
            changedAt={conflict.changedAt}
            fields={conflict.fields}
            onReapply={reapply}
            onReapplyAll={reapplyAll}
            onSave={() => {
              void formRef.current?.submit();
            }}
          >
            {form}
          </SaveConflictView>
        ) : (
          form
        )}
        {record ? (
          <AuditMeta
            createdBy={record.createdBy}
            createdAt={record.createdAt}
            updatedBy={record.updatedBy}
            updatedAt={record.updatedAt}
            version={record.version}
          />
        ) : null}
      </EntityPage>
      <UnsavedChangesGuard
        open={closing || leaving}
        record={recordLabel}
        onStay={stay}
        onDiscard={discard}
        onSave={() => {
          void saveFromGuard();
        }}
      />
    </>
  );
}
