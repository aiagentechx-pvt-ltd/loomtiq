import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  countText,
  qualityTiles,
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

function FigureTile({ tile }: { tile: QualityTile }) {
  const t = useMessages();
  const { label, change, detail, isBad, unit } = tile;
  return (
    <KpiTile
      label={label}
      value={figureText(t, tile)}
      valueTone={isBad ? 'negative' : undefined}
      detail={detail}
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
  if (read.kind === 'ready') {
    return (
      <KpiTiles>
        {qualityTiles(t, read.value, report.supplierId).map((tile) => (
          <FigureTile key={tile.label} tile={tile} />
        ))}
      </KpiTiles>
    );
  }
  const labels = [
    t('quality.mis.tile.inspected'),
    t('quality.mis.tile.firstPass'),
    t('quality.mis.average'),
    t('quality.mis.tile.rejected'),
  ];
  const hasFailed = read.kind === 'failed';
  return (
    <KpiTiles>
      {labels.map((label) => (
        <KpiTile
          key={label}
          label={label}
          value={textOrDash(null)}
          detail={t(hasFailed ? 'quality.mis.tile.failed' : 'quality.mis.tile.loading')}
          onOpen={hasFailed ? retry : undefined}
        />
      ))}
    </KpiTiles>
  );
}
