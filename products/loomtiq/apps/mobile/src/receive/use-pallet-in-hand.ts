import { useState } from 'react';
import type { PalletInHand } from './receive-pallets';

/** The pallet being filled, also by a batch, a new pallet waiting for its type, and the question before it is closed. */
export function usePalletInHand() {
  const [inHand, setInHand] = useState<PalletInHand>();
  const [choosingFor, setChoosingFor] = useState<string>();
  const [closing, setClosing] = useState(false);
  const [batchPallet, setBatchPallet] = useState<PalletInHand>();
  return {
    inHand,
    choosingFor,
    closing,
    /** The pallet that the camera scans many packages onto; it stays while the batch is open, also when the server closed it. */
    batchPallet,
    startBatch: () => setBatchPallet(inHand),
    endBatch: () => setBatchPallet(undefined),
    setInHand,
    setChoosingFor,
    setClosing,
    takeAnother: () => {
      setInHand(undefined);
      setChoosingFor(undefined);
      setClosing(false);
    },
    /** A pallet is taken up: a question about the type of a new one is no longer asked. */
    takeUp: (pallet: PalletInHand) => {
      setInHand(pallet);
      setChoosingFor(undefined);
    },
    choosePalletType: (typeKey: string) => {
      if (choosingFor !== undefined) setInHand({ code: choosingFor, typeKey });
      setChoosingFor(undefined);
    },
  };
}
