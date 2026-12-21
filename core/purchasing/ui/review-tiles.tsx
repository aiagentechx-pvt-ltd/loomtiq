import type { GoodsReceiptDetail, Quantity } from '@loomtiq/contracts';
import { KpiTile, KpiTiles, quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  packageFigures,
  reviewFigures,
  type PackageFigures,
  type ReviewFigures,
} from './receiving-review-figures';
import type { ReceivedPackagesView } from './use-received-packages';

type Translate = ReturnType<typeof useMessages>;

const QUANTITY_SEPARATOR = ', ';
const NO_QUANTITY = '0';

function totalsText(totals: readonly Quantity[]): string {
  if (totals.length === 0) return NO_QUANTITY;
  return totals.map((total) => quantityText(total)).join(QUANTITY_SEPARATOR);
}

/** What the package tiles say while the packages read is still coming, or when it failed. */
function packageDetail(
  state: ReceivedPackagesView['state'],
  t: Translate,
  readyDetail: (figures: PackageFigures) => string,
): string | undefined {
  if (state.kind === 'failed') return t('purchasing.summary.tileError');
  if (state.kind === 'loading') return undefined;
  return readyDetail(packageFigures(state.packages.rows));
}

function shortDetail(figures: ReviewFigures, t: Translate): string | undefined {
  const { shortPercent, shortTolerancePercent } = figures;
  if (shortPercent === null) return undefined;
  if (shortTolerancePercent === null) {
    return t('purchasing.review.detail.shortPercent', { percent: shortPercent });
  }
  return t('purchasing.review.detail.shortPercentTolerance', {
    percent: shortPercent,
    tolerance: shortTolerancePercent,
  });
}

export interface ReviewTilesProps {
  /** The draft as the server saved it. */
  draft: GoodsReceiptDetail;
  /** The packages read the review shares with the receiving page. */
  packages: ReceivedPackagesView['state'];
}

/** The review's five figures: expected, received, short, quantity mismatch and damaged. */
export function ReviewTiles({ draft, packages }: ReviewTilesProps) {
  const t = useMessages();
  const figures = reviewFigures(draft.lines);
  const mismatchValue =
    packages.kind === 'ready'
      ? String(packageFigures(packages.packages.rows).beyondTolerance)
      : textOrDash(null);
  const hasShort = figures.short.length > 0;
  return (
    <KpiTiles>
      <KpiTile
        label={t('purchasing.review.tile.expected')}
        value={totalsText(figures.expected)}
        detail={packageDetail(packages, t, ({ declared }) =>
          t('purchasing.review.detail.declared', { count: declared }),
        )}
      />
      <KpiTile
        label={t('purchasing.review.tile.received')}
        value={totalsText(figures.received)}
        detail={packageDetail(packages, t, ({ weighed, declared }) =>
          t('purchasing.review.detail.weighed', { weighed, declared }),
        )}
      />
      <KpiTile
        label={t('purchasing.review.tile.short')}
        value={totalsText(figures.short)}
        valueTone={hasShort ? 'negative' : undefined}
        detail={shortDetail(figures, t)}
        detailTone={hasShort ? 'negative' : undefined}
      />
      <KpiTile
        label={t('purchasing.review.tile.mismatch')}
        value={mismatchValue}
        detail={packageDetail(packages, t, () => t('purchasing.review.detail.mismatch'))}
      />
      <KpiTile
        label={t('purchasing.review.tile.damaged')}
        value={totalsText(figures.damaged)}
        detail={t('purchasing.review.detail.damaged', { count: figures.damagedCount })}
      />
    </KpiTiles>
  );
}
