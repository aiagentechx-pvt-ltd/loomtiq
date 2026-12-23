import {
  Button,
  EmptyState,
  ErrorState,
  FormSection,
  HeldCommandNotice,
  InlineAlert,
  LoadingState,
  LockedFields,
  LookupSelect,
  PlainDateField,
  SectionCard,
  Stack,
  TextField,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { OpenOrderLinesTable } from './new-expected-receipt-lines';
import type { PurchasingEntryApi } from './purchasing-read-api';
import { useNewExpectedReceipt, type NewExpectedReceiptForm } from './use-new-expected-receipt';

const crumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'nav.purchasing.inbound' },
  { labelKey: 'purchasing.newExpectedReceipt.title' },
];

/** What the last press left to say, with the way back when only the submit is missing. */
function GeneralProblem({ form, onBack }: { form: NewExpectedReceiptForm; onBack: () => void }) {
  const t = useMessages();
  if (form.generalProblem === null) {
    return null;
  }
  if (!form.sending.isSaved) {
    return <InlineAlert tone="error" title={form.generalProblem} />;
  }
  return (
    <InlineAlert
      tone="error"
      title={t('purchasing.newExpectedReceipt.notSubmitted')}
      description={form.generalProblem}
      action={{
        label: t('purchasing.newExpectedReceipt.backToBoard'),
        onClick: onBack,
        button: true,
      }}
    />
  );
}

function OrdersCard({ form }: { form: NewExpectedReceiptForm }) {
  const t = useMessages();
  const { state } = form.suppliers;
  const suppliers = state.kind === 'ready' ? state.rows : [];
  return (
    <SectionCard title={t('purchasing.newExpectedReceipt.orders')}>
      <LookupSelect
        labelKey="purchasing.column.supplier"
        name="supplierId"
        required
        value={form.header.supplierId}
        options={suppliers.map(({ id, code, name }) => ({ value: id, label: `${code} ${name}` }))}
        error={form.fieldProblems.supplierId}
        onChange={(supplierId) => form.changeHeader({ supplierId })}
      />
      <OpenOrderLinesTable form={form} />
    </SectionCard>
  );
}

function HeaderCard({ form }: { form: NewExpectedReceiptForm }) {
  const { header, fieldProblems, changeHeader } = form;
  return (
    <FormSection card columns={3} titleKey="purchasing.newExpectedReceipt.header">
      <PlainDateField
        labelKey="purchasing.newExpectedReceipt.arrival"
        name="expectedArrivalDate"
        required
        value={header.expectedArrivalDate}
        error={fieldProblems.expectedArrivalDate}
        onChange={(date) => changeHeader({ expectedArrivalDate: date ?? '' })}
      />
      <TextField
        labelKey="purchasing.newExpectedReceipt.document"
        name="supplierDocumentRef"
        optional
        value={header.supplierDocumentRef}
        error={fieldProblems.supplierDocumentRef}
        onChange={(supplierDocumentRef) => changeHeader({ supplierDocumentRef })}
      />
      <TextField
        labelKey="purchasing.newExpectedReceipt.vehicle"
        name="vehicleRef"
        optional
        value={header.vehicleRef}
        error={fieldProblems.vehicleRef}
        onChange={(vehicleRef) => changeHeader({ vehicleRef })}
      />
    </FormSection>
  );
}

/** The form, or why there is none: nothing can be entered without the open order lines. */
function EntryForm({ form }: { form: NewExpectedReceiptForm }) {
  const { suppliers, lines } = form;
  const failedRead = [suppliers, lines].find(({ state }) => state.kind === 'failed');
  if (failedRead !== undefined) {
    return (
      <ErrorState titleKey="purchasing.newExpectedReceipt.error.load" onRetry={failedRead.retry} />
    );
  }
  if (suppliers.state.kind !== 'ready') {
    return <LoadingState />;
  }
  if (suppliers.state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="purchasing.newExpectedReceipt.noSuppliers" />;
  }
  return (
    <LockedFields isLocked={form.sending.isLocked}>
      <Stack>
        <OrdersCard form={form} />
        <HeaderCard form={form} />
      </Stack>
    </LockedFields>
  );
}

export interface NewExpectedReceiptProps {
  api: PurchasingEntryApi;
  /** The receipt is saved and submitted; the host goes back to the inbound board. */
  onSaved: () => void;
  /** Leaves the screen without finishing. */
  onBack: () => void;
}

/** A clerk enters what a supplier is sending against its open purchase order lines. */
export function NewExpectedReceipt({ api, onSaved, onBack }: NewExpectedReceiptProps) {
  const t = useMessages();
  const form = useNewExpectedReceipt(api, onSaved);
  const { sending } = form;
  const { state: suppliers } = form.suppliers;
  const canEnter =
    suppliers.kind === 'ready' && suppliers.rows.length > 0 && form.lines.state.kind !== 'failed';
  const press = () => void form.saveAndSubmit();
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="purchasing.newExpectedReceipt.title"
      subtitle={t('purchasing.newExpectedReceipt.subtitle')}
      actions={
        <Button
          primary
          busy={sending.isBusy}
          disabled={sending.held === null && (!canEnter || form.hasQuantityProblem)}
          onClick={press}
        >
          {t(
            sending.isSaved
              ? 'purchasing.newExpectedReceipt.submitAgain'
              : 'purchasing.newExpectedReceipt.submit',
          )}
        </Button>
      }
    >
      <HeldCommandNotice
        offer={sending.offer}
        subject={t('purchasing.newExpectedReceipt.held')}
        isBusy={sending.isBusy}
        onSendAgain={press}
        onDrop={form.dropOffer}
      />
      <GeneralProblem form={form} onBack={onBack} />
      <EntryForm form={form} />
    </PageFrame>
  );
}
