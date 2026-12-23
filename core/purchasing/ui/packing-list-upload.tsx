import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import type {
  PackingListCommitResult,
  PackingListMapping,
  PackingListPreview,
} from '@loomtiq/contracts';
import {
  Button,
  downloadFile,
  EmptyState,
  ErrorState,
  FactList,
  FormDialog,
  InlineAlert,
  LookupSelect,
  PlainDateField,
  Select,
  TextField,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import {
  canImport,
  canPreview,
  emptyPackingListDraft,
  fileFormatOf,
  mappingFieldLabels,
  needsMappingConfirm,
  packingListDateFormatOptions,
  packingListDecimalOptions,
  packingListRequestOf,
} from './packing-list-upload-logic';
import { PackingListPreviewTable } from './packing-list-preview-table';
import type { PurchasingPackingListApi } from './purchasing-read-api';

export interface PackingListUploadProps {
  api: PurchasingPackingListApi;
  suppliers: readonly SelectOption<string>[];
  /** The one supplier this screen acts for: the picker is hidden and this id is sent. */
  fixedSupplierId?: string;
  open: boolean;
  onClose: () => void;
  onImported: (result: PackingListCommitResult) => void;
  /** Told 'check' while a preview shows and 'upload' once it is cleared. */
  onStage?: (stage: 'upload' | 'check') => void;
}

type Draft = ReturnType<typeof emptyPackingListDraft>;

async function runPreview(
  api: PurchasingPackingListApi,
  draft: Draft,
  file: File,
): Promise<{ preview: PackingListPreview | null; failure: string | null }> {
  const format = fileFormatOf(file.name);
  if (format === null) {
    return { preview: null, failure: null };
  }
  const outcome = await api.previewPackingList({
    request: packingListRequestOf(draft, format),
    file,
  });
  if (!outcome.ok) {
    return { preview: null, failure: outcome.failure.message };
  }
  return { preview: outcome.preview, failure: null };
}

function MappingStep(props: { mapping: PackingListMapping; busy: boolean; onConfirm: () => void }) {
  const t = useMessages();
  const fields = mappingFieldLabels(props.mapping);
  return (
    <section aria-label={t('purchasing.packingListUpload.mapping')}>
      <p>{t('purchasing.packingListUpload.mappingHint')}</p>
      <ul>
        {fields.map((entry) => (
          <li key={entry.field}>
            {entry.label}: {entry.header}
          </li>
        ))}
      </ul>
      <Button primary busy={props.busy} onClick={props.onConfirm}>
        {t('purchasing.packingListUpload.confirmMapping')}
      </Button>
    </section>
  );
}

function HeaderFields(props: {
  draft: Draft;
  suppliers: readonly SelectOption<string>[];
  fixedSupplierId: string | undefined;
  onDraft: (draft: Draft) => void;
  onDownload: () => void;
}) {
  const t = useMessages();
  return (
    <>
      {props.fixedSupplierId !== undefined ? null : (
        <LookupSelect
          labelKey="purchasing.packingListUpload.supplier"
          name="packingListSupplier"
          required
          filter
          value={props.draft.supplierId}
          options={[...props.suppliers]}
          onChange={(supplierId) => {
            props.onDraft({ ...props.draft, supplierId });
          }}
        />
      )}
      <PlainDateField
        name="packingListArrival"
        labelKey="purchasing.packingListUpload.arrival"
        required
        value={props.draft.expectedArrivalDate}
        onChange={(expectedArrivalDate) => {
          props.onDraft({
            ...props.draft,
            expectedArrivalDate: expectedArrivalDate ?? '',
          });
        }}
      />
      <TextField
        name="packingListVehicle"
        labelKey="purchasing.packingListUpload.vehicle"
        optional
        value={props.draft.vehicleRef ?? ''}
        onChange={(vehicleRef) => {
          props.onDraft({ ...props.draft, vehicleRef: vehicleRef === '' ? null : vehicleRef });
        }}
      />
      <Button onClick={props.onDownload} disabled={props.draft.supplierId === ''}>
        {t('purchasing.packingListUpload.downloadTemplate')}
      </Button>
    </>
  );
}

function FileFields(props: {
  draft: Draft;
  file: File | null;
  fileInputId: string;
  onDraft: (draft: Draft) => void;
  onFile: (file: File | null) => void;
}) {
  const t = useMessages();
  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null;
    event.target.value = '';
    props.onFile(next);
  }
  return (
    <>
      <div className="lq-field">
        <label className="lq-field-label" htmlFor={props.fileInputId}>
          {t('purchasing.packingListUpload.file')}
        </label>
        <input
          id={props.fileInputId}
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={chooseFile}
        />
        {props.file ? <p>{props.file.name}</p> : null}
      </div>
      <Select
        aria-label={t('purchasing.packingListUpload.decimalSeparator')}
        value={props.draft.decimalSeparator}
        options={packingListDecimalOptions}
        onChange={(decimalSeparator) => {
          props.onDraft({ ...props.draft, decimalSeparator });
        }}
      />
      <Select
        aria-label={t('purchasing.packingListUpload.dateFormat')}
        value={props.draft.dateFormat}
        options={packingListDateFormatOptions}
        onChange={(dateFormat) => {
          props.onDraft({ ...props.draft, dateFormat });
        }}
      />
    </>
  );
}

