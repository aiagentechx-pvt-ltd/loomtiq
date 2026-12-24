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
type TellPage = (part: ExportedPart, shown: ShownFigures | null) => void;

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

/** The figures that are on the page now, and whether all of them have loaded or failed. */
export function useFiguresOnPage() {
  const [figures, setFigures] = useState<FiguresOnPage>({});
  const tellPage = useCallback<TellPage>((part, shown) => {
    setFigures((previous) => ({ ...previous, [part]: shown ?? undefined }));
  }, []);
  const shown = Object.values(figures).filter((part) => part !== undefined);
  const isComplete = shown.length > 0 && shown.every(({ kind }) => kind !== 'loading');
  return { figures, tellPage, isComplete };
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
