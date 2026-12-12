import { useCallback, useState } from 'react';
import type { GatePassSheet as GatePassSheetData } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  FactList,
  formatPlainDate,
  LoadingState,
  PrintDocument,
  QrCode,
  quantityText,
  textOrDash,
  useLoaded,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { GatePassApi } from './purchasing-read-api';

export interface GatePassSheetProps {
  api: GatePassApi;
  expectedReceiptId: string;
}

const sheetCrumbs = [
  { labelKey: 'nav.purchasing' as const },
  { labelKey: 'nav.purchasing.inbound' as const },
];

function PassFacts({ sheet }: { sheet: GatePassSheetData }) {
  const t = useMessages();
  const clock = useBranchClock();
  const { expectedReceipt, gatePass } = sheet;
  return (
    <FactList
      entries={[
        gatePass && {
          key: 'vehicle',
          label: t('purchasing.gatePass.vehicle'),
          value: gatePass.vehicleRef,
        },
        gatePass && {
          key: 'driver',
          label: t('purchasing.gatePass.driver'),
          value: gatePass.driverName,
        },
        gatePass && {
          key: 'seal',
          label: t('purchasing.gatePass.seal'),
          value: textOrDash(gatePass.sealRef),
        },
        {
          key: 'supplierDocument',
          label: t('purchasing.gatePass.supplierDocument'),
          value: expectedReceipt.supplierDocumentRef,
        },
        {
          key: 'arrival',
          label: t('purchasing.gatePass.expectedArrival'),
          value: formatPlainDate(expectedReceipt.expectedArrivalDate),
        },
        gatePass && {
          key: 'issuedAt',
          label: t('purchasing.gatePass.issuedAt'),
          value: clock.formatDateTime(gatePass.issuedAt),
        },
        gatePass && {
          key: 'issuedBy',
          label: t('purchasing.gatePass.issuedBy'),
          value: gatePass.issuedBy.name,
        },
      ]}
    />
  );
}

function PassLines({ sheet }: { sheet: GatePassSheetData }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('purchasing.gatePass.lines')}>
      <thead>
        <tr>
          <th scope="col">{t('purchasing.gatePass.column.orderLine')}</th>
          <th scope="col">{t('purchasing.gatePass.column.item')}</th>
          <th scope="col">{t('purchasing.gatePass.column.lot')}</th>
          <th scope="col" className="lq-qty">
            {t('purchasing.gatePass.column.packages')}
          </th>
          <th scope="col" className="lq-qty">
            {t('purchasing.gatePass.column.quantity')}
          </th>
        </tr>
      </thead>
      <tbody>
        {sheet.lines.map((line) => (
          <tr key={`${line.purchaseOrder.id}/${String(line.lineNumber)}`}>
            <td>
              {textOrDash(line.purchaseOrder.number)} · {line.lineNumber}
            </td>
            <td>
              {line.item.code} {line.item.name}
            </td>
            <td>{textOrDash(line.lotCode)}</td>
            <td className="lq-qty">{line.packageCount}</td>
            <td className="lq-qty">{quantityText(line.quantity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PassDocument({ sheet }: { sheet: GatePassSheetData }) {
  const t = useMessages();
  const { gatePass, expectedReceipt } = sheet;
  const title = gatePass
    ? t('purchasing.gatePass.titleWithNumber', { number: gatePass.number })
    : t('purchasing.gatePass.title');
  return (
    <PrintDocument ariaLabel={title}>
      <header>
        <h2>{title}</h2>
        <p>
          {expectedReceipt.supplier.code} {expectedReceipt.supplier.name}
        </p>
        {gatePass ? <QrCode value={gatePass.passCode} /> : null}
      </header>
      {gatePass ? null : <EmptyState kind="nothing-yet" titleKey="purchasing.gatePass.noPass" />}
      <PassFacts sheet={sheet} />
      <PassLines sheet={sheet} />
      <footer>
        <p>{t('purchasing.gatePass.receivedAtGate')}</p>
      </footer>
    </PrintDocument>
  );
}

function GatePassSheetLoad({
  api,
  expectedReceiptId,
  onRetry,
}: GatePassSheetProps & { onRetry: () => void }) {
  const t = useMessages();
  const load = useCallback(() => api.gatePassSheet(expectedReceiptId), [api, expectedReceiptId]);
  const loaded = useLoaded(load);

  if (loaded.kind === 'loading') {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.gatePass.title">
        <LoadingState />
      </PageFrame>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.gatePass.title">
        <ErrorState titleKey="purchasing.gatePass.error" onRetry={onRetry} />
      </PageFrame>
    );
  }
  if (loaded.value === null) {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.gatePass.title">
        <EmptyState kind="no-match" titleKey="purchasing.gatePass.notFound" />
      </PageFrame>
    );
  }
  const printAction = loaded.value.gatePass ? (
    <Button
      primary
      onClick={() => {
        window.print();
      }}
    >
      {t('purchasing.gatePass.print')}
    </Button>
  ) : undefined;
  return (
    <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.gatePass.title" actions={printAction}>
      <PassDocument sheet={loaded.value} />
    </PageFrame>
  );
}

/**
 * The printable gate pass of one expected receipt, on A4 with its QR code. Before a pass is
 * issued it shows the lines and an empty state, with no QR and no Print button.
 */
export function GatePassSheet(props: GatePassSheetProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <GatePassSheetLoad
      key={attempt}
      {...props}
      onRetry={() => {
        setAttempt((current) => current + 1);
      }}
    />
  );
}
