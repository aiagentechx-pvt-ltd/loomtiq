import { useRef, useState } from 'react';
import {
  useHeldCommand,
  useIntentCommandId,
  type CommandPlace,
  type HeldCommandOffer,
} from '@loomtiq/ui/form';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export interface PackageCommandState<Command> {
  /** Why the last command was not saved, or was saved but could not be shown, with its package. */
  failed: { packageId: string; message: string } | null;
  /** The command whose result is not known. Until it is, no other package can be sent one. */
  held: Command | null;
  /** The held command when it was sent before the screen opened, or one too old to send again. */
  offer: HeldCommandOffer | null;
  isBusy: boolean;
  dropOffer: () => void;
}

type Refused = { ok: false; failure: WriteFailureBody };

interface PackageCommandArgs<Command, Saved> {
  /** Where the held command is kept in the browser; undefined until there is a draft. */
  place: CommandPlace<Command> | undefined;
  post: (command: Command) => Promise<Saved | Refused>;
  /** The command counts as running until this is done. */
  onSaved: (command: Command, saved: Saved) => void | Promise<void>;
}

/** Sends one command about one package of the receipt, and holds it while its result is not known. */
export function usePackageCommand<
  Command extends { packageId: string },
  Saved extends { ok: true },
>({ place, post, onSaved }: PackageCommandArgs<Command, Saved>) {
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand(place);
  const ids = useIntentCommandId();
  const sending = useRef(false);
  const [isBusy, setIsBusy] = useState(false);
  const [failed, setFailed] = useState<PackageCommandState<Command>['failed']>(null);

  /** True once the server took it. A second press while one is on its way sends nothing. */
  async function sendCommand(command: Command): Promise<boolean> {
    if (sending.current) {
      return false;
    }
    sending.current = true;
    setIsBusy(true);
    const { packageId } = command;
    try {
      const answer = await send(command, post);
      if (!answer.ok) {
        setFailed({ packageId, message: answer.failure.message });
        return false;
      }
      setFailed(null);
      ids.finish();
      await onSaved(command, answer);
      return true;
    } catch (error) {
      setFailed({ packageId, message: notJudgedWords(error) });
      return false;
    } finally {
      sending.current = false;
      setIsBusy(false);
    }
  }

  function drop() {
    dropOffer();
    setFailed(null);
  }

  return {
    failed,
    setFailed,
    held,
    offer,
    isBusy,
    dropOffer: drop,
    commandIdFor: ids.commandIdFor,
    sendCommand,
    sendHeld: async () => (held === null ? false : sendCommand(held)),
  };
}
