import { useCallback } from 'react';
import { FormSection, RecordHistory } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { DocumentHistoryApi, DocumentHistoryTarget } from './document-history-api';

/** The fields purchasing audits on an order, an expected receipt and a goods receipt. */
const fieldLabelKeys = {
  supplier_id: 'purchasing.history.field.supplier_id',
  order_date: 'purchasing.history.field.order_date',
  expected_arrival_date: 'purchasing.history.field.expected_arrival_date',
  business_date: 'purchasing.history.field.business_date',
  confirmed_on: 'purchasing.history.field.confirmed_on',
  status: 'purchasing.history.field.status',
  line_count: 'purchasing.history.field.line_count',
  note: 'purchasing.history.field.note',
  removed_discrepancies: 'purchasing.history.field.removed_discrepancies',
  number: 'purchasing.history.field.number',
  reason: 'purchasing.history.field.reason',
  movement_id: 'purchasing.history.field.movement_id',
  source_system_key: 'purchasing.history.field.source_system_key',
  source_external_id: 'purchasing.history.field.source_external_id',
} as const satisfies Record<string, MessageKey>;

const sectionTitleKeys = {
  purchaseOrder: 'purchasing.history.purchaseOrder',
  expectedReceipt: 'purchasing.history.expectedReceipt',
  goodsReceipt: 'purchasing.history.goodsReceipt',
} as const satisfies Record<DocumentHistoryTarget['kind'], MessageKey>;

function isAuditedField(fieldName: string): fieldName is keyof typeof fieldLabelKeys {
  return Object.hasOwn(fieldLabelKeys, fieldName);
}

/** One document's changes. A field purchasing does not audit shows its stored name. */
export function DocumentHistorySection({
  api,
  target,
}: {
  api: DocumentHistoryApi;
  target: DocumentHistoryTarget;
}) {
  const t = useMessages();
  const { kind, id } = target;
  const load = useCallback(
    (pageToken: string | undefined) => api.history({ kind, id }, pageToken),
    [api, kind, id],
  );
  const describeField = (fieldName: string) => ({
    label: isAuditedField(fieldName) ? t(fieldLabelKeys[fieldName]) : fieldName,
    hidesValues: fieldName.endsWith('_id'),
  });
  return (
    <FormSection titleKey={sectionTitleKeys[kind]}>
      <div className="lq-field-wide">
        <RecordHistory load={load} describeField={describeField} />
      </div>
    </FormSection>
  );
}

/** The expected receipt's history, and the goods receipt's once the screen knows one. Nothing without an api. */
export function ReceivingHistory({
  api,
  expectedReceiptId,
  goodsReceiptId,
}: {
  api: DocumentHistoryApi | undefined;
  expectedReceiptId: string;
  goodsReceiptId: string | null | undefined;
}) {
  if (api === undefined) {
    return null;
  }
  return (
    <>
      <DocumentHistorySection
        api={api}
        target={{ kind: 'expectedReceipt', id: expectedReceiptId }}
      />
      {goodsReceiptId === null || goodsReceiptId === undefined ? null : (
        <DocumentHistorySection api={api} target={{ kind: 'goodsReceipt', id: goodsReceiptId }} />
      )}
    </>
  );
}
