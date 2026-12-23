import { useCallback, useRef, useState } from 'react';
import {
  inventoryCommandLimits,
  inventoryReadLimits,
  raiseMaterialRequestCommandSchema,
  type RaiseMaterialRequestCommand,
  type RaiseMaterialRequestResult,
  type RequestableItem,
} from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId, useLoaded } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { RaiseApi } from './material-request-api';

export interface LineDraft {
  /** Tells the lines apart while they are added and removed; never sent. */
  key: number;
  itemId: string;
  /** What the user typed: a decimal string, checked by the contract before it is sent. */
  quantity: string;
}

/** The problems to show, by where they show: a header field, `lines`, or `item:<index>` and `quantity:<index>`. */
export type Problems = Readonly<Record<string, string>>;

export const lineProblemKey = (field: 'item' | 'quantity', index: number) => `${field}:${index}`;

type Messages = ReturnType<typeof useMessages>;

/** The unit a line is entered in: its item's base unit, or undefined while no item is chosen. */
export function unitOf(items: readonly RequestableItem[], itemId: string): string | undefined {
  return items.find((item) => item.itemId === itemId)?.baseUnit;
}

/** Reads the first page of items the request may ask for. */
export function useRequestableItems(api: RaiseApi) {
  const load = useCallback(
    async (): Promise<readonly RequestableItem[]> =>
      (await api.requestableItems({ pageSize: inventoryReadLimits.pageSizeMax })).rows,
    [api],
  );
  return useLoaded(load);
}

type Placed = [problemKey: string, words: string];

function describeLineIssue(path: readonly PropertyKey[], t: Messages): Placed | null {
  const [, index, field, detail] = path;
  if (typeof index !== 'number') {
    return null;
  }
  // A line with no item also has no unit, so the one problem is shown at the item.
  if (field === 'itemId' || detail === 'unit') {
    return [lineProblemKey('item', index), t('inventory.raise.error.item')];
  }
  return field === 'quantity'
    ? [lineProblemKey('quantity', index), t('inventory.raise.error.quantity')]
    : null;
}

/** The lines as a whole: the duplicate rule (custom), too many lines (too_big), none (too_small). */
function describeLinesIssue(code: string, t: Messages): Placed | null {
  const words: Partial<Record<string, string>> = {
    custom: t('inventory.raise.error.duplicate'),
    too_big: t('inventory.raise.error.tooManyLines', { max: inventoryCommandLimits.linesMax }),
    too_small: t('inventory.raise.error.noLines'),
  };
  const found = words[code];
  return found === undefined ? null : ['lines', found];
}

/** Where the issue shows on the screen, or null when no field shows it. */
export function describeIssue(
  issue: { path: readonly PropertyKey[]; code: string },
  t: Messages,
): Placed | null {
  const [head] = issue.path;
  if (head === 'lines') {
    return issue.path.length === 1
      ? describeLinesIssue(issue.code, t)
      : describeLineIssue(issue.path, t);
  }
  const headerWords: Partial<Record<string, string>> = {
    toLocationId: t('inventory.raise.error.place'),
    neededBy: t('inventory.raise.error.neededBy'),
    note: t('inventory.raise.error.noteTooLong', { max: inventoryCommandLimits.noteLength }),
  };
  if (typeof head !== 'string') {
    return null;
  }
  const words = headerWords[head];
  return words === undefined ? null : [head, words];
}

interface Header {
  toLocationId: string;
  neededBy: string;
  note: string;
}

/** What the user has typed: the header and the lines, and how they change. */
function useDraft(today: () => string) {
  const lastLineKey = useRef(0);
  const newLine = (): LineDraft => {
    lastLineKey.current += 1;
    return { key: lastLineKey.current, itemId: '', quantity: '' };
  };
  const blankHeader = (): Header => ({ toLocationId: '', neededBy: today(), note: '' });
  const [header, setHeader] = useState(blankHeader);
  const [lines, setLines] = useState<readonly LineDraft[]>(() => [newLine()]);

  return {
    header,
    lines,
    changeHeader: (change: Partial<Header>) => {
      setHeader({ ...header, ...change });
    },
    changeLine: (key: number, change: Partial<LineDraft>) => {
      setLines(lines.map((line) => (line.key === key ? { ...line, ...change } : line)));
    },
    addLine: () => {
      setLines([...lines, newLine()]);
    },
    removeLine: (key: number) => {
      setLines(lines.filter((line) => line.key !== key));
    },
  };
}

/** Everything the command carries except its id; a blank note is left out. */
function raiseBody(options: {
  header: Header;
  lines: readonly LineDraft[];
  items: readonly RequestableItem[];
  businessDate: string;
}) {
  const { header, lines, items, businessDate } = options;
  return {
    businessDate,
    forDocument: null,
    neededBy: header.neededBy,
    toLocationId: header.toLocationId,
    ...(header.note === '' ? {} : { note: header.note }),
    lines: lines.map((line) => ({
      itemId: line.itemId,
      variantId: null,
      quantity: {
        value: line.quantity,
        unit: unitOf(items, line.itemId) ?? '',
      },
    })),
  };
}

/** The form's values, and the one raise command that sends them. */
export function useRaiseMaterialRequest(api: RaiseApi, items: readonly RequestableItem[]) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: 'inventory.raiseMaterialRequest',
    schema: raiseMaterialRequestCommandSchema,
  });
  const today = () => branchPlainDate(new Date(), timeZone);
  const draft = useDraft(today);
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [raised, setRaised] = useState<RaiseMaterialRequestResult | null>(null);

  async function raise() {
    if (held !== null) {
      await sendRaise(held);
      return;
    }
    const body = raiseBody({ ...draft, items, businessDate: today() });
    const command = raiseMaterialRequestCommandSchema.safeParse({
      commandId: ids.commandIdFor(JSON.stringify(body)),
      ...body,
    });
    if (!command.success) {
      const placed = command.error.issues.map((issue) => describeIssue(issue, t));
      setProblems(Object.fromEntries(placed.flatMap((found) => (found === null ? [] : [found]))));
      // An issue no field shows must still stop the send in plain words.
      setFailure(placed.includes(null) ? t('inventory.raise.error.invalid') : null);
      return;
    }
    await sendRaise(command.data);
  }

  async function sendRaise(command: RaiseMaterialRequestCommand) {
    setProblems({});
    setFailure(null);
    setIsBusy(true);
    try {
      setRaised(await send(command, (sent) => api.raise(sent)));
      ids.finish();
    } catch (error) {
      setFailure(error instanceof InventoryCommandFailure ? error.message : notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  function drop() {
    dropOffer();
    setFailure(null);
  }

  const isLocked = isBusy || held !== null;
  return { ...draft, problems, failure, isBusy, isLocked, raised, raise, offer, drop };
}

export type RaiseFormState = ReturnType<typeof useRaiseMaterialRequest>;
