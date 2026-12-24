import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
} from 'react';
import type { useLoaded } from '@loomtiq/ui/form';
import {
  periodParts,
  type ExportedPart,
  type ExportRow,
  type FiguresOnPage,
  type ShownFigures,
} from './executive-export';

/** Undefined takes the part off the page. */
export type TellPage = (part: ExportedPart, shown: ShownFigures | undefined) => void;

const TellPageContext = createContext<TellPage | null>(null);

/** Hears from the tiles and cards inside it what they show. */
export function TellPageProvider({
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
    setFigures((previous) => ({ ...previous, [part]: shown }));
  }, []);
  /** Call it together with a change of the period: the tiles tell of their new read only later. */
  const awaitNewPeriod = () => {
    setFigures((previous) => {
      const shownPeriodParts = periodParts.filter((part) => previous[part] !== undefined);
      const waiting = shownPeriodParts.map((part) => [part, { kind: 'loading' }]);
      return { ...previous, ...Object.fromEntries(waiting) };
    });
  };
  const partsOnPage = Object.values(figures).filter((shown) => shown !== undefined);
  const isComplete = partsOnPage.length > 0 && partsOnPage.every(({ kind }) => kind !== 'loading');
  return { figures, tellPage, awaitNewPeriod, isComplete };
}

type PartRead<Value> = ReturnType<typeof useLoaded<Value>>;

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
      tellPage?.(part, undefined);
    };
  }, [tellPage, part, read]);
}
