import type { DispatchSheet } from '@loomtiq/contracts';
import { FactList, PrintDocument, QrCode, Stack, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CancelledBand, ShippedAt } from './dispatch-note';
import { GatePassItems } from './gate-pass-items';

/** With the gap below the header it keeps the facts four modules away from the QR, as a scanner needs. */
const QR_CLEARANCE_PX = 8;

interface PassProps {
  sheet: DispatchSheet;
}

/** What the paper is, its number, where the goods go from and to, and the QR the guard scans. */
function PassHeader({ sheet, title }: PassProps & { title: string }) {
  const t = useMessages();
  const { branchName: branch, customerName: customer, destination } = sheet;
  const route =
    destination === null
      ? t('shipping.sheet.pass.route', { branch, customer })
      : t('shipping.sheet.pass.routeToPlace', { branch, customer, destination });
  return (
    <header
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 16,
        paddingBlockEnd: QR_CLEARANCE_PX,
      }}
    >
      <Stack gap="small">
        <strong style={{ fontWeight: 'var(--lq-font-weight-heading)' }}>
          {t('shipping.sheet.pass.band')}
        </strong>
        <h2>{title}</h2>
        <p style={{ color: 'var(--lq-text-secondary)' }}>{route}</p>
      </Stack>
      {sheet.status === 'cancelled' ? (
        <strong>{t('shipping.sheet.pass.cancelledInPlaceOfQr')}</strong>
      ) : (
        <QrCode value={sheet.passCode} />
      )}
    </header>
  );
}

/** The signature row: prepared by, approved by and the guard's check. */
function PassFooter({ sheet }: PassProps) {
  const t = useMessages();
  return (
    <footer style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 16 }}>
      <span>{t('shipping.sheet.pass.preparedBy', { name: sheet.createdBy.name })}</span>
      <span>{t('shipping.sheet.pass.approvedBy')}</span>
      <span>{t('shipping.sheet.pass.checkedAtGate')}</span>
    </footer>
  );
}

/** What the guard checks: the pass number, a QR holding the pass code, and the truck's facts. */
export function OutboundGatePass({ sheet }: PassProps) {
  const t = useMessages();
  const title = t('shipping.sheet.pass.titleWithNumber', { number: sheet.passNumber });
  return (
    <PrintDocument ariaLabel={title} width="full">
      <Stack>
        <CancelledBand sheet={sheet} />
        <PassHeader sheet={sheet} title={title} />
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
          ]}
        />
        <GatePassItems lines={sheet.lines} />
        <ShippedAt sheet={sheet} />
        <PassFooter sheet={sheet} />
      </Stack>
    </PrintDocument>
  );
}
