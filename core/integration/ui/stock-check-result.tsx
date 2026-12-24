import type { StockCheck } from '@loomtiq/contracts';
import { EmptyState, KpiTile, KpiTiles, SectionCard, Stack, textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { countText } from './integration-words';
import { matchedShare } from './stock-check-rows';
import { StockCheckTable } from './stock-check-table';

function CheckTiles({ totals }: Pick<StockCheck, 'totals'>) {
  const t = useMessages();
  const share = matchedShare(totals);
  return (
    <KpiTiles>
      <KpiTile
        label={t('integration.reconcile.compared')}
        value={countText(totals.compared)}
        detail={t('integration.reconcile.comparedDetail')}
      />
      <KpiTile
        label={t('integration.reconcile.matched')}
        value={textOrDash(share === null ? null : `${share}%`)}
      />
      <KpiTile
        label={t('integration.reconcile.mismatched')}
        value={countText(totals.mismatched)}
        valueTone={totals.mismatched > 0 ? 'negative' : undefined}
      />
      <KpiTile label={t('integration.reconcile.inFlight')} value={countText(totals.inFlight)} />
    </KpiTiles>
  );
}

/** One check: which file it compared, its totals and every row that does not match. */
export function StockCheckResult({ check }: { check: StockCheck }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <Stack>
      <p className="lq-section-note">
        {t('integration.reconcile.checked', {
          checkedAt: formatDateTime(check.checkedAt),
          takenAt: formatDateTime(check.snapshot.takenAt),
          count: countText(check.snapshot.rowCount),
        })}
      </p>
      <CheckTiles totals={check.totals} />
      <SectionCard title={t('integration.reconcile.differences')}>
        {check.rows.length === 0 ? (
          <EmptyState kind="all-done" titleKey="integration.reconcile.allMatch" compact />
        ) : (
          // Another check starts again with the first rows.
          <StockCheckTable key={check.checkId} rows={check.rows} />
        )}
        {/* Its 10 minutes are IN_FLIGHT_MARGIN_MS of application/stock-check.ts. */}
        <p className="lq-section-note">{t('integration.reconcile.inFlightNote')}</p>
        <p className="lq-section-note">{t('integration.reconcile.notSentNote')}</p>
      </SectionCard>
    </Stack>
  );
}
