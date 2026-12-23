import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { PackingListMapping, PackingListPreview } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  FactList,
  FormDialog,
  InlineAlert,
  LookupSelect,
  PlainDateField,
  Select,
  Stack,
  TextField,
  useIntentCommandId,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import {
  canImport,
  mappingFieldLabels,
  needsMappingConfirm,
  packingListDateFormatOptions,
  packingListDecimalOptions,
} from './packing-list-upload-logic';
import { PackingListFileField } from './packing-list-file-field';
import { PackingListPreviewTable } from './packing-list-preview-table';
import { PackingListReplace, type ReplaceReceiptApi } from './packing-list-replace';
import {
  usePackingListUpload,
  type PackingListDraft,
  type PackingListUploadOptions,
} from './use-packing-list-upload';

export interface PackingListUploadProps extends PackingListUploadOptions {
  open: boolean;
  suppliersLoading?: boolean;
  /** Why no supplier can be picked, such as a failed read. */
  suppliersProblem?: ReactNode;
  /** Offers to replace the live receipt a document is on; leave it out when the user may not void. */
  replaceApi?: ReplaceReceiptApi;
  /** Told 'check' while a preview shows and 'upload' once it is cleared. */
  onStage?: (stage: 'upload' | 'check') => void;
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
  draft: PackingListDraft;
  suppliers: readonly SelectOption<string>[];
  suppliersLoading: boolean | undefined;
  fixedSupplierId: string | undefined;
  onDraft: (draft: PackingListDraft) => void;
  onDownload: () => void;
  disabled: boolean;
}) {
  const t = useMessages();
  return (
    <>
      {props.fixedSupplierId !== undefined ? null : (
        <LookupSelect
          labelKey="purchasing.packingListUpload.supplier"
          name="packingListSupplier"
          loading={props.suppliersLoading}
          disabled={props.disabled}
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
        disabled={props.disabled}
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
        disabled={props.disabled}
        labelKey="purchasing.packingListUpload.vehicle"
        optional
        value={props.draft.vehicleRef ?? ''}
        onChange={(vehicleRef) => {
          props.onDraft({ ...props.draft, vehicleRef: vehicleRef === '' ? null : vehicleRef });
        }}
      />
      <div className="lq-actions">
        <Button onClick={props.onDownload} disabled={props.draft.supplierId === ''}>
          {t('purchasing.packingListUpload.downloadTemplate')}
        </Button>
      </div>
    </>
  );
}

/** A `Select` under its visible name. `LookupSelect` would hand back a plain string, not the option's type. */
function NamedSelect<T extends string>(props: {
  labelKey: MessageKey;
  value: T;
  options: readonly SelectOption<T>[];
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const t = useMessages();
  const id = useId();
  return (
    <div className="lq-field">
      <label className="lq-field-label" htmlFor={id}>
        {t(props.labelKey)}
      </label>
      <Select
        id={id}
        aria-label={t(props.labelKey)}
        value={props.value}
        disabled={props.disabled}
        options={props.options}
        onChange={props.onChange}
      />
    </div>
  );
}

function FileFields(props: {
  draft: PackingListDraft;
  file: File | null;
  onDraft: (draft: PackingListDraft) => void;
  onFile: (file: File | null) => void;
  disabled: boolean;
}) {
  return (
    <>
      <PackingListFileField file={props.file} disabled={props.disabled} onFile={props.onFile} />
      <NamedSelect
        labelKey="purchasing.packingListUpload.decimalSeparator"
        value={props.draft.decimalSeparator}
        disabled={props.disabled}
        options={packingListDecimalOptions}
        onChange={(decimalSeparator) => {
          props.onDraft({ ...props.draft, decimalSeparator });
        }}
      />
      <NamedSelect
        labelKey="purchasing.packingListUpload.dateFormat"
        value={props.draft.dateFormat}
        disabled={props.disabled}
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
  onRetry: () => void;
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
        <ErrorState titleKey="purchasing.packingListUpload.previewFailed" onRetry={props.onRetry} />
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

/** What replacing a receipt came to. It takes the focus, because the button that led here is gone. */
function FocusedNotice({ text }: { text: string }) {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => notice.current?.focus(), []);
  return (
    <div ref={notice} tabIndex={-1}>
      <InlineAlert tone="warning" title={text} />
    </div>
  );
}

/** The live receipt the document is already on, and what replacing it came to. */
function ReplaceStep({
  upload,
  api,
}: {
  upload: ReturnType<typeof usePackingListUpload>;
  api: ReplaceReceiptApi | undefined;
}) {
  // Kept here, because `PackingListReplace` unmounts when a preview fails.
  const voidIntent = useIntentCommandId();
  return (
    <>
      {upload.notice === null ? null : <FocusedNotice key={upload.notice} text={upload.notice} />}
      {upload.preview?.liveReceipt ? (
        <PackingListReplace
          key={upload.preview.liveReceipt.id}
          liveReceipt={upload.preview.liveReceipt}
          api={api}
          voidCommandIdFor={voidIntent.commandIdFor}
          onVoided={upload.importInPlaceOf}
          onNotVoided={upload.previewAgain}
        />
      ) : null}
    </>
  );
}

/** Upload dialog: template, preview, optional mapping confirm, then import. */
export function PackingListUpload(props: PackingListUploadProps) {
  const t = useMessages();
  const upload = usePackingListUpload(props);
  const { onStage } = props;
  const showsPreview = upload.preview !== null;
  const importable = canImport(upload.preview) && !upload.importBusy && !upload.previewing;
  useEffect(() => {
    onStage?.(showsPreview ? 'check' : 'upload');
  }, [onStage, showsPreview]);
  return (
    <FormDialog
      open={props.open}
      title={t('purchasing.packingListUpload.title')}
      confirmLabel={t('purchasing.packingListUpload.import')}
      confirmDisabled={!importable}
      busy={upload.importBusy}
      onConfirm={() => {
        void upload.importPreview();
      }}
      onCancel={() => {
        // Closing would hide the answer of an import, or that a receipt was voided for it.
        if (!upload.importBusy) props.onClose();
      }}
    >
      <Stack gap="small">
        {props.suppliersProblem}
        <HeaderFields
          draft={upload.draft}
          suppliers={props.suppliers}
          suppliersLoading={props.suppliersLoading}
          fixedSupplierId={props.fixedSupplierId}
          onDraft={upload.changeDraft}
          disabled={upload.importBusy}
          onDownload={() => {
            void upload.downloadTemplate();
          }}
        />
        <FileFields
          draft={upload.draft}
          file={upload.file}
          onDraft={upload.changeDraft}
          disabled={upload.importBusy}
          onFile={upload.chooseFile}
        />
        <ReplaceStep upload={upload} api={importable ? props.replaceApi : undefined} />
        <PreviewBody
          preview={upload.preview}
          failure={upload.failure}
          file={upload.file}
          mappingBusy={upload.mappingBusy}
          onConfirmMapping={() => {
            void upload.confirmMapping();
          }}
          onRetry={() => upload.changeDraft(upload.draft)}
        />
      </Stack>
    </FormDialog>
  );
}
