import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
} from 'react';
import type { ExportedPart, ExportRow, FiguresOnPage, ShownFigures } from './executive-export';

/** Null takes the part off the page. */
export type TellPage = (part: ExportedPart, shown: ShownFigures | null) => void;

const TellPageContext = createContext<TellPage | null>(null);

/** Hears from the tiles and cards inside it what they show. */
export function ExportedFigures({
  tellPage,
  children,
}: {
  tellPage: TellPage;
  children: ReactNode;
}) {
  return <TellPageContext value={tellPage}>{children}</TellPageContext>;
}

/** The figures on the page now, when the last of them came, and whether all have loaded or failed. */
export function useFiguresOnPage() {
  const [figures, setFigures] = useState<FiguresOnPage>({});
  const [readAt, setReadAt] = useState(() => new Date());
  const tellPage = useCallback<TellPage>((part, shown) => {
    setFigures((previous) => ({ ...previous, [part]: shown ?? undefined }));
    if (shown?.kind === 'ready') {
      setReadAt(new Date());
    }
  }, []);
  const partsOnPage = Object.values(figures).filter((shown) => shown !== undefined);
  const isComplete = partsOnPage.length > 0 && partsOnPage.every(({ kind }) => kind !== 'loading');
  return { figures, readAt, tellPage, isComplete };
}

type PartRead<Value> = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; value: Value };

/**
 * Tells the page what this tile or card shows, for the export. It is taken off when it leaves the
 * page. `read` keeps its identity until the read changes, as the one of `useLoaded` does.
 */
export function useExportedPart<Value>(
  part: ExportedPart,
  read: PartRead<Value>,
  rowsOf: (value: Value) => readonly ExportRow[],
): void {
  const tellPage = useContext(TellPageContext);
  const shownOf = useEffectEvent((current: PartRead<Value>): ShownFigures =>
    current.kind === 'ready' ? { kind: 'ready', rows: rowsOf(current.value) } : current,
  );
  useEffect(() => {
    tellPage?.(part, shownOf(read));
    return () => {
      tellPage?.(part, null);
    };
  }, [tellPage, part, read]);
}
