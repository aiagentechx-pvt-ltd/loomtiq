import { useMemo } from 'react';
import { GatePassSheet } from './gate-pass-sheet';
import type { GatePassApi } from './purchasing-read-api';
import type { SupplierPortalApi } from './supplier-portal-api';

export interface SupplierGatePassScreenProps {
  api: SupplierPortalApi;
  expectedReceiptId: string;
  /** Where the portal crumb leads; plain text without it. */
  homeHref?: string;
}

/** The portal has no lookup by pass code, so the sheet gets none. */
function gatePassApiOf(api: SupplierPortalApi): GatePassApi {
  return {
    gatePassSheet: (expectedReceiptId) => api.gatePassSheet(expectedReceiptId),
    gatePassByCode: () => Promise.resolve(null),
    issueGatePass: (command) => api.issueGatePass(command),
  };
}

/** The supplier's gate pass: the issue form while there is no pass, then the sheet with Print. */
export function SupplierGatePassScreen({
  api,
  expectedReceiptId,
  homeHref,
}: SupplierGatePassScreenProps) {
  const gatePassApi = useMemo(() => gatePassApiOf(api), [api]);
  return (
    <GatePassSheet
      api={gatePassApi}
      expectedReceiptId={expectedReceiptId}
      crumbs={[{ labelKey: 'purchasing.supplierPortal.crumb', href: homeHref }]}
      canIssue
    />
  );
}
