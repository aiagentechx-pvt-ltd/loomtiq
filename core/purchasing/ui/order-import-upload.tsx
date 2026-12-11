import { useId, useRef, useState, type ChangeEvent } from 'react';
import type { OrderImportCommitResult, PurchaseOrderImportPreview } from '@loomtiq/contracts';
import {
  Button,
  downloadFile,
  EmptyState,
  ErrorState,
  FormDialog,
  InlineAlert,
  Select,
  TextField,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { OrderImportPreviewTable } from './order-import-preview-table';
import {
  canCommitOrderImport,
  canPreviewOrderImport,
  emptyOrderImportDraft,
  fileFormatOf,
  orderImportRequestOf,
  packingListDateFormatOptions,
  packingListDecimalOptions,
} from './order-import-upload-logic';
import type { PurchasingOrderImportApi } from './purchasing-read-api';

export interface OrderImportUploadProps {
  api: PurchasingOrderImportApi;
  open: boolean;
  onClose: () => void;
  onImported: (result: OrderImportCommitResult) => void;
}

type Draft = ReturnType<typeof emptyOrderImportDraft>;

const commitOutcomeKeys = {
  created: 'purchasing.orderImport.commitOutcome.created',
  replayed: 'purchasing.orderImport.commitOutcome.replayed',
  refused: 'purchasing.orderImport.commitOutcome.refused',
} as const satisfies Record<OrderImportCommitResult['orders'][number]['outcome'], MessageKey>;

function FileFields(props: {
  draft: Draft;
  file: File | null;
  fileInputId: string;
  onDraft: (draft: Draft) => void;
  onFile: (file: File | null) => void;
  onDownload: () => void;
}) {
  const t = useMessages();
  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null;
    event.target.value = '';
    props.onFile(next);
  }
  return (
    <>
      <TextField
        name="orderImportSource"
        labelKey="purchasing.orderImport.sourceSystem"
        required
        value={props.draft.sourceSystemKey}
        onChange={(sourceSystemKey) => {
          props.onDraft({ ...props.draft, sourceSystemKey });
        }}
      />
      <Button onClick={props.onDownload}>{t('purchasing.orderImport.downloadTemplate')}</Button>
      <div className="lq-field">
        <label className="lq-field-label" htmlFor={props.fileInputId}>
          {t('purchasing.orderImport.file')}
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
        aria-label={t('purchasing.orderImport.decimalSeparator')}
        value={props.draft.decimalSeparator}
        options={packingListDecimalOptions}
        onChange={(decimalSeparator) => {
          props.onDraft({ ...props.draft, decimalSeparator });
        }}
      />
      <Select
        aria-label={t('purchasing.orderImport.dateFormat')}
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
  preview: PurchaseOrderImportPreview | null;
  failure: string | null;
  file: File | null;
}) {
  return (
    <>
      {props.failure ? <InlineAlert tone="error" title={props.failure} /> : null}
      {props.failure === null && props.preview === null && props.file === null ? (
        <EmptyState kind="nothing-yet" titleKey="purchasing.orderImport.empty" />
      ) : null}
      {props.failure !== null && props.preview === null && props.file !== null ? (
        <ErrorState titleKey="purchasing.orderImport.previewFailed" />
      ) : null}
      {props.preview !== null ? <OrderImportPreviewTable preview={props.preview} /> : null}
    </>
  );
}

/** Opens the upload dialog and shows each order's commit outcome. */
export function OrderImportChrome(props: {
  api: PurchasingOrderImportApi;
  onImported: () => void;
}) {
  const t = useMessages();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [imported, setImported] = useState<OrderImportCommitResult | null>(null);
  return (
    <>
      <Button onClick={() => setUploadOpen(true)}>{t('purchasing.orderImport.open')}</Button>
      {imported ? (
        <InlineAlert
          tone="success"
          title={t('purchasing.orderImport.imported', {
            summary: imported.orders
              .map((order) => `${order.orderNumber}: ${t(commitOutcomeKeys[order.outcome])}`)
              .join('; '),
          })}
        />
      ) : null}
      {uploadOpen ? (
        <OrderImportUpload
          api={props.api}
          open={uploadOpen}
          onClose={() => setUploadOpen(false)}
          onImported={(result) => {
            setImported(result);
            props.onImported();
          }}
        />
      ) : null}
    </>
  );
}