function PreviewBody(props: {
  preview: PackingListPreview | null;
  failure: string | null;
  file: File | null;
  mappingBusy: boolean;
  onConfirmMapping: () => void;
}) {
  const t = useMessages();
  return (
    <>
      {props.preview?.supplierDocumentNumber ? (
        <FactList
          entries={[
            {
              key: 'document',
              label: t('purchasing.packingListUpload.documentNumber'),
              value: props.preview.supplierDocumentNumber,
            },
          ]}
        />
      ) : null}
      {props.failure ? <InlineAlert tone="error" title={props.failure} /> : null}
      {props.failure === null && props.preview === null && props.file === null ? (
        <EmptyState kind="nothing-yet" titleKey="purchasing.packingListUpload.empty" />
      ) : null}
      {props.failure !== null && props.preview === null && props.file !== null ? (
        <ErrorState titleKey="purchasing.packingListUpload.previewFailed" />
      ) : null}
      {needsMappingConfirm(props.preview) && props.preview?.suggestedMapping ? (
        <MappingStep
          mapping={props.preview.suggestedMapping}
          busy={props.mappingBusy}
          onConfirm={props.onConfirmMapping}
        />
      ) : null}
      {props.preview !== null ? <PackingListPreviewTable preview={props.preview} /> : null}
    </>
  );
}

async function downloadTemplateBytes(
  api: PurchasingPackingListApi,
  supplierId: string,
): Promise<{ failure: string | null }> {
  if (supplierId === '') return { failure: null };
  const outcome = await api.packingListTemplate({ supplierId });
  if (!outcome.ok) return { failure: outcome.failure.message };
  downloadFile({
    fileName: 'packing-list-template.xlsx',
    blob: new Blob([outcome.bytes]),
  });
  return { failure: null };
}

async function commitPreview(args: {
  api: PurchasingPackingListApi;
  draft: Draft;
  file: File;
  preview: PackingListPreview;
}): Promise<{ result: PackingListCommitResult } | { failure: string }> {
  if (args.preview.commandId === null) {
    return { failure: 'The preview has no command id.' };
  }
  const format = fileFormatOf(args.file.name);
  if (format === null) return { failure: 'The file format is not supported.' };
  const outcome = await args.api.commitPackingList({
    request: {
      ...packingListRequestOf(args.draft, format),
      commandId: args.preview.commandId,
    },
    file: args.file,
  });
  if (!outcome.ok) return { failure: refusalSentence(outcome.failure) };
  return { result: outcome.result };
}

