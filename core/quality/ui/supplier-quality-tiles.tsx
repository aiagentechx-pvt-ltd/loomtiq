import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  countText,
  measuredTiles,
  measuredTilesWithout,
  waitingTiles,
  type Messages,
  type QualityTile,
} from './supplier-quality-figures';
import type { SupplierQualityReport } from './use-supplier-quality';

function figureText(t: Messages, { figure, unit }: QualityTile): string {
  if (figure === null) {
    return textOrDash(null);
  }
  if (unit === 'percent') {
    return t('quality.mis.percent', { figure });
  }
  return unit === 'lots' ? countText(Number(figure)) : figure;
}

function FigureTile({ tile, onOpen }: { tile: QualityTile; onOpen?: () => void }) {
  const t = useMessages();
  const { label, change, detail, isBad, unit } = tile;
  return (
    <KpiTile
      label={label}
      value={figureText(t, tile)}
      valueTone={isBad ? 'negative' : undefined}
      detail={detail}
      onOpen={onOpen}
      delta={
        change === null
          ? undefined
          : {
              direction: change.direction,
              text:
                unit === 'percent'
                  ? t('quality.mis.tile.points', { figure: change.size })
                  : change.size,
              tone: change.isBetter ? 'positive' : 'negative',
            }
      }
    />
  );
}

/** The figures of the chosen supplier, or of all. A failed read is read again when a tile is opened. */
export function SupplierQualityTiles({ report }: { report: SupplierQualityReport }) {
  const t = useMessages();
  const { read, retry } = report.suppliers;
  const hasFailed = read.kind === 'failed';
  const measured =
    read.kind === 'ready'
      ? measuredTiles(t, read.value, report.supplierId)
      : measuredTilesWithout(
          t,
          null,
          t(hasFailed ? 'quality.mis.tile.failed' : 'quality.mis.tile.loading'),
        );
  return (
    <KpiTiles>
      {measured.map((tile) => (
        <FigureTile key={tile.label} tile={tile} onOpen={hasFailed ? retry : undefined} />
      ))}
      {waitingTiles(t).map((tile) => (
        <FigureTile key={tile.label} tile={tile} />
      ))}
    </KpiTiles>
  );
}
