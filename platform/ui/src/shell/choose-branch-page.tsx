import { useEffect, useRef, useState } from 'react';
import { useMessages } from '../provider/use-ui';
import { BranchStepFooterBar, type BranchStepFooter } from './branch-step-frame';
import { BranchTopBar } from './branch-top-bar';
import { ChooseBranchList } from './choose-branch-list';
import { ChooseBranchNotice } from './choose-branch-notice';
import './shell.css';

/** A branch the person may work in. `division` is the visible division above it, if any. */
export interface ChooseBranchOption {
  id: string;
  code: string;
  name: string;
  division?: string | null;
}

export interface ChooseBranchPageProps extends BranchStepFooter {
  /** The signed-in person, shown with "Sign out". */
  employee: { name: string; code: string };
  /** The branches to choose from, in the order to show them. */
  branches: readonly ChooseBranchOption[];
  /**
   * Opens the chosen branch. `makeDefault` is true when the person asked for it to be their default
   * branch. The page shows the branch as opening until `opening` clears.
   */
  onOpen: (branchId: string, choice: { makeDefault: boolean }) => void;
  onSignOut: () => void;
  /** The branch being opened. Every card is disabled meanwhile. */
  opening?: string | null;
  /** A branch taken off the person's list while the page was open. */
  lost?: { name: string } | null;
  /** The last open did not finish, for a reason other than the branch being taken away. */
  failed?: boolean;
  /** Why the chosen branch could not be saved as the default. The branch did not open. */
  defaultNotSaved?: string | null;
  /** At this many branches or more the list gets a search field. */
  searchFrom?: number;
}

/**
 * The branch step after sign-in: the person has several branches and
 * none is their default, so they choose the one this tab works in. The page sends nothing itself.
 */
export function ChooseBranchPage({
  employee,
  branches,
  onOpen,
  onSignOut,
  opening = null,
  lost = null,
  failed = false,
  defaultNotSaved = null,
  searchFrom = 8,
  ...footer
}: ChooseBranchPageProps) {
  const t = useMessages();
  const [makeDefault, setMakeDefault] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);
  const busy = opening !== null;
  const [firstName = ''] = employee.name.trim().split(/\s+/);

  // A lost branch, a failed open or an unsaved default is said first, so focus goes to it.
  useEffect(() => {
    if (lost || failed || defaultNotSaved) {
      alertRef.current?.focus();
    }
  }, [lost, failed, defaultNotSaved]);

  return (
    <div className="lq-sign-in lq-choose-branch lq-choose-branch-page">
      <BranchTopBar employee={employee} onSignOut={onSignOut} busy={busy} />
      <main className="lq-choose-branch-main">
        <div className="lq-choose-branch-greeting">
          <h1>{t('shell.chooseBranch.title', { name: firstName })}</h1>
          <p>{t('shell.chooseBranch.lead', { count: branches.length })}</p>
        </div>
        <ChooseBranchNotice
          ref={alertRef}
          lost={lost}
          failed={failed}
          defaultNotSaved={defaultNotSaved}
        />
        <ChooseBranchList
          branches={branches}
          searchFrom={searchFrom}
          opening={opening}
          onOpen={(branchId) => onOpen(branchId, { makeDefault })}
        />
        {branches.length > 1 ? (
          <label className="lq-choose-branch-default">
            <input
              type="checkbox"
              checked={makeDefault}
              disabled={busy}
              onChange={(event) => setMakeDefault(event.target.checked)}
            />
            <span>{t('shell.chooseBranch.makeDefault')}</span>
          </label>
        ) : null}
      </main>
      <BranchStepFooterBar {...footer} />
    </div>
  );
}
