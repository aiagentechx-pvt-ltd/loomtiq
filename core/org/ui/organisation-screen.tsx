import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import {
  createOrganisationSchema,
  organisationSchema,
  updateOrganisationSchema,
  type CreateOrganisationInput,
  type OrganisationData,
  type UpdateOrganisationInput,
} from '@loomtiq/contracts';
import {
  AuditMeta,
  Button,
  diffConflict,
  EmptyState,
  EntityForm,
  ErrorState,
  FormCard,
  LoadingState,
  ReadOnlyField,
  SaveConflictView,
  StatusToast,
  UnsavedChangesGuard,
  type ActionGrant,
  type ChangedMark,
  type ConflictFieldView,
  type EntityFormHandle,
  type FormField,
  type WriteFailure,
} from '@loomtiq/ui/form';
import { translate, useMessages } from '@loomtiq/ui/shell';
import type { OrganisationApi } from './organisation-api';

const CREATE_FIELDS = [
  {
    name: 'code',
    labelKey: 'organisation.field.code',
    required: true,
    hintKey: 'organisation.code.hint',
  },
  { name: 'name', labelKey: 'organisation.field.name', required: true },
] as const satisfies readonly FormField[];

const EDIT_FIELDS = [
  { name: 'name', labelKey: 'organisation.field.name', required: true },
] as const satisfies readonly FormField[];

const DIFF_FIELDS = [{ name: 'name', label: translate('organisation.field.name') }] as const;

export interface OrganisationScreenProps {
  api: OrganisationApi;
  grants: readonly ActionGrant[];
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: (record: OrganisationData) => void;
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
  /**
   * Where Save and Cancel render. A host passes its page-header slot. Without it they sit above
   * the card.
   */
  ActionsSlot?: ComponentType<{ children: ReactNode }>;
}

function InlineActions({ children }: { children: ReactNode }) {
  return <div className="lq-page-actions">{children}</div>;
}

interface OrganisationConflict {
  changedBy: string;
  changedAt: string;
  fields: ConflictFieldView[];
}

