import type { DispatchSheet } from '@loomtiq/contracts';
import { FactList, PrintDocument, QrCode, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ShippedAt } from './dispatch-note';

/** What the guard checks: the pass number, a QR holding the pass code, and the truck's facts. */
export function OutboundGatePass({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  const title = t('shipping.sheet.pass.titleWithNumber', { number: sheet.passNumber });
  return (
    <PrintDocument ariaLabel={title}>
      <header>
        <h2>{title}</h2>
        <p>{sheet.customerName}</p>
        <QrCode value={sheet.passCode} />
      </header>
      <FactList
        entries={[
          { key: 'dispatch', label: t('shipping.column.number'), value: sheet.number },
          { key: 'vehicle', label: t('shipping.form.vehicle'), value: sheet.vehicleRef },
          { key: 'driver', label: t('shipping.form.driver'), value: sheet.driverName },
          { key: 'seal', label: t('shipping.form.seal'), value: textOrDash(sheet.sealRef) },
          { key: 'units', label: t('shipping.column.units'), value: String(sheet.unitCount) },
          { key: 'customer', label: t('shipping.column.customer'), value: sheet.customerName },
        ]}
      />
      <footer>
        <ShippedAt sheet={sheet} />
        <p>{t('shipping.sheet.pass.checkedAtGate')}</p>
      </footer>
    </PrintDocument>
  );
}
