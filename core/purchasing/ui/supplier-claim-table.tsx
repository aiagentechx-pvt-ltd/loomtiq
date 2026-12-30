import type { SupplierClaim } from '@loomtiq/contracts';
import { formatPlainDate, quantityText, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { kindWords } from './discrepancy-words';
import {
  claimOrderLineText,
  claimReasonText,
  claimSourceText,
  claimStatusTones,
  claimStatusWords,
  type ClaimReason,
} from './supplier-claim-words';

interface SupplierClaimTableProps {
  claims: readonly SupplierClaim[];
  reasons: readonly ClaimReason[];
  onOpenClaim: (claimId: string) => void;
}

function Headers() {
  const t = useMessages();
  return (
    <tr>
      <th scope="col">{t('purchasing.claims.column.orderLine')}</th>
      <th scope="col">{t('purchasing.claims.column.supplier')}</th>
      <th scope="col">{t('purchasing.claims.column.item')}</th>
      <th scope="col">{t('purchasing.claims.column.source')}</th>
      <th scope="col">{t('purchasing.claims.column.kind')}</th>
      <th scope="col" className="lq-qty">
        {t('purchasing.claims.column.claimed')}
      </th>
      <th scope="col" className="lq-qty">
        {t('purchasing.claims.column.open')}
      </th>
      <th scope="col">{t('purchasing.claims.column.reason')}</th>
      <th scope="col">{t('purchasing.claims.column.date')}</th>
      <th scope="col">{t('purchasing.claims.column.status')}</th>
    </tr>
  );
}

function ClaimRow({
  claim,
  reasons,
  onOpenClaim,
}: Omit<SupplierClaimTableProps, 'claims'> & { claim: SupplierClaim }) {
  const t = useMessages();
  return (
    <tr>
      <td>
        <button type="button" className="lq-code-link" onClick={() => onOpenClaim(claim.id)}>
          {claimOrderLineText(claim, t)}
        </button>
      </td>
      <td>
        {claim.supplier.code} {claim.supplier.name}
      </td>
      <td>
        {claim.item.code} {claim.item.name}
      </td>
      <td>{claimSourceText(claim, t)}</td>
      <td>{t(kindWords[claim.kind])}</td>
      <td className="lq-qty">{quantityText(claim.quantity)}</td>
      <td className="lq-qty">{quantityText(claim.openQuantity)}</td>
      <td>{claimReasonText(claim.reasonCode, reasons)}</td>
      <td>{formatPlainDate(claim.claimedOn)}</td>
      <td>
        <StatusChip tone={claimStatusTones[claim.status]} dot>
          {t(claimStatusWords[claim.status])}
        </StatusChip>
      </td>
    </tr>
  );
}

export function SupplierClaimTable({ claims, ...row }: SupplierClaimTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('purchasing.claims.title')}>
      <thead>
        <Headers />
      </thead>
      <tbody>
        {claims.map((claim) => (
          <ClaimRow key={claim.id} claim={claim} {...row} />
        ))}
      </tbody>
    </table>
  );
}
