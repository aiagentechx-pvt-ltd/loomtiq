import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { StockLine } from '@loomtiq/contracts';
import { findInspectionRequestId, type InspectionLookup } from './stock-inspection';

const WORKLIST_PATH = '/quality/worklist';

/** Ways to the inspection that decides a line: its own request, or the worklist. */
export function useOpenInspection(apis: InspectionLookup) {
  const navigate = useNavigate();
  const latestLine = useRef<StockLine | null>(null);
  // A lookup that ends after the person left the page must not take them to quality.
  useEffect(
    () => () => {
      latestLine.current = null;
    },
    [],
  );

  const openWorklist = () => void navigate(WORKLIST_PATH);

  /** Opens the request that decides the line, or the worklist when no single request is found. */
  async function openRequestOf(line: StockLine) {
    // A second press while the lookup runs must not start another one.
    if (latestLine.current === line) return;
    latestLine.current = line;
    let path = WORKLIST_PATH;
    try {
      const requestId = await findInspectionRequestId(apis, line);
      if (requestId !== undefined) path = `/quality/requests/${requestId}`;
    } catch {
      // The worklist also leads to the request, so a failed lookup does not stop the person.
    }
    if (latestLine.current !== line) return;
    latestLine.current = null;
    void navigate(path);
  }

  return { openWorklist, openRequestOf };
}
