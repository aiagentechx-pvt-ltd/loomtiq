import { Alert, Button } from 'antd';
import { Suspense, useId } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { lazyWithReload } from './lazy-reload';
import type { SignInValues } from './sign-in-form';
import './shell.css';

// Only the form variant has fields. Loaded on demand so the redirect page never loads antd Input.
const SignInForm = lazyWithReload(() =>
  import('./sign-in-form').then((module) => ({ default: module.SignInForm })),
);

export type SignInNotice =
  | { kind: 'signed-out' }
  | { kind: 'failed'; code: string }
  /** Too many password checks were running; nothing was changed. */
  | { kind: 'busy' };

export type SignInState =
  'default' | 'returning' | 'wrong' | 'inactive' | 'timed-out' | 'elsewhere' | 'signing-in';

export interface SignInPageProps {
  /** Where the sign-in button sends the browser, for example the api's login route. */
  signInHref: string;
  /**
   * `redirect` (the default) shows one sign-in link to `signInHref` and no credential fields.
   * `form` shows the employee code and password and hands them to `onSubmit`.
   */
  variant?: 'form' | 'redirect';
  state?: SignInState;
  /** The returning employee. Without it no employee card is shown. */
  employee?: { name: string; code: string };
  /** Bulletins from the support desk. The board is not shown when there are none. */
  notices?: readonly { when: string; what: string }[];
  environment?: string;
  /** The business date, already formatted for display. */
  businessDate?: string;
  version?: string;
  companyName?: string;
  supportEmail?: string;
  /** How to reach the support desk, for example "extension 4100". Without it the help line is not shown. */
  supportContact?: string;
  onSubmit?: (values: SignInValues) => void;
  onNotYou?: () => void;
  /** Outcome of the last sign-in or sign-out. When set, its alert replaces the state's alert. */
  notice?: SignInNotice | null;
  /**
   * The lock screen of a session that idled out with "Keep me logged in": the password alone
   * unlocks it, so no employee code is asked for. Implies the form variant.
   */
  unlock?: { idleMinutes: number };
}

type AlertText = { type: 'error' | 'info'; title: MessageKey; description: MessageKey };

const stateAlerts: Partial<Record<SignInState, AlertText>> = {
  wrong: {
    type: 'error',
    title: 'shell.signIn.wrong.title',
    description: 'shell.signIn.wrong.description',
  },
  inactive: {
    type: 'error',
    title: 'shell.signIn.inactive.title',
    description: 'shell.signIn.inactive.description',
  },
  'timed-out': {
    type: 'info',
    title: 'shell.signIn.timedOut.title',
    description: 'shell.signIn.timedOut.description',
  },
  elsewhere: {
    type: 'info',
    title: 'shell.signIn.elsewhere.title',
    description: 'shell.signIn.elsewhere.description',
  },
};

const returningStates: readonly SignInState[] = ['returning', 'timed-out', 'elsewhere'];

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