async function runPreview(
  api: PurchasingOrderImportApi,
  draft: Draft,
  file: File,
): Promise<{ preview: PurchaseOrderImportPreview | null; failure: string | null }> {
  const format = fileFormatOf(file.name);
  if (format === null) return { preview: null, failure: null };
  const outcome = await api.previewOrderImport({
    request: orderImportRequestOf(draft, format),
    file,
  });
  if (!outcome.ok) return { preview: null, failure: outcome.failure.message };
  return { preview: outcome.preview, failure: null };
}

async function downloadTemplateBytes(
  api: PurchasingOrderImportApi,
): Promise<{ failure: string | null }> {
  const outcome = await api.orderImportTemplate();
  if (!outcome.ok) return { failure: outcome.failure.message };
  downloadFile({
    fileName: 'purchase-order-import-template.xlsx',
    blob: new Blob([outcome.bytes]),
  });
  return { failure: null };
}

async function commitPreview(args: {
  api: PurchasingOrderImportApi;
  draft: Draft;
  file: File;
}): Promise<{ result: OrderImportCommitResult } | { failure: string }> {
  const format = fileFormatOf(args.file.name);
  if (format === null) return { failure: 'The file format is not supported.' };
  const outcome = await args.api.commitOrderImport({
    request: orderImportRequestOf(args.draft, format),
    file: args.file,
  });
  if (!outcome.ok) return { failure: outcome.failure.message };
  return { result: outcome.result };
}

function useOrderImportUpload(props: OrderImportUploadProps) {
  const [draft, setDraft] = useState<Draft>(emptyOrderImportDraft);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PurchaseOrderImportPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draftRef = useRef(draft);
  const fileRef = useRef(file);
  const requestSeq = useRef(0);
  draftRef.current = draft;
  fileRef.current = file;

  async function refreshPreview(nextDraft: Draft, nextFile: File) {
    if (!canPreviewOrderImport(nextDraft, nextFile)) {
      setPreview(null);
      setFailure(null);
      return;
    }
    const seq = ++requestSeq.current;
    const loaded = await runPreview(props.api, nextDraft, nextFile);
    if (seq !== requestSeq.current) return;
    setPreview(loaded.preview);
    setFailure(loaded.failure);
  }

  async function commit() {
    if (file === null || preview === null) return;
    setBusy(true);
    const outcome = await commitPreview({ api: props.api, draft, file });
    setBusy(false);
    if ('failure' in outcome) {
      setFailure(outcome.failure);
      return;
    }
    props.onImported(outcome.result);
    props.onClose();
  }

  return {
    draft,
    file,
    preview,
    failure,
    busy,
    commit,
    applyDraft(next: Draft) {
      setDraft(next);
      if (fileRef.current !== null) void refreshPreview(next, fileRef.current);
    },
    async downloadTemplate() {
      const outcome = await downloadTemplateBytes(props.api);
      if (outcome.failure !== null) setFailure(outcome.failure);
    },
    onFileChosen(next: File | null) {
      setFile(next);
      if (next === null) {
        setPreview(null);
        setFailure(null);
      } else void refreshPreview(draftRef.current, next);
    },
  };
}

/** Upload dialog: template, source system, preview of rows and orders, then commit. */
export function OrderImportUpload(props: OrderImportUploadProps) {
  const t = useMessages();
  const fileInputId = useId();
  const upload = useOrderImportUpload(props);
  return (
    <FormDialog
      open={props.open}
      title={t('purchasing.orderImport.title')}
      confirmLabel={t('purchasing.orderImport.commit')}
      confirmDisabled={!canCommitOrderImport(upload.preview) || upload.busy}
      busy={upload.busy}
      onConfirm={() => {
        void upload.commit();
      }}
      onCancel={props.onClose}
    >
      <FileFields
        draft={upload.draft}
        file={upload.file}
        fileInputId={fileInputId}
        onDraft={upload.applyDraft}
        onFile={upload.onFileChosen}
        onDownload={() => {
          void upload.downloadTemplate();
        }}
      />
      <PreviewBody preview={upload.preview} failure={upload.failure} file={upload.file} />
    </FormDialog>
  );
}
