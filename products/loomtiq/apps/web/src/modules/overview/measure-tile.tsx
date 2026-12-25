import { useState, type ComponentProps } from 'react';
import { KpiTile, textOrDash, useLoaded } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { ExportedPart, ExportRow } from './executive-export';
import { useExportedPart } from './exported-figures';

export type Translate = ReturnType<typeof useMessages>;
export type TileFigures = Pick<
  ComponentProps<typeof KpiTile>,
  'value' | 'delta' | 'detail' | 'detailTone'
>;

/**
 * One read of the tiles, and a way to run it again. Wrap `load` in `useCallback`, as `useLoaded` asks.
 * Not the page's `useRetry`: that mounts a card anew, and the tile the person pressed would lose the focus.
 */
export function useMeasures<Measures>(load: () => Promise<Measures>) {
  const [retried, setRetried] = useState({ load, run: load });
  // Another period brings a new `load`; a retry of the period before it no longer counts.
  const isRetryOfThisRead = retried.load === load;
  const read = useLoaded(isRetryOfThisRead ? retried.run : load);
  const retry = () => {
    // `useLoaded` reads again when it gets a new function.
    setRetried({ load, run: () => load() });
  };
  return { read, retry };
}

interface MeasureTileProps<Measures> {
  part: ExportedPart;
  labelKey: MessageKey;
  measures: ReturnType<typeof useMeasures<Measures>>;
  figuresOf: (t: Translate, measures: Measures) => TileFigures;
  /** The same figures for the export. */
  rowsOf: (t: Translate, measures: Measures) => readonly ExportRow[];
  onOpen: () => void;
}

/** A second press on Try again lands on a tile that is loading by then. It must not leave the page. */
const ignorePress = () => undefined;

/** One measure. It is a button in every state, so a person who tries again keeps the focus. */
export function MeasureTile<Measures>({
  part,
  labelKey,
  measures: { read, retry },
  figuresOf,
  rowsOf,
  onOpen,
}: MeasureTileProps<Measures>) {
  const t = useMessages();
  useExportedPart(part, read, (measures) => rowsOf(t, measures));
  const label = t(labelKey);
  if (read.kind === 'ready') {
    return <KpiTile label={label} {...figuresOf(t, read.value)} onOpen={onOpen} />;
  }
  if (read.kind === 'loading') {
    return (
      <KpiTile
        label={label}
        value={textOrDash(null)}
        detail={t('list.loading')}
        onOpen={ignorePress}
      />
    );
  }
  return (
    <KpiTile
      label={label}
      value={textOrDash(null)}
      detail={t('overview.executive.tile.failed')}
      detailTone="negative"
      onOpen={retry}
    />
  );
}

const statusKeys = {
  loading: 'overview.executive.tiles.loading',
  failed: 'overview.executive.tiles.failed',
  ready: 'overview.executive.tiles.ready',
} as const satisfies Record<string, MessageKey>;

/** Says to a screen reader how one read of the tiles went. */
export function ReadStatus({
  kind,
  subjectKey,
}: {
  kind: keyof typeof statusKeys;
  subjectKey: MessageKey;
}) {
  const t = useMessages();
  return (
    <span role="status" className="lq-sr-only">
      {t(statusKeys[kind], { subject: t(subjectKey) })}
    </span>
  );
}

interface OneMeasureTileProps<Measures> extends Omit<MeasureTileProps<Measures>, 'measures'> {
  /** Wrap it in `useCallback`, as `useLoaded` asks. */
  load: () => Promise<Measures>;
}

/** A tile with a read of its own. */
export function OneMeasureTile<Measures>({ load, ...tile }: OneMeasureTileProps<Measures>) {
  const measures = useMeasures(load);
  return (
    <>
      <MeasureTile measures={measures} {...tile} />
      <ReadStatus kind={measures.read.kind} subjectKey={tile.labelKey} />
    </>
  );
}
