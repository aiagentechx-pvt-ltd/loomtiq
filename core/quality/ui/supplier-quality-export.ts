import type { QualityTrend, SupplierQuality } from '@loomtiq/contracts';
import { toCsv } from '@loomtiq/csv';
import type { MessageKey } from '@loomtiq/ui/shell';
import {
  averageText,
  defectsEmptyKey,
  defectShares,
  lateStartText,
  limitText,
  measuredTiles,
  percentText,
  periodText,
  scoreText,
  suppliersEmptyKey,
  supplierText,
  waitingTiles,
  weeksEmptyKey,
  type Messages,
  type QualityTile,
} from './supplier-quality-figures';
import type { QualityPart, SupplierQualityReport } from './use-supplier-quality';

/** Nothing to measure, never 0. */
const NO_FIGURE = '';
const PERCENT = '%';
const EMPTY_LINE: string[] = [];

export interface SupplierQualityExport {
  readonly branchName: string;
  readonly businessDate: string;
  readonly report: SupplierQualityReport;
}

function tileLine(t: Messages, { label, figure, unit, change, detail }: QualityTile): string[] {
  const units = { lots: t('quality.mis.export.lots'), percent: PERCENT, none: NO_FIGURE };
  const signedChange = change?.direction === 'down' ? `-${change.size}` : change?.size;
  return [label, figure ?? NO_FIGURE, units[unit], signedChange ?? NO_FIGURE, detail];
}

function tileLines(t: Messages, quality: SupplierQuality, supplierId?: string): string[][] {
  return [
    [
      t('quality.mis.export.measure'),
      t('quality.mis.export.value'),
      t('quality.mis.export.unit'),
      t('quality.mis.export.change'),
      t('quality.mis.export.note'),
    ],
    ...[...measuredTiles(t, quality, supplierId), ...waitingTiles(t)].map((tile) =>
      tileLine(t, tile),
    ),
  ];
}

function supplierLines(t: Messages, { suppliers, headlineMeasure }: SupplierQuality): string[][] {
  return [
    [
      t('quality.mis.column.supplier'),
      t('quality.mis.column.lots'),
      `${t('quality.mis.tile.firstPass')}, ${PERCENT}`,
      headlineMeasure?.label ?? t('quality.mis.average'),
      t('quality.mis.column.rejected'),
      t('quality.mis.column.score'),
      t('quality.mis.column.trend'),
    ],
    ...suppliers.map((row) => {
      const { lots, firstPass, headline } = row.figures.current;
      return [
        row.supplier.name,
        String(lots.inspected),
        percentText(firstPass.passed, firstPass.decided) ?? NO_FIGURE,
        averageText(headline.average, headlineMeasure) ?? NO_FIGURE,
        String(lots.rejected),
        scoreText(row) ?? NO_FIGURE,
        row.trend === null ? NO_FIGURE : t(`quality.mis.trend.${row.trend}`),
      ];
    }),
  ];
}

function weekLines(t: Messages, { headlineMeasure, limit, weeks }: QualityTrend): string[][] {
  return [
    [
      t('quality.mis.export.week'),
      headlineMeasure?.label ?? t('quality.mis.average'),
      t('quality.mis.export.limit'),
    ],
    ...weeks.map(({ weekStartsOn, average }) => [
      weekStartsOn,
      averageText(average, headlineMeasure) ?? NO_FIGURE,
      limit === null ? NO_FIGURE : limitText(limit),
    ]),
  ];
}

function defectLines(t: Messages, { defects }: QualityTrend): string[][] {
  return [
    [
      t('quality.mis.export.defect'),
      t('quality.mis.export.defects'),
      `${t('quality.mis.defects.scope')}, ${PERCENT}`,
    ],
    ...defectShares(t, defects).map((share) => [share.label, String(share.defects), share.percent]),
  ];
}

interface ExportedCard<Value> {
  readonly title: MessageKey;
  readonly part: QualityPart<Value>;
  readonly linesOf: (value: Value) => string[][];
  /** The card's words when it has nothing to list. */
  readonly emptyKeyOf?: (value: Value) => MessageKey | null;
}

/** The lines of a card under its title. Nothing is exported while a part loads, so one without figures failed. */
function cardLines<Value>(
  t: Messages,
  { title, part, linesOf, emptyKeyOf }: ExportedCard<Value>,
): string[][] {
  const heading = [EMPTY_LINE, [t(title)]];
  if (part.read.kind !== 'ready') {
    return [...heading, [t('quality.mis.export.failed')]];
  }
  const emptyKey = emptyKeyOf?.(part.read.value) ?? null;
  return [...heading, ...(emptyKey === null ? linesOf(part.read.value) : [[t(emptyKey)]])];
}

/** What the figures cover: the branch, the day, the months and the supplier. */
function scopeLines(
  t: Messages,
  { branchName, businessDate, report }: SupplierQualityExport,
): string[][] {
  const { months, supplierId, suppliers } = report;
  const quality = suppliers.read.kind === 'ready' ? suppliers.read.value : null;
  const lateStart = quality && lateStartText(t, quality);
  return [
    [t('quality.mis.export.branch'), branchName],
    [t('quality.mis.export.businessDate'), businessDate],
    [t('quality.mis.period'), periodText(t, months)],
    [t('quality.mis.supplier'), supplierText(t, quality, supplierId)],
    ...(lateStart === null ? [] : [[lateStart]]),
  ];
}

/** The figures on the page as a file for a spreadsheet. */
export function supplierQualityCsv(t: Messages, input: SupplierQualityExport): string {
  const { suppliers, trend, supplierId } = input.report;
  const lines = [
    ...scopeLines(t, input),
    ...cardLines(t, {
      title: 'quality.mis.export.tiles',
      part: suppliers,
      linesOf: (quality) => tileLines(t, quality, supplierId),
    }),
    ...cardLines(t, {
      title: 'quality.mis.suppliers.title',
      emptyKeyOf: suppliersEmptyKey,
      part: suppliers,
      linesOf: (quality) => supplierLines(t, quality),
    }),
    ...cardLines(t, {
      title: 'quality.mis.export.weeks',
      emptyKeyOf: weeksEmptyKey,
      part: trend,
      linesOf: (weekly) => weekLines(t, weekly),
    }),
    ...cardLines(t, {
      title: 'quality.mis.defects.title',
      emptyKeyOf: defectsEmptyKey,
      part: trend,
      linesOf: (weekly) => defectLines(t, weekly),
    }),
  ];
  return toCsv(undefined, lines, { byteOrderMark: true });
}
