import { useRef, useState } from 'react';
import type { ProductionOrder } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { FieldApi, Reachability } from '@loomtiq/mobile-kit';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';
import type { ReadDateNow } from '../putaway/putaway-queue';
import { readOrder } from './order-reads';
import { useKeptSend, type KeptSend, type Prepared, type SendTarget } from './use-kept-send';
import { useScans, type ScanOutcome } from './use-scans';

/** What a person has scanned and entered so far. It always starts with the order. */
export interface OrderWork {
  order: ProductionOrder | undefined;
}

/** One kind of work at an order, such as dispensing: what its scans mean and where its command goes. */
export interface OrderTask<Work extends OrderWork, Command, Result> extends SendTarget<
  Command,
  Work,
  Result
> {
  nothingScanned: Work;
  /** Reads what a code names for the work so far. It gives every failure as a notice. */
  scan: (api: FieldApi, work: Work, code: string) => Promise<ScanOutcome<Work>>;
  /** What stays after a refused scan. */
  afterRefusedScan: (now: Work) => Work;
  /** The work after its command was saved, ready for the next one. Without a result an earlier send was saved. */
  afterSaved: (now: Work, result: Result | undefined) => Work;
}

const LOCKED_WORDS: MessageKey = 'production.dispense.locked';

/** What the person has done so far. It starts with a send of theirs that has no answer yet, if there is one. */
function useOrderWork<Work extends OrderWork, Command, Result>(
  { kept, nothingScanned }: OrderTask<Work, Command, Result>,
  employeeCode: string,
) {
  const api = useFieldApi();
  const [work, setWork] = useState<Work>(() => kept.get(employeeCode)?.work ?? nothingScanned);
  /** Counts the sends: a read of the order that started before the newest one has older totals. */
  const sends = useRef(0);

  /** The limits and totals may have changed. Without an answer the old ones stay, because the server judges. */
  const rereadOrder = () => {
    const orderId = work.order?.orderId;
    if (orderId === undefined) {
      return;
    }
    const sendsBefore = sends.current;
    readOrder(api, orderId).then(
      (order) =>
        setWork((now) =>
          now.order?.orderId === orderId && sendsBefore === sends.current ? { ...now, order } : now,
        ),
      // The connection strip already reports a failed call.
      () => undefined,
    );
  };
  return { work, setWork, sends, rereadOrder };
}

/** The last command that was saved. Without a result the server said only that an earlier send was. */
export interface LastSaved<Command, Work, Result> {
  sent: KeptSend<Command, Work>;
  result: Result | undefined;
}

/** One person's work at an order: its scans, and the sends that post it. */
export function useOrderTask<Work extends OrderWork, Command, Result>(
  task: OrderTask<Work, Command, Result>,
  { connection, employeeCode }: { connection: Reachability; employeeCode: string },
) {
  const { work, setWork, sends, rereadOrder } = useOrderWork(task, employeeCode);
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    task.kept.has(employeeCode) ? wordsNotice(task.words.unknown) : undefined,
  );
  const [lastSaved, setLastSaved] = useState<LastSaved<Command, Work, Result>>();
  const { isSending, sending, unanswered, send } = useKeptSend(task, {
    keptUnder: employeeCode,
    onSaved: (sent, result) => {
      setLastSaved({ sent, result });
      setWork((now) => task.afterSaved(now, result));
      if (result === undefined) {
        rereadOrder();
      }
    },
    onRefused: rereadOrder,
    setNotice,
  });
  const { dropScan, ...scans } = useScans<Work>({
    connection,
    lockedBy: () => {
      if (isSending.current) {
        return wordsNotice('floor.receive.off.sending');
      }
      return unanswered === undefined ? undefined : wordsNotice(LOCKED_WORDS);
    },
    scan: (api, code) => task.scan(api, work, code),
    goOn: setWork,
    afterRefusedScan: task.afterRefusedScan,
    setNotice,
  });

  return {
    ...scans,
    work,
    setWork,
    notice,
    setNotice,
    lastSaved,
    sending,
    resend: unanswered !== undefined,
    startOver: () => {
      dropScan();
      setNotice(undefined);
      setWork(task.nothingScanned);
    },
    confirm: (
      readDateNow: ReadDateNow,
      prepare: (businessDate: string) => Prepared<Command, Work>,
    ) => {
      sends.current += 1;
      return send(readDateNow, prepare);
    },
  };
}
