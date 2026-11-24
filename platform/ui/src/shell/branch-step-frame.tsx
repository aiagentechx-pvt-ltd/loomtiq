import { Button } from 'antd';
import type { ReactNode } from 'react';
import { useMessages } from '../provider/use-ui';
import './shell.css';

/** The footer facts every branch-step page can show. Each is left out when not given. */
export interface BranchStepFooter {
  environment?: string;
  /** The business date, already formatted for display. */
  businessDate?: string;
  version?: string;
  companyName?: string;
  supportEmail?: string;
}

interface BranchStepFrameProps extends BranchStepFooter {
  title: string;
  lead: string;
  employee: { name: string; code: string };
  onSignOut: () => void;
  /** Sign out is held while something is being sent. */
  busy?: boolean;
  /** An alert shown above the user card. */
  notice?: ReactNode;
  children: ReactNode;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

/** The footer line of the branch-step pages: each fact is left out when not given. */
export function BranchStepFooterBar({
  environment,
  businessDate,
  version,
  companyName,
  supportEmail,
}: BranchStepFooter) {
  const t = useMessages();
  const facts = [
    environment ? (
      <span key="env" className="lq-sign-in-env">
        {environment}
      </span>
    ) : null,
    businessDate ? (
      <span key="date">{t('shell.signIn.businessDate', { date: businessDate })}</span>
    ) : null,
    version ? <span key="version">{t('shell.signIn.version', { version })}</span> : null,
    companyName ? <span key="company">{companyName}</span> : null,
    supportEmail ? <span key="email">{supportEmail}</span> : null,
  ].filter((item) => item !== null);
  return facts.length > 0 ? <footer className="lq-sign-in-foot">{facts}</footer> : null;
}

/** The product mark and name. */
export function BranchStepLogo() {
  const t = useMessages();
  return (
    <p className="lq-sign-in-logo">
      <svg width="26" height="26" viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="11" cy="11" r="9" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <circle className="lq-sign-in-marker" cx="11" cy="11" r="3.4" />
      </svg>
      {t('shell.wordmark')} <span className="lq-sign-in-product">{t('shell.signIn.product')}</span>
    </p>
  );
}

/**
 * The page around the steps after sign-in (choosing a branch, having none): the sign-in card on the
 * page surface, the signed-in person with "Sign out", and the sign-in footer.
 */
export function BranchStepFrame({
  title,
  lead,
  employee,
  onSignOut,
  busy = false,
  notice,
  children,
  environment,
  businessDate,
  version,
  companyName,
  supportEmail,
}: BranchStepFrameProps) {
  const t = useMessages();
  return (
    <div className="lq-sign-in lq-choose-branch">
      <svg className="lq-sign-in-rings" viewBox="0 0 200 200" fill="none" aria-hidden="true">
        {[96, 74, 52, 30].map((radius, index) => (
          <circle
            key={radius}
            cx="100"
            cy="100"
            r={radius}
            stroke="currentColor"
            strokeWidth={index === 3 ? 1.6 : 0.5}
            opacity={index === 3 ? 0.55 : 0.4}
          />
        ))}
        <circle className="lq-sign-in-marker" cx="100" cy="100" r="11" />
      </svg>
      <div className="lq-sign-in-body lq-choose-branch-body">
        <main className="lq-sign-in-card lq-choose-branch-card">
          <BranchStepLogo />
          <h1 className="lq-sign-in-title">{title}</h1>
          <p className="lq-sign-in-lead">{lead}</p>
          {notice}
          <div className="lq-sign-in-who">
            <span className="lq-sign-in-avatar" aria-hidden="true">
              {initials(employee.name)}
            </span>
            <div className="lq-sign-in-who-text">
              <strong>{employee.name}</strong>
              <span>{t('shell.signIn.employeeCode', { code: employee.code })}</span>
            </div>
            <Button type="link" onClick={onSignOut} disabled={busy}>
              {t('shell.chooseBranch.signOut')}
            </Button>
          </div>
          {children}
        </main>
      </div>
      <BranchStepFooterBar
        environment={environment}
        businessDate={businessDate}
        version={version}
        companyName={companyName}
        supportEmail={supportEmail}
      />
    </div>
  );
}