/** Landing page for a browser with no session: first visit, after sign-out, or a failed sign-in. */
export function SignInPage({
  signInHref,
  variant = 'redirect',
  state = 'default',
  employee,
  notices = [],
  environment,
  businessDate,
  version,
  companyName,
  supportEmail,
  supportContact,
  onSubmit,
  onNotYou,
  notice = null,
  unlock,
}: SignInPageProps) {
  const t = useMessages();
  const alertId = useId();
  const returning = returningStates.includes(state);
  const busy = state === 'signing-in';
  const stateAlert: AlertText | undefined =
    unlock && state === 'wrong'
      ? { type: 'error', title: 'shell.lock.wrong', description: 'shell.lock.wrong.description' }
      : stateAlerts[state];
  const shown = unlock ? 'form' : variant;
  // The redirect variant asks for no credentials here, so it never mentions a code or password.
  const intro: MessageKey =
    shown === 'redirect'
      ? 'shell.signIn.intro.redirect'
      : returning
        ? 'shell.signIn.welcomeBack.intro'
        : 'shell.signIn.intro';
  const footer = [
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

  let alert = null;
  if (notice?.kind === 'signed-out') {
    alert = (
      <Alert
        className="lq-sign-in-notice"
        type="success"
        showIcon
        role="status"
        title={t('shell.signOut.done')}
      />
    );
  } else if (notice?.kind === 'busy') {
    alert = (
      <Alert
        className="lq-sign-in-notice"
        type="error"
        showIcon
        role="alert"
        title={t('shell.signIn.busy')}
      />
    );
  } else if (notice?.kind === 'failed') {
    alert = (
      <Alert
        className="lq-sign-in-notice"
        type="error"
        showIcon
        role="alert"
        title={t('shell.signIn.failed')}
        description={notice.code ? t('shell.error.code', { code: notice.code }) : undefined}
      />
    );
  } else if (stateAlert) {
    alert = (
      <Alert
        id={alertId}
        className="lq-sign-in-notice"
        type={stateAlert.type}
        showIcon
        role={stateAlert.type === 'error' ? 'alert' : 'status'}
        title={t(stateAlert.title)}
        description={t(stateAlert.description)}
      />
    );
  }

  return (
    <div className="lq-sign-in">
      <svg className="lq-sign-in-rings" viewBox="0 0 200 200" fill="none" aria-hidden="true">
        {[96, 74, 52, 30].map((radius, index) => (
          <circle
            key={radius}
            cx="100"
            cy="100"
            r={radius}
            stroke="currentColor"
            strokeWidth={index === 3 ? 1.6 : 0.5}
            opacity={index === 3 ? 0.5 : 0.28}
          />
        ))}
        <circle className="lq-sign-in-marker" cx="100" cy="100" r="11" />
      </svg>
      <div className="lq-sign-in-body">
        <main className="lq-sign-in-card">
          <p className="lq-sign-in-logo">
            <svg width="26" height="26" viewBox="0 0 22 22" aria-hidden="true">
              <circle cx="11" cy="11" r="9" fill="none" stroke="currentColor" strokeWidth="2.2" />
              <circle className="lq-sign-in-marker" cx="11" cy="11" r="3.4" />
            </svg>
            {t('shell.wordmark')}{' '}
            <span className="lq-sign-in-product">{t('shell.signIn.product')}</span>
          </p>
          <h1 className="lq-sign-in-title">
            {t(
              unlock ? 'shell.lock.title' : returning ? 'shell.signIn.welcomeBack' : 'shell.signIn',
            )}
          </h1>
          <p className="lq-sign-in-lead">
            {unlock ? t('shell.lock.lead', { minutes: unlock.idleMinutes }) : t(intro)}
          </p>
          {alert}
          {employee ? (
            <div className="lq-sign-in-who">
              <span className="lq-sign-in-avatar" aria-hidden="true">
                {initials(employee.name)}
              </span>
              <div className="lq-sign-in-who-text">
                <strong>{employee.name}</strong>
                <span>{t('shell.signIn.employeeCode', { code: employee.code })}</span>
              </div>
              {onNotYou ? (
                <Button type="link" size="small" onClick={onNotYou}>
                  {t('shell.signIn.notYou')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {shown === 'form' ? (
            <Suspense fallback={null}>
              <SignInForm
                knownCode={unlock ? (employee?.code ?? '') : employee?.code}
                submitKey={unlock ? 'shell.lock.submit' : undefined}
                invalid={state === 'wrong'}
                busy={busy}
                describedBy={stateAlert && !notice ? alertId : undefined}
                onSubmit={onSubmit}
              />
            </Suspense>
          ) : (
            <Button type="primary" size="large" block href={signInHref} loading={busy}>
              {t(busy ? 'shell.signIn.signingIn' : 'shell.signIn')}
            </Button>
          )}
          {supportContact ? (
            <p className="lq-sign-in-help">
              {t('shell.signIn.help', { contact: supportContact })}
            </p>
          ) : null}
        </main>
        {notices.length > 0 ? (
          <aside className="lq-sign-in-board" aria-label={t('shell.signIn.board.label')}>
            <h2 className="lq-sign-in-board-title">{t('shell.signIn.board.title')}</h2>
            {notices.map((bulletin) => (
              <div key={`${bulletin.when}-${bulletin.what}`} className="lq-sign-in-bulletin">
                <div className="lq-sign-in-when">{bulletin.when}</div>
                {bulletin.what}
              </div>
            ))}
          </aside>
        ) : null}
      </div>
      {footer.length > 0 ? <footer className="lq-sign-in-foot">{footer}</footer> : null}
    </div>
  );
}
