import { Button } from 'antd';
import { useMessages } from '../provider/use-ui';
import { BranchStepLogo, initials } from './branch-step-frame';
import './shell.css';

interface BranchTopBarProps {
  employee: { name: string; code: string };
  onSignOut: () => void;
  /** Sign out is held while something is being sent. */
  busy: boolean;
}

/** The bar above the branch cards: the product, the signed-in person, and "Sign out". */
export function BranchTopBar({ employee, onSignOut, busy }: BranchTopBarProps) {
  const t = useMessages();
  return (
    <header className="lq-branch-top-bar">
      <BranchStepLogo />
      <div className="lq-branch-top-bar-person">
        <span className="lq-sign-in-avatar" aria-hidden="true">
          {initials(employee.name)}
        </span>
        <div className="lq-branch-top-bar-name">
          <strong>{employee.name}</strong>
          <span>{t('shell.signIn.employeeCode', { code: employee.code })}</span>
        </div>
      </div>
      <Button onClick={onSignOut} disabled={busy}>
        {t('shell.chooseBranch.signOut')}
      </Button>
    </header>
  );
}
