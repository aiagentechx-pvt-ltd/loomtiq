import { useState } from 'react';
import {
  flagPackageIssueSchema,
  type FlagPackageIssueInput,
  type PackageIssue,
} from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import type { PackageIssueWriteResult, PurchasingReceivingApi } from './purchasing-read-api';
import { usePackageCommand, type PackageCommandState } from './use-package-command';

/** What the receiving session knows of the issues flagged on the draft's packages. */
export interface DraftPackageIssues {
  stored: readonly PackageIssue[];
  /** How many photos one more issue may take, after the receipt's other photos. */
  photoLimit: number;
  /** Reads the stored issues again. False when they could not be read. */
  reread: () => Promise<boolean>;
}

export interface FlagPackageIssue extends PackageCommandState<FlagPackageIssueInput> {
  issuesOf: (packageId: string) => readonly PackageIssue[];
  photoLimit: number;
  /** The package whose dialog is open; null for none. */
  openPackageId: string | null;
  openDialog: (packageId: string) => void;
  closeDialog: () => void;
  /** Sends the held flag again when there is one, else the reason and photos chosen. */
  flag: (chosen: { reasonCode: string; photoFileIds: string[] }) => Promise<void>;
  sendHeld: () => Promise<boolean>;
}

/** A refused flag says the reason the server gives at its field, such as a receipt already confirmed. */
function inPlainWords(answer: PackageIssueWriteResult): PackageIssueWriteResult {
  if (answer.ok) return answer;
  return { ok: false, failure: { ...answer.failure, message: refusalSentence(answer.failure) } };
}

/**
 * Flags an issue on one package of the draft. Each reason with its photos is one intent: a retry of
 * it keeps its command id. A flag is never changed, so the dialog closes once the server took it.
 */
export function useFlagPackageIssue(args: {
  api: PurchasingReceivingApi;
  /** Null until the draft exists; nothing is sent before that. */
  goodsReceiptId: string | null;
  issues: DraftPackageIssues;
}): FlagPackageIssue {
  const t = useMessages();
  const { api, goodsReceiptId, issues } = args;
  const [openPackageId, setOpenPackageId] = useState<string | null>(null);
  const { setFailed, commandIdFor, sendCommand, ...flagging } = usePackageCommand({
    place:
      goodsReceiptId === null
        ? undefined
        : { place: `purchasing.package-issue:${goodsReceiptId}`, schema: flagPackageIssueSchema },
    post: async (command: FlagPackageIssueInput) =>
      inPlainWords(await api.flagPackageIssue(command)),
    onSaved: async ({ packageId }) => {
      await showStored(packageId);
      setOpenPackageId(null);
    },
  });

  async function showStored(packageId: string) {
    if (!(await issues.reread())) {
      setFailed({ packageId, message: t('purchasing.packageIssue.savedNotShown') });
    }
  }

  /** The dialog stays while its flag is on its way, so the answer is shown where it belongs. */
  function changeDialog(packageId: string | null) {
    if (flagging.isBusy) {
      return;
    }
    if (flagging.held === null) {
      setFailed(null);
    }
    setOpenPackageId(packageId);
  }

  async function flag(chosen: { reasonCode: string; photoFileIds: string[] }) {
    if (flagging.held !== null) {
      await flagging.sendHeld();
      return;
    }
    if (goodsReceiptId === null || openPackageId === null) {
      return;
    }
    const intent = [openPackageId, chosen.reasonCode, ...chosen.photoFileIds].join(':');
    await sendCommand({
      commandId: commandIdFor(intent),
      goodsReceiptId,
      packageId: openPackageId,
      ...chosen,
    });
  }

  return {
    ...flagging,
    issuesOf: (packageId) => issues.stored.filter((issue) => issue.packageId === packageId),
    photoLimit: issues.photoLimit,
    openPackageId,
    openDialog: changeDialog,
    closeDialog: () => changeDialog(null),
    flag,
  };
}
