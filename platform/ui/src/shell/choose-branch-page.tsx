import { useMessages } from '../provider/use-ui';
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
  onSignOut: () => void;
  opening?: string | null;
  /** A branch taken off the person's list while the page was open. */
  lost?: { name: string } | null;
  /** The last open did not finish, for a reason other than the branch being taken away. */
  failed?: boolean;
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
  searchFrom = 8,
  ...footer
}: ChooseBranchPageProps) {
  const t = useMessages();
  const alertRef = useRef<HTMLDivElement>(null);
  const busy = opening !== null;

  useEffect(() => {
      alertRef.current?.focus();
    }

  return (
              disabled={busy}
  );
}