function holds(grants: readonly ActionGrant[], action: string): boolean {
  return grants.some(
    (grant) =>
      grant.module === 'master-data' &&
      grant.menu === 'organisation' &&
      grant.actions.includes(action),
  );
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

export function OrganisationScreen({
  api,
  grants,
  onDirtyChange,
  onSaved,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
  ActionsSlot = InlineActions,
}: OrganisationScreenProps) {
  const t = useMessages();
  const canSave = holds(grants, 'save');
  const canEdit = holds(grants, 'edit');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [record, setRecord] = useState<OrganisationData | null>(null);
  const [conflict, setConflict] = useState<OrganisationConflict | null>(null);
  const [failure, setFailure] = useState<WriteFailure | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [closing, setClosing] = useState(false);
  // Counts saves while the notice is up, so a second save shows it afresh.
  const [savedNotice, setSavedNotice] = useState(0);
  const [generation, setGeneration] = useState(0);
  const baseline = useRef<OrganisationData | null>(null);
  const formRef = useRef<EntityFormHandle>(null);
  const recordRef = useRef(record);
  const onDirtyRef = useRef(onDirtyChange);
  const onSavedRef = useRef(onSaved);
  recordRef.current = record;
  onDirtyRef.current = onDirtyChange;
  onSavedRef.current = onSaved;

  async function load() {
    setLoading(true);
    setLoadError(false);
    const result = await Promise.resolve(api.load());
    if (!result.ok) {
      setLoadError(true);
      setLoading(false);
      return;
    }
    baseline.current = result.data;
    setRecord(result.data);
    setConflict(null);
    setFailure(null);
    setFormDirty(false);
    setGeneration((value) => value + 1);
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await Promise.resolve(api.load());
      if (cancelled) {
        return;
      }
      if (!result.ok) {
        setLoadError(true);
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
  }, [api]);

  const dirty = formDirty || conflict !== null;
  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);

  const readOnly = record ? !canEdit : !canSave;
  const recordLabel = record?.name ?? t('organisation.title');

  async function save(values: { code?: string; name: string }): Promise<boolean> {
    if (readOnly) {
      return false;
    }
    const current = recordRef.current;
    const result = await Promise.resolve(
      current
        ? api.update({ name: values.name, version: current.version })
        : api.create({ code: values.code ?? '', name: values.name }),
    );
    if (result.ok) {
      baseline.current = result.data;
      setRecord(result.data);
      setConflict(null);
      setFailure(null);
      setFormDirty(false);
      onDirtyRef.current?.(false);
      setGeneration((value) => value + 1);
      setSavedNotice((count) => count + 1);
      onSavedRef.current?.(result.data);
      return true;
    }
    const body = result.failure;
    const server =
      body.code === 'WRITE-003' && body.conflict
        ? organisationSchema.safeParse(body.conflict.server)
        : null;
    if (body.code === 'WRITE-003' && body.conflict && server?.success && current) {
      const loaded = baseline.current ?? current;
      const fields = diffConflict({
        loaded: { name: loaded.name },
        draft: { name: values.name },
        server: { name: server.data.name },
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
    setFailure(null);
    setGeneration((value) => value + 1);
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
    setGeneration((value) => value + 1);
    onDirtyRef.current?.(false);
    if (wasLeaving) {
      onLeavingLeave?.();
    }
  }

  async function saveFromGuard() {
    const ok = await formRef.current?.submit();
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
    return (
      <ErrorState
        titleKey="list.error.load"
        titleVars={{ Entity: t('organisation.title') }}
        onRetry={() => {
          void load();
        }}
      />
    );
  }

  const formKey = `${record?.id ?? 'new'}:${record?.version ?? 0}:${generation}`;
  const marks = conflict ? changedMarks(conflict.fields) : undefined;
  const form = record ? (
    <EntityForm<UpdateOrganisationInput>
      key={formKey}
      id="organisation-form"
      schema={updateOrganisationSchema}
      defaultValues={{ name: record.name, version: record.version }}
      fields={EDIT_FIELDS}
      legend={false}
      hideActions
      failure={failure}
      changed={marks}
      formRef={formRef}
      onDirtyChange={setFormDirty}
      onSubmit={save}
    />
  ) : (
    <EntityForm<CreateOrganisationInput>
      key={formKey}
      id="organisation-form"
      schema={createOrganisationSchema}
      defaultValues={{ code: '', name: '' }}
      fields={CREATE_FIELDS}
      legend={false}
      hideActions
      failure={failure}
      formRef={formRef}
      onDirtyChange={setFormDirty}
      onSubmit={save}
    />
  );

  const showActions = !readOnly && conflict === null;
  const body =
    !record && readOnly ? (
      <FormCard>
        <EmptyState kind="nothing-yet" titleKey="organisation.empty" />
      </FormCard>
    ) : (
      <FormCard>
        {record ? (
          <ReadOnlyField
            labelKey="organisation.field.code"
            value={record.code}
            locked={!readOnly}
          />
        ) : null}
        {record && readOnly ? (
          <ReadOnlyField labelKey="organisation.field.name" value={record.name} />
        ) : conflict ? (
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
            compact
            createdBy={record.createdBy}
            createdAt={record.createdAt}
            updatedBy={record.updatedBy}
            updatedAt={record.updatedAt}
            version={record.version}
          />
        ) : null}
      </FormCard>
    );

  return (
    <>
      {showActions ? (
        <ActionsSlot>
          <Button onClick={requestCancel}>{t('form.cancel')}</Button>
          <Button
            primary
            onClick={() => {
              void formRef.current?.submit();
            }}
          >
            {t('form.save')}
          </Button>
        </ActionsSlot>
      ) : null}
      {body}
      <StatusToast key={savedNotice} open={savedNotice > 0} onClose={() => setSavedNotice(0)}>
        {t('organisation.saved')}
      </StatusToast>
      <UnsavedChangesGuard
        open={closing || leaving}
        record={recordLabel}
        detail={record ? t('organisation.guard.detail', { code: record.code }) : undefined}
        onStay={stay}
        onDiscard={discard}
        onSave={() => {
          void saveFromGuard();
        }}
      />
    </>
  );
}
