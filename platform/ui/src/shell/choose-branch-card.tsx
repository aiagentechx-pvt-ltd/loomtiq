import { useMessages } from '../provider/use-ui';
import type { ChooseBranchOption } from './choose-branch-page';
import './shell.css';

interface BranchCardProps {
  branch: ChooseBranchOption;
  /** Disabled while a branch opens. */
  disabled: boolean;
  /** This is the branch that is opening. */
  opening: boolean;
  onOpen: () => void;
}

/** One branch the person may open: a single button, so one click or Enter opens it. */
export function BranchCard({ branch, disabled, opening, onOpen }: BranchCardProps) {
  const t = useMessages();
  const detailsId = `branch-${branch.id}-details`;
  const action = opening
    ? t('shell.chooseBranch.opening', { name: branch.name })
    : t('shell.chooseBranch.open.named', { name: branch.name });
  return (
    <button
      type="button"
      className="lq-branch-card"
      disabled={disabled}
      aria-label={action}
      aria-describedby={detailsId}
      onClick={onOpen}
    >
      <span className="lq-branch-card-name">{branch.name}</span>
      <span id={detailsId} className="lq-branch-card-details">
        {[`${t('shell.chooseBranch.code')} ${branch.code}`, branch.division]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <span className="lq-branch-card-action" aria-hidden="true">
        {action}
        {opening ? null : ' →'}
      </span>
    </button>
  );
}
