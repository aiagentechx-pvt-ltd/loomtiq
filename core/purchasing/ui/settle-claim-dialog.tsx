import { useState } from 'react';
import {
  settledWithGoods,
  settledWithoutGoods,
  settleSupplierClaimSchema,
  type SupplierClaimDetail,
} from '@loomtiq/contracts';
import {
  formatPlainDate,
  InlineAlert,
  newCommandId,
  quantityText,
  TextField,
  textOrDash,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages, type translate } from '@loomtiq/ui/shell';
import { ClaimDialogFrame } from './claim-dialog-frame';
import { ClaimReasonField } from './claim-reason-field';
import { NamedSelect } from './named-select';
import { useClaimCommand } from './use-claim-command';
import type { ClaimChangeDialogProps } from './withdraw-claim-dialog';

type SettlementKind = typeof settledWithGoods | typeof settledWithoutGoods;

interface SettlementEntry {
  kind?: SettlementKind;
  goodsReceiptId?: string;
  quantityValue: string;
  reason: string;
}

function settlementOf({ kind, goodsReceiptId, reason }: SettlementEntry) {
  return kind === settledWithGoods ? { kind, goodsReceiptId } : { kind, reason };
}

/** True for a typed quantity that is no amount above zero. An empty field is not wrong yet. */
function isQuantityWrong(typed: string): boolean {
  const { quantity } = settleSupplierClaimSchema.shape;
  return typed.trim() !== '' && !quantity.shape.value.safeParse(typed.trim()).success;
}

type Replacement = SupplierClaimDetail['replacementReceipts'][number];

function replacementText(replacement: Replacement, t: typeof translate): string {
  return t('purchasing.claims.replacement', {
    number: textOrDash(replacement.goodsReceipt.number),
    date:
      replacement.confirmedOn === null
        ? textOrDash(null)
        : formatPlainDate(replacement.confirmedOn),
    available: quantityText(replacement.availableQuantity),
  });
}

/** The goods receipt that brought the goods; without a later one the claim cannot be settled with goods. */
function ReplacementField({
  replacements,
  goodsReceiptId,
  onChange,
}: {
  replacements: readonly Replacement[];
  goodsReceiptId: string | undefined;
  onChange: (goodsReceiptId: string) => void;
}) {
  const t = useMessages();
  if (replacements.length === 0) {
    return <InlineAlert tone="warning" title={t('purchasing.claims.noReplacement')} />;
  }
  return (
    <NamedSelect
      labelKey="purchasing.claims.settle.receipt"
      value={goodsReceiptId}
      placeholder={t('purchasing.claims.settle.chooseReceipt')}
      options={replacements.map((replacement) => ({
        value: replacement.goodsReceipt.id,
        label: replacementText(replacement, t),
      }))}
      onChange={onChange}
    />
  );
}

/** Goods that were too many are never replaced, so such a claim is settled without goods. */
function settlementKindsOf(claim: SupplierClaimDetail): readonly SettlementKind[] {
  return claim.kind === 'excess' ? [settledWithoutGoods] : [settledWithGoods, settledWithoutGoods];
}

function SettlementFields({
  claim,
  entry,
  onChange,
}: {
  claim: SupplierClaimDetail;
  entry: SettlementEntry;
  onChange: (entry: SettlementEntry) => void;
}) {
  const t = useMessages();
  return (
    <>
      <NamedSelect
        labelKey="purchasing.claims.settle.how"
        value={entry.kind}
        placeholder={t('purchasing.claims.settle.chooseHow')}
        options={settlementKindsOf(claim).map((kind) => ({
          value: kind,
          label: t(`purchasing.claims.settle.${kind}`),
        }))}
        onChange={(kind) => onChange({ ...entry, kind })}
      />
      {entry.kind === settledWithGoods ? (
        <ReplacementField
          replacements={claim.replacementReceipts}
          goodsReceiptId={entry.goodsReceiptId}
          onChange={(goodsReceiptId) => onChange({ ...entry, goodsReceiptId })}
        />
      ) : null}
      <TextField
        name="claimQuantity"
        labelKey="purchasing.claims.settle.quantity"
        suffix={unitSymbol(claim.openQuantity.unit)}
        inputMode="decimal"
        value={entry.quantityValue}
        error={
          isQuantityWrong(entry.quantityValue)
            ? t('purchasing.claims.settle.quantityWrong')
            : undefined
        }
        onChange={(quantityValue) => onChange({ ...entry, quantityValue })}
        required
      />
      {entry.kind === settledWithoutGoods ? (
        <ClaimReasonField
          reason={entry.reason}
          onChange={(reason) => onChange({ ...entry, reason })}
        />
      ) : null}
    </>
  );
}

/** Settles some or all of what is open: with the goods of a later goods receipt, or without goods and with a reason. */
export function SettleClaimDialog({ api, claim, onCancel, onChanged }: ClaimChangeDialogProps) {
  const [commandId] = useState(newCommandId);
  const [entry, setEntry] = useState<SettlementEntry>({ quantityValue: '', reason: '' });
  const sending = useClaimCommand({ post: api.settleClaim, onChanged });
  const command =
    settleSupplierClaimSchema.safeParse({
      commandId,
      claimId: claim.id,
      expectedVersion: claim.version,
      quantity: { value: entry.quantityValue.trim(), unit: claim.openQuantity.unit },
      settlement: settlementOf(entry),
    }).data ?? null;
  return (
    <ClaimDialogFrame
      claim={claim}
      titleKey="purchasing.claims.settle.title"
      confirmKey="purchasing.claims.settle"
      sending={sending}
      isComplete={command !== null}
      onConfirm={() => void sending.submit(command)}
      onCancel={onCancel}
      onReload={onChanged}
    >
      <SettlementFields claim={claim} entry={entry} onChange={setEntry} />
    </ClaimDialogFrame>
  );
}
