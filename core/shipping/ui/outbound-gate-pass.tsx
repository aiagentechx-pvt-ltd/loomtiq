import type { DispatchSheet } from '@loomtiq/contracts';
import { FactList, PrintDocument, QrCode, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CancelledBand, ShippedAt } from './dispatch-note';
import { GatePassItems } from './gate-pass-items';

/** What the guard checks: the pass number, a QR holding the pass code, and the truck's facts. */
export function OutboundGatePass({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  const title = t('shipping.sheet.pass.titleWithNumber', { number: sheet.passNumber });
  const to =
    sheet.destination === null
      ? t('shipping.sheet.pass.to', { customer: sheet.customerName })
      : t('shipping.sheet.pass.toPlace', {
          customer: sheet.customerName,
          destination: sheet.destination,
        });
  return (
    <PrintDocument ariaLabel={title} width="full">
      <CancelledBand sheet={sheet} />
      <header style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
        <div>
          <p
            style={{
              margin: 0,
              padding: '4px 8px',
              fontWeight: 600,
              color: 'var(--lq-text)',
              background: 'var(--lq-primary-soft)',
            }}
          >
            {t('shipping.sheet.pass.band')}
          </p>
          <h2>{title}</h2>
          <p>{to}</p>
        </div>
        {sheet.status === 'cancelled' ? (
          <strong>{t('shipping.sheet.pass.cancelledInPlaceOfQr')}</strong>
        ) : (
          <QrCode value={sheet.passCode} />
        )}
      </header>
      <FactList
        entries={[
          { key: 'dispatch', label: t('shipping.column.number'), value: sheet.number },
          { key: 'vehicle', label: t('shipping.form.vehicle'), value: sheet.vehicleRef },
          { key: 'driver', label: t('shipping.form.driver'), value: sheet.driverName },
          { key: 'seal', label: t('shipping.form.seal'), value: textOrDash(sheet.sealRef) },
          {
            key: 'deliveryNote',
            label: t('shipping.form.deliveryNote'),
            value: textOrDash(sheet.deliveryNoteRef),
          },
          { key: 'units', label: t('shipping.column.units'), value: String(sheet.unitCount) },
          { key: 'customer', label: t('shipping.column.customer'), value: sheet.customerName },
        ]}
      />
      <GatePassItems lines={sheet.lines} />
      <footer>
        <p>{t('shipping.sheet.pass.preparedBy', { name: sheet.createdBy.name })}</p>
        <p>{t('shipping.sheet.pass.approvedBy')}</p>
        <ShippedAt sheet={sheet} />
        <p>{t('shipping.sheet.pass.checkedAtGate')}</p>
      </footer>
    </PrintDocument>
  );
}
