import { toCsv } from '@loomtiq/csv';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { Translate } from './measure-tile';

/** One line of the file. Every number is a plain decimal, and its unit stands beside it. */
export interface ExportRow {
  measure: string;
  /** Empty when there was nothing to measure. */
  value: string;
  unit: string;
  /** The same figure for the period before; left out for a figure without one. */
  previous?: string;
}

const tilesSectionKey = 'overview.executive.export.tiles';

/** The tiles and cards that can be on the page, in the order of the file. */
const exportedParts = [
  { part: 'dockToStock', section: tilesSectionKey, name: 'overview.executive.tile.dockToStock' },
  { part: 'sameDay', section: tilesSectionKey, name: 'overview.executive.tile.sameDay' },
  { part: 'firstPass', section: tilesSectionKey, name: 'overview.executive.tile.firstPass' },
  { part: 'stockOnHold', section: tilesSectionKey, name: 'overview.executive.tile.stockOnHold' },
  {
    part: 'recordAccuracy',
    section: tilesSectionKey,
    name: 'overview.executive.tile.recordAccuracy',
  },
  { part: 'postings', section: tilesSectionKey, name: 'overview.executive.tile.postings' },
  {
    part: 'weeks',
    section: 'overview.executive.trend.title',
    name: 'overview.executive.trend.title',
  },
  {
    part: 'pipeline',
    section: 'overview.executive.pipeline.title',
    name: 'overview.executive.pipeline.title',
  },
  {
    part: 'stockByState',
    section: 'inventory.shareByState.title',
    name: 'inventory.shareByState.title',
  },
  {
    part: 'decisions',
    section: 'overview.executive.decisions.title',
    name: 'overview.executive.decisions.title',
  },
] as const satisfies readonly { part: string; section: MessageKey; name: MessageKey }[];

export type ExportedPart = (typeof exportedParts)[number]['part'];

/** The parts that are read again for another period. */
export const periodParts = [
  'dockToStock',
  'sameDay',
  'firstPass',
  'recordAccuracy',
] as const satisfies readonly ExportedPart[];

/** What a tile or card shows at this moment. */
export type ShownFigures =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rows: readonly ExportRow[] };

export type FiguresOnPage = Readonly<Partial<Record<ExportedPart, ShownFigures>>>;

export interface ExecutiveExport {
  branchName: string;
  /** Left out when nothing on the page follows the period. */
  periodName?: string;
  businessDate: string;
  figures: FiguresOnPage;
}

function linesOf(
  t: Translate,
  figures: FiguresOnPage,
  { part, section, name }: (typeof exportedParts)[number],
): string[][] {
  const shown = figures[part];
  if (shown === undefined) {
    return [];
  }
  // Nothing is exported while a part still loads, so a part without figures has failed.
  if (shown.kind !== 'ready') {
    return [[t(section), t(name), t('overview.executive.export.failed')]];
  }
  return shown.rows.map(({ measure, value, unit, previous }) => [
    t(section),
    measure,
    value,
    unit,
    previous ?? '',
  ]);
}

/** The figures on the page as a file for a spreadsheet: what they cover, then one line for each. */
export function executiveCsv(t: Translate, page: ExecutiveExport): string {
  const { branchName, periodName, businessDate, figures } = page;
  const lines = [
    [t('overview.executive.export.branch'), branchName],
    ...(periodName === undefined ? [] : [[t('overview.executive.period'), periodName]]),
    [t('overview.executive.export.businessDate'), businessDate],
    [],
    [
      t('overview.executive.export.section'),
      t('overview.executive.export.measure'),
      t('overview.executive.export.value'),
      t('overview.executive.export.unit'),
      t('overview.executive.export.previous'),
    ],
    ...exportedParts.flatMap((exported) => linesOf(t, figures, exported)),
  ];
  return toCsv(undefined, lines, { byteOrderMark: true });
}
