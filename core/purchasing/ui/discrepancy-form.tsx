import { useState } from 'react';
import {
  discrepancyDispositions,
  discrepancyKinds,
  purchasingLimits,
  purchasingMessages,
  quantitySchema,
  unpostedDiscrepancyKinds,
  type GoodsReceiptLine,
  type Quantity,
} from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { FormDialog, Select, TextField } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { PhotoPicker, usePhotoList } from './photo-picker';
import type { PhotoUploadResult } from './purchasing-read-api';

type DiscrepancyKind = (typeof discrepancyKinds)[number];
type DiscrepancyDisposition = (typeof discrepancyDispositions)[number];

export interface DiscrepancyDraft {
  kind: DiscrepancyKind;
  quantity: Quantity;
  reasonCode: string;
  /** A saved line can hold a decision this form does not offer. */
  disposition: GoodsReceiptLine['discrepancies'][number]['disposition'];
  note: string | null;
  photoFileIds: string[];
}

export interface DiscrepancyFormProps {
  open: boolean;
  unit: string;
  reasonOptions: readonly { code: string; label: string }[];
  uploadPhoto: (file: File) => Promise<PhotoUploadResult>;
  /** How many photos this discrepancy may still take, after the receipt's other photos. */
  photoLimit: number;
  /** Why this entry cannot be added to the line, or null. */
  refusalOf: (discrepancy: DiscrepancyDraft) => string | null;
  onAdd: (discrepancy: DiscrepancyDraft) => void;
  onCancel: () => void;
}

const kinds = discrepancyKinds.map((kind) => kind);
const dispositions = discrepancyDispositions.map((disposition) => disposition);

function KindAndQuantity(props: {
  kind: DiscrepancyKind;
  quantityValue: string;
  onKind: (kind: DiscrepancyKind) => void;
  onQuantity: (quantityValue: string) => void;
}) {
  const t = useMessages();
  return (
    <>
      <Select
        aria-label={t('purchasing.receiving.discrepancy.kind')}
        value={props.kind}
        options={kinds.map((value) => ({
          value,
          label: t(`purchasing.receiving.kind.${value}` as MessageKey),
        }))}
        onChange={props.onKind}
      />
      <TextField
        name="discrepancyQuantity"
        labelKey="purchasing.receiving.discrepancy.quantity"
        value={props.quantityValue}
        onChange={props.onQuantity}
        required
      />
    </>
  );
}

function ReasonDispositionNote(props: {
  reasonCode: string;
  disposition: DiscrepancyDisposition;
  note: string;
  reasonOptions: readonly { code: string; label: string }[];
  onReason: (reasonCode: string) => void;
  onDisposition: (disposition: DiscrepancyDisposition) => void;
  onNote: (note: string) => void;
}) {
  const t = useMessages();
  return (
    <>
      <Select
        aria-label={t('purchasing.receiving.discrepancy.reason')}
        value={props.reasonCode}
        options={props.reasonOptions.map((reason) => ({
          value: reason.code,
          label: reason.label,
        }))}
        onChange={props.onReason}
      />
      <Select
        aria-label={t('purchasing.receiving.discrepancy.disposition')}
        value={props.disposition}
        options={dispositions.map((value) => ({
          value,
          label: t(`purchasing.receiving.disposition.${value}` as MessageKey),
        }))}
        onChange={props.onDisposition}
      />
      <TextField
        name="discrepancyNote"
        labelKey="purchasing.receiving.discrepancy.note"
        value={props.note}
        onChange={props.onNote}
        optional
        multiline
      />
    </>
  );
}

function validateDiscrepancy(args: {
  kind: DiscrepancyKind;
  disposition: DiscrepancyDisposition;
  quantityValue: string;
  reasonCode: string;
  note: string;
  unit: string;
  photoFileIds: string[];
  t: ReturnType<typeof useMessages>;
}): DiscrepancyDraft | { error: string } {
  if (
    args.disposition === 'accept' &&
    unpostedDiscrepancyKinds.some((unposted) => unposted === args.kind)
  ) {
    return { error: purchasingMessages.unpostedCannotBeAccepted };
  }
  if (args.quantityValue.trim() === '' || args.reasonCode === '') {
    return { error: purchasingMessages.reasonRequired };
  }
  const quantity = { value: args.quantityValue.trim(), unit: args.unit };
  // The page adds up what is recorded at once, before any save, so it can only take an exact number.
  // Nothing is not a discrepancy, and the server refuses it.
  if (!quantitySchema.safeParse(quantity).success || parseDecimal(quantity.value).isZero()) {
    const { value } = quantity;
    return { error: args.t('purchasing.receiving.discrepancy.quantityInvalid', { value }) };
  }
  return {
    kind: args.kind,
    quantity,
    reasonCode: args.reasonCode,
    disposition: args.disposition,
    note: args.note.trim() === '' ? null : args.note.trim(),
    photoFileIds: args.photoFileIds,
  };
}

function useDiscrepancyDraft(
  reasonOptions: readonly { code: string; label: string }[],
  photos: ReturnType<typeof usePhotoList>,
) {
  const [kind, setKind] = useState<DiscrepancyKind>('short');
  const [disposition, setDisposition] = useState<DiscrepancyDisposition>('claim');
  const [reasonCode, setReasonCode] = useState(reasonOptions[0]?.code ?? '');
  const [quantityValue, setQuantityValue] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  return {
    kind,
    setKind,
    disposition,
    setDisposition,
    reasonCode,
    setReasonCode,
    quantityValue,
    setQuantityValue,
    note,
    setNote,
    error,
    setError,
    photos,
  };
}

/** Small form to record one discrepancy against a receiving line. */
export function DiscrepancyForm({
  open,
  unit,
  reasonOptions,
  uploadPhoto,
  photoLimit,
  refusalOf,
  onAdd,
  onCancel,
}: DiscrepancyFormProps) {
  const t = useMessages();
  const photos = usePhotoList(uploadPhoto, photoLimit);
  const draft = useDiscrepancyDraft(reasonOptions, photos);
  return (
    <FormDialog
      open={open}
      title={t('purchasing.receiving.discrepancy.title')}
      confirmLabel={t('purchasing.receiving.discrepancy.add')}
      onConfirm={() => {
        const entry = { ...draft, unit, photoFileIds: photos.fileIds, t };
        const result = validateDiscrepancy(entry);
        if ('error' in result) {
          draft.setError(result.error);
          return;
        }
        const refusal = refusalOf(result);
        draft.setError(refusal);
        if (refusal === null) onAdd(result);
      }}
      confirmDisabled={photos.uploading}
      onCancel={onCancel}
    >
      {draft.error ? <p role="alert">{draft.error}</p> : null}
      <KindAndQuantity
        kind={draft.kind}
        quantityValue={draft.quantityValue}
        onKind={draft.setKind}
        onQuantity={draft.setQuantityValue}
      />
      <ReasonDispositionNote
        reasonCode={draft.reasonCode}
        disposition={draft.disposition}
        note={draft.note}
        reasonOptions={reasonOptions}
        onReason={draft.setReasonCode}
        onDisposition={draft.setDisposition}
        onNote={draft.setNote}
      />
      <PhotoPicker
        label={t('purchasing.receiving.photos.discrepancyLabel')}
        list={photos}
        limitMessage={t('purchasing.receiving.photos.discrepancyLimit', {
          max: purchasingLimits.photosPerDiscrepancyMax,
          receiptMax: purchasingLimits.photosPerReceiptMax,
        })}
      />
    </FormDialog>
  );
}