function useUploadState(suppliers: readonly SelectOption<string>[], fixedSupplierId?: string) {
  const [draft, setDraft] = useState<Draft>(() =>
    emptyPackingListDraft(fixedSupplierId ?? suppliers[0]?.value ?? ''),
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PackingListPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [mappingBusy, setMappingBusy] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const fileRef = useRef(file);
  fileRef.current = file;
  const previewGeneration = useRef(0);
  return {
    draft,
    setDraft,
    file,
    setFile,
    preview,
    setPreview,
    failure,
    setFailure,
    importBusy,
    setImportBusy,
    mappingBusy,
    setMappingBusy,
    draftRef,
    fileRef,
    previewGeneration,
  };
}

function usePackingListUpload(props: PackingListUploadProps) {
  const state = useUploadState(props.suppliers, props.fixedSupplierId);

  async function previewFile(nextDraft: Draft, nextFile: File) {
    if (!canPreview(nextDraft, nextFile)) {
      state.setPreview(null);
      state.setFailure(null);
      return;
    }
    const generation = state.previewGeneration.current + 1;
    state.previewGeneration.current = generation;
    const result = await runPreview(props.api, nextDraft, nextFile);
    if (generation !== state.previewGeneration.current) return;
    state.setPreview(result.preview);
    state.setFailure(result.failure);
  }

  return {
    ...state,
    previewFile,
    async downloadTemplate() {
      const outcome = await downloadTemplateBytes(props.api, state.draft.supplierId);
      if (outcome.failure !== null) state.setFailure(outcome.failure);
    },
    async confirmMapping() {
      if (state.file === null || state.preview?.suggestedMapping == null) return;
      const next = { ...state.draft, mapping: state.preview.suggestedMapping };
      state.setDraft(next);
      state.setMappingBusy(true);
      await previewFile(next, state.file);
      state.setMappingBusy(false);
    },
    async importPreview() {
      if (state.file === null || state.preview === null) return;
      state.setImportBusy(true);
      const outcome = await commitPreview({
        api: props.api,
        draft: state.draft,
        file: state.file,
        preview: state.preview,
      });
      state.setImportBusy(false);
      if ('failure' in outcome) {
        state.setFailure(outcome.failure);
        return;
      }
      props.onImported(outcome.result);
      props.onClose();
    },
    chooseFile(next: File | null) {
      state.setFile(next);
      if (next !== null) void previewFile(state.draftRef.current, next);
      else {
        state.setPreview(null);
        state.setFailure(null);
      }
    },
  };
}

/** Upload dialog: template, preview, optional mapping confirm, then import. */
export function PackingListUpload(props: PackingListUploadProps) {
  const t = useMessages();
  const fileInputId = useId();
  const upload = usePackingListUpload(props);
  const { onStage } = props;
  const showsPreview = upload.preview !== null;
  useEffect(() => {
    onStage?.(showsPreview ? 'check' : 'upload');
  }, [onStage, showsPreview]);
  return (
    <FormDialog
      open={props.open}
      title={t('purchasing.packingListUpload.title')}
      confirmLabel={t('purchasing.packingListUpload.import')}
      confirmDisabled={!canImport(upload.preview) || upload.importBusy}
      busy={upload.importBusy}
      onConfirm={() => {
        void upload.importPreview();
      }}
      onCancel={props.onClose}
    >
      <HeaderFields
        draft={upload.draft}
        suppliers={props.suppliers}
        fixedSupplierId={props.fixedSupplierId}
        onDraft={(next) => {
          upload.setDraft(next);
          const currentFile = upload.fileRef.current;
          if (currentFile !== null) void upload.previewFile(next, currentFile);
        }}
        onDownload={() => {
          void upload.downloadTemplate();
        }}
      />
      <FileFields
        draft={upload.draft}
        file={upload.file}
        fileInputId={fileInputId}
        onDraft={(next) => {
          upload.setDraft(next);
          const currentFile = upload.fileRef.current;
          if (currentFile !== null) void upload.previewFile(next, currentFile);
        }}
        onFile={upload.chooseFile}
      />
      <PreviewBody
        preview={upload.preview}
        failure={upload.failure}
        file={upload.file}
        mappingBusy={upload.mappingBusy}
        onConfirmMapping={() => {
          void upload.confirmMapping();
        }}
      />
    </FormDialog>
  );
}
