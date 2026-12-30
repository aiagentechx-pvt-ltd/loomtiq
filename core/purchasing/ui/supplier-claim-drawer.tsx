import { useCallback, useState } from 'react';
import {
  openSupplierClaimStatuses,
  type SupplierClaimDetail,
  type SupplierClaimEntry,
} from '@loomtiq/contracts';
import {
  Button,
  EntityDrawer,
  ErrorState,
  FactList,
  formatPlainDate,
  LoadingState,
  quantityText,
  Stack,
  textOrDash,
  useLoaded,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { kindWords } from './discrepancy-words';
import { SettleClaimDialog } from './settle-claim-dialog';
import {
  claimOrderLineText,
  claimReasonText,
  claimSourceText,
  claimStatusWords,
  type ClaimReason,
} from './supplier-claim-words';
import type { SupplierClaimsApi } from './supplier-claims-api';
import { WithdrawClaimDialog } from './withdraw-claim-dialog';

function ClaimFacts({
  claim,
  reasons,
}: {
  claim: SupplierClaimDetail;
  reasons: readonly ClaimReason[];
}) {
  const t = useMessages();
  const fact = (
    key: 'supplier' | 'item' | 'source' | 'kind' | 'claimed' | 'open' | 'date' | 'status',
    value: string,
  ) => ({
    key,
    label: t(`purchasing.claims.column.${key}`),
    value,
  });
  return (
    <FactList
      entries={[
        fact('supplier', `${claim.supplier.code} ${claim.supplier.name}`),
        fact('item', `${claim.item.code} ${claim.item.name}`),
        fact('source', claimSourceText(claim, t)),
        fact('date', formatPlainDate(claim.claimedOn)),
        fact('kind', t(kindWords[claim.kind])),
        fact('claimed', quantityText(claim.quantity)),
        fact('open', quantityText(claim.openQuantity)),
        fact('status', t(claimStatusWords[claim.status])),
        {
          key: 'reason',
          label: t('purchasing.claims.column.reason'),
          value: claimReasonText(claim.reasonCode, reasons),
          wide: true,
        },
        claim.note !== null && {
          key: 'note',
          label: t('purchasing.claims.note'),
          value: claim.note,
          wide: true,
        },
      ]}
    />
  );
}

function EntryRow({ entry }: { entry: SupplierClaimEntry }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <tr>
      <td>{formatDateTime(entry.at)}</td>
      <td>{entry.by.name}</td>
      <td>{t(`purchasing.claims.history.${entry.kind}`)}</td>
      <td className="lq-qty">{quantityText(entry.quantity)}</td>
      <td>{textOrDash(entry.goodsReceipt?.number ?? entry.reason)}</td>
    </tr>
  );
}

function ClaimHistory({ entries }: { entries: readonly SupplierClaimEntry[] }) {
  const t = useMessages();
  return (
    <section className="lq-detail-section">
      <h3>{t('purchasing.claims.history')}</h3>
      {entries.length === 0 ? (
        <p>{t('purchasing.claims.history.empty')}</p>
      ) : (
        <table className="lq-plan-table" aria-label={t('purchasing.claims.history')}>
          <thead>
            <tr>
              <th scope="col">{t('purchasing.claims.history.when')}</th>
              <th scope="col">{t('purchasing.claims.history.who')}</th>
              <th scope="col">{t('purchasing.claims.history.what')}</th>
              <th scope="col" className="lq-qty">
                {t('purchasing.claims.history.quantity')}
              </th>
              <th scope="col">{t('purchasing.claims.history.why')}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Settling and withdrawing, for a claim that still has something open. */
function ClaimActions({
  api,
  claim,
  onChanged,
}: {
  api: SupplierClaimsApi;
  claim: SupplierClaimDetail;
  onChanged: () => void;
}) {
  const t = useMessages();
  const [action, setAction] = useState<'settle' | 'withdraw' | null>(null);
  const dialog = {
    api,
    claim,
    onCancel: () => setAction(null),
    onChanged,
  };
  return (
    <>
      <div className="lq-actions">
        <Button primary onClick={() => setAction('settle')}>
          {t('purchasing.claims.settle')}
        </Button>
        <Button onClick={() => setAction('withdraw')}>{t('purchasing.claims.withdraw')}</Button>
      </div>
      {action === 'settle' ? <SettleClaimDialog {...dialog} /> : null}
      {action === 'withdraw' ? <WithdrawClaimDialog {...dialog} /> : null}
    </>
  );
}

export interface SupplierClaimDrawerProps {
  api: SupplierClaimsApi;
  claimId: string;
  reasons: readonly ClaimReason[];
  /** The person may settle and withdraw claims. */
  canApprove: boolean;
  onClose: () => void;
  /** The claim was settled or withdrawn, or is no longer what the list shows. */
  onChanged: () => void;
}

/** One claim with everything that was settled or withdrawn of it. */
export function SupplierClaimDrawer(props: SupplierClaimDrawerProps) {
  const t = useMessages();
  const { api, claimId } = props;
  const [loadCount, setLoadCount] = useState(0);
  const load = useCallback(async () => {
    const claim = await api.claim(claimId);
    return { claim, loadCount };
  }, [api, claimId, loadCount]);
  const loaded = useLoaded(load);
  const reload = () => setLoadCount((count) => count + 1);
  const claim = loaded.kind === 'ready' ? loaded.value.claim : null;
  return (
    <EntityDrawer
      open
      readOnly
      mode="edit"
      width={640}
      title={claim === null ? t('purchasing.claims.title') : claimOrderLineText(claim, t)}
      onClose={props.onClose}
    >
      {loaded.kind === 'loading' ? <LoadingState /> : null}
      {loaded.kind === 'failed' ? (
        <ErrorState titleKey="purchasing.claims.claimLoadFailed" onRetry={reload} />
      ) : null}
      {claim === null ? null : (
        <Stack>
          <ClaimFacts claim={claim} reasons={props.reasons} />
          {props.canApprove &&
          openSupplierClaimStatuses.some((status) => status === claim.status) ? (
            <ClaimActions
              api={api}
              claim={claim}
              onChanged={() => {
                reload();
                props.onChanged();
              }}
            />
          ) : null}
          <ClaimHistory entries={claim.entries} />
        </Stack>
      )}
    </EntityDrawer>
  );
}
