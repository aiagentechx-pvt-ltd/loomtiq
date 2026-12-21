import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The four result tiles of the decision page. None has a source yet, so each says why it has no figure. */
export function DecisionTiles() {
  const t = useMessages();
  const noValue = textOrDash(null);
  return (
    <KpiTiles>
      <KpiTile
        label={t('quality.disposition.figure.sampleUnits')}
        value={noValue}
        detail={t('quality.disposition.figure.sampleUnits.reason')}
      />
      <KpiTile
        label={t('quality.disposition.figure.lotScore')}
        value={noValue}
        detail={t('quality.disposition.figure.results.reason')}
      />
      <KpiTile
        label={t('quality.disposition.figure.failedUnits')}
        value={noValue}
        detail={t('quality.disposition.figure.results.reason')}
      />
      <KpiTile
        label={t('quality.disposition.figure.groups')}
        value={noValue}
        detail={t('quality.disposition.figure.groups.reason')}
      />
    </KpiTiles>
  );
}
