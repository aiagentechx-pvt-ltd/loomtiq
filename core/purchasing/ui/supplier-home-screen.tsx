import { useCallback, useState } from 'react';
import type { SupplierPortalHome } from '@loomtiq/contracts';
import { ErrorState, KpiTile, KpiTiles, LoadingState, useLoaded } from '@loomtiq/ui/form';
import { PageHeader, useMessages } from '@loomtiq/ui/shell';
import { SupplierHomeTables } from './supplier-home-tables';
import { SupplierPortalRateLimitedError, type SupplierPortalApi } from './supplier-portal-api';

export interface SupplierHomeScreenProps {
  api: SupplierPortalApi;
  /** The branch the supplier ships to; the heading names it. */
  branchName: string;
  /** Branch names by id for the orders table; a branch missing here shows its id. */
  branchNames?: Readonly<Record<string, string>>;
  onNewPackingList: () => void;
  onOpenGatePass: (expectedReceiptId: string) => void;
  /** Opens one order; without it the order number is plain text. */
  onOpenOrder?: (purchaseOrderId: string) => void;
}

type HomeRead = { kind: 'home'; home: SupplierPortalHome } | { kind: 'limited'; message: string };

/** A 429 becomes a value, so the screen can show the contract's message; any other failure rejects. */
function readHome(api: SupplierPortalApi): Promise<HomeRead> {
  return api.home().then(
    (home): HomeRead => ({ kind: 'home', home }),
    (error: unknown) =>
      error instanceof SupplierPortalRateLimitedError
        ? { kind: 'limited', message: error.message }
        : Promise.reject(error),
  );
}

function HomeTiles({ home }: { home: SupplierPortalHome }) {
  const t = useMessages();
  const openOrders = home.orders.filter((order) => order.openLineCount > 0).length;
  const withoutPass = home.shipments.filter(
    (shipment) => shipment.expectedReceipt.status === 'submitted' && shipment.gatePass === null,
  ).length;
  return (
    <KpiTiles>
      <KpiTile label={t('purchasing.supplierHome.tile.openOrders')} value={String(openOrders)} />
      <KpiTile
        label={t('purchasing.supplierHome.tile.withoutGatePass')}
        value={String(withoutPass)}
      />
    </KpiTiles>
  );
}

function SupplierHomeRead({
  api,
  branchName,
  branchNames = {},
  onNewPackingList,
  onOpenGatePass,
  onOpenOrder,
  onRetry,
}: SupplierHomeScreenProps & { onRetry: () => void }) {
  const load = useCallback(() => readHome(api), [api]);
  const read = useLoaded(load);

  if (read.kind === 'loading') {
    return <LoadingState />;
  }
  if (read.kind === 'failed') {
    return <ErrorState titleKey="purchasing.supplierHome.error" onRetry={onRetry} />;
  }
  if (read.value.kind === 'limited') {
    return (
      <ErrorState
        titleKey="purchasing.supplierHome.errorMessage"
        titleVars={{ message: read.value.message }}
        onRetry={onRetry}
      />
    );
  }
  const { home } = read.value;
  return (
    <>
      <PageHeader
        titleKey="purchasing.supplierHome.title"
        titleVars={{ supplier: home.supplier.name, branch: branchName }}
        primaryKey="purchasing.supplierHome.newPackingList"
        onPrimary={onNewPackingList}
      />
      <HomeTiles home={home} />
      <SupplierHomeTables
        home={home}
        branchNames={branchNames}
        onOpenGatePass={onOpenGatePass}
        onOpenOrder={onOpenOrder}
      />
    </>
  );
}

/** The supplier's open orders and shipments, with "New packing list" and each shipment's gate pass. */
export function SupplierHomeScreen(props: SupplierHomeScreenProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <SupplierHomeRead
      key={attempt}
      {...props}
      onRetry={() => {
        setAttempt((previous) => previous + 1);
      }}
    />
  );
}
