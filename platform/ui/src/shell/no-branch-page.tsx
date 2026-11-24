import { Alert, Button, Input } from 'antd';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { MessageKey } from '../i18n/en';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { BranchStepFrame, type BranchStepFooter } from './branch-step-frame';
import './shell.css';

export type NoBranchState = 'never-assigned' | 'withdrawn' | 'waiting' | 'declined' | 'approved';

/** The person's newest request, as the API answers it. Instants are ISO 8601. */
export interface NoBranchRequest {
  branchText: string;
  sentAt: string;
  answeredAt?: string | null;
  deskNote?: string | null;
  /** The branch the desk assigned, once the person can work in it. */
  branch?: { id: string; code: string; name: string; division?: string | null } | null;
}

/** A refusal the API gave a field, as a key. */
export type NoBranchFieldErrors = {
  branchText?: 'branchRequired' | 'branchTooLong' | 'alreadyWaiting' | 'notNeeded';
  note?: 'noteTooLong';
};

export interface NoBranchValues {
  branchText: string;
  note: string;
}

export interface NoBranchPageProps extends BranchStepFooter {
  employee: { name: string; code: string };
  state: NoBranchState;
  /** The branch the person lost. Only for `withdrawn`; null when its name is not known. */
  lostBranch?: { name: string } | null;
  request?: NoBranchRequest | null;
  onSignOut: () => void;
  onSend: (values: NoBranchValues) => void;
  /** The request is being sent: the form is held. */
  sending?: boolean;
  /** The last send did not reach the server. The entries are kept. */
  sendFailed?: boolean;
  fieldErrors?: NoBranchFieldErrors;
  onCheckAgain: () => void;
  checking?: boolean;
  onOpen: (branchId: string) => void;
  opening?: boolean;
}

const branchErrorKeys: Record<NonNullable<NoBranchFieldErrors['branchText']>, MessageKey> = {
  branchRequired: 'shell.noBranch.error.branchRequired',
  branchTooLong: 'shell.noBranch.error.branchTooLong',
  alreadyWaiting: 'shell.noBranch.error.alreadyWaiting',
  notNeeded: 'shell.noBranch.error.notNeeded',
};

function KeyHint() {
  const t = useMessages();
  return (
    <kbd className="lq-choose-branch-key" aria-hidden="true">
      {t('shell.key.enter')}
    </kbd>
  );
}

/**
 * The page for a signed-in person who may work in no branch: why, their request for branch
 * access and its answer. It sends nothing itself.
 */
export function NoBranchPage({
  employee,
  state,
  lostBranch = null,
  request = null,
  onSignOut,
  onSend,
  sending = false,
  sendFailed = false,
  fieldErrors = {},
  onCheckAgain,
  checking = false,
  onOpen,
  opening = false,
  ...footer
}: NoBranchPageProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [branchText, setBranchText] = useState('');
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const branchRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  const canAsk = state === 'never-assigned' || state === 'withdrawn' || state === 'declined';
  const showForm = asking && canAsk;

  // Once the request is in, the form gives way to its state; a later "Request again" starts afresh.
  useEffect(() => {
    if (!canAsk) {
      setAsking(false);
      setBranchText('');
      setNote('');
      setMissing(false);
    }
  }, [canAsk]);

  // "Go back" puts focus on the button that opened the form.
  useEffect(() => {
    if (!showForm && returnFocus.current) {
      returnFocus.current = false;
      askRef.current?.focus();
    }
  }, [showForm]);

  // A refusal goes to its field; a send that did not arrive is said first.
  useEffect(() => {
    if (fieldErrors.branchText) {
      branchRef.current?.focus();
    } else if (fieldErrors.note) {
      noteRef.current?.focus();
    }
  }, [fieldErrors.branchText, fieldErrors.note]);
  useEffect(() => {
    if (sendFailed) {
      alertRef.current?.focus();
    }
  }, [sendFailed]);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) {
      return;
    }
    if (branchText.trim() === '') {
      setMissing(true);
      branchRef.current?.focus();
      return;
    }
    onSend({ branchText: branchText.trim(), note: note.trim() });
  }

  function emailLine(lead: MessageKey): ReactNode {
    return footer.supportEmail ? (
      <p className="lq-no-branch-email">
        {t(lead)}{' '}
        <a href={`mailto:${footer.supportEmail}`}>{footer.supportEmail}</a>
      </p>
    ) : null;
  }

  const frame = { employee, onSignOut, ...footer };

  if (showForm) {
    const branchError = missing ? 'branchRequired' : fieldErrors.branchText;
    const noteError = fieldErrors.note;
    return (
      <BranchStepFrame
        {...frame}
        title={t('shell.noBranch.form.title')}
        lead={t('shell.noBranch.form.lead')}
        busy={sending}
        notice={
          sendFailed ? (
            <div ref={alertRef} tabIndex={-1} className="lq-sign-in-notice">
              <Alert
                type="error"
                showIcon
                role="alert"
                title={t('shell.noBranch.notSent.title')}
                description={t('shell.noBranch.notSent.description')}
              />
            </div>
          ) : null
        }
      >
        <form className="lq-sign-in-form" onSubmit={send} noValidate>
          <div className="lq-sign-in-field">
            <label htmlFor={`${id}-branch`}>{t('shell.noBranch.form.branch')}</label>
            <Input
              id={`${id}-branch`}
              ref={(input) => {
                branchRef.current = input?.input ?? null;
              }}
              size="large"
              autoComplete="off"
              autoFocus
              value={branchText}
              disabled={sending}
              status={branchError ? 'error' : undefined}
              aria-invalid={branchError ? true : undefined}
              aria-describedby={branchError ? `${id}-branch-error` : undefined}
              onChange={(event) => {
                setBranchText(event.target.value);
                setMissing(false);
              }}
            />
            {branchError ? (
              <p id={`${id}-branch-error`} className="lq-choose-branch-missing" role="alert">
                {t(branchErrorKeys[branchError])}
              </p>
            ) : null}
          </div>
          <div className="lq-sign-in-field">
            <label htmlFor={`${id}-note`}>{t('shell.noBranch.form.note')}</label>
            <Input.TextArea
              id={`${id}-note`}
              ref={(area) => {
                noteRef.current = area?.resizableTextArea?.textArea ?? null;
              }}
              rows={3}
              value={note}
              disabled={sending}
              status={noteError ? 'error' : undefined}
              aria-invalid={noteError ? true : undefined}
              aria-describedby={noteError ? `${id}-note-error` : undefined}
              onChange={(event) => setNote(event.target.value)}
            />
            {noteError ? (
              <p id={`${id}-note-error`} className="lq-choose-branch-missing" role="alert">
                {t('shell.noBranch.error.noteTooLong')}
              </p>
            ) : null}
          </div>
          <Button
            type="primary"
            htmlType="submit"
            size="large"
            block
            loading={sending}
            disabled={sending}
            className="lq-choose-branch-open"
          >
            {t(
              sending
                ? 'shell.noBranch.form.sending'
                : sendFailed
                  ? 'shell.noBranch.form.sendAgain'
                  : 'shell.noBranch.form.send',
            )}
            {sending ? null : <KeyHint />}
          </Button>
          {sendFailed ? emailLine('shell.noBranch.email.failing') : null}
          {sending || sendFailed ? null : (
            <Button
              type="link"
              className="lq-no-branch-back"
              onClick={() => {
                returnFocus.current = true;
                setAsking(false);
              }}
            >
              {t('shell.noBranch.form.back')}
            </Button>
          )}
        </form>
      </BranchStepFrame>
    );
  }

  const primary = (label: string, onClick: () => void, busy = false, ref?: typeof askRef) => (
    <Button
      ref={ref}
      type="primary"
      size="large"
      block
      autoFocus
      loading={busy}
      disabled={busy}
      className="lq-choose-branch-open"
      onClick={onClick}
    >
      {label}
      {busy ? null : <KeyHint />}
    </Button>
  );

  const details = (rows: readonly (readonly [MessageKey, ReactNode])[]) => (
    <dl className="lq-no-branch-details">
      {rows.map(([label, value]) => (
        <div key={label} className="lq-no-branch-detail">
          <dt>{t(label)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );

  const assigned = state === 'approved' ? (request?.branch ?? null) : null;
  if (assigned && request) {
    const answered = request.answeredAt ?? null;
    return (
      <BranchStepFrame
        {...frame}
        busy={opening}
        title={t('shell.noBranch.assigned.title')}
        lead={t('shell.noBranch.assigned.lead', { name: assigned.name })}
      >
        <div className="lq-sign-in-form">
          <div className="lq-choose-branch-list">
            <div className="lq-choose-branch-row lq-no-branch-assigned">
              <span className="lq-choose-branch-text">
                <span className="lq-choose-branch-name">{assigned.name}</span>
                {assigned.division ? (
                  <span className="lq-choose-branch-division">{assigned.division}</span>
                ) : null}
              </span>
              <span className="lq-choose-branch-code">{assigned.code}</span>
            </div>
          </div>
          {answered ? (
            <Alert
              type="success"
              showIcon
              role="status"
              title={t('shell.noBranch.assigned.approved', {
                date: clock.formatDate(answered),
                time: clock.formatTime(answered),
              })}
            />
          ) : null}
          {primary(
            t(opening ? 'shell.chooseBranch.opening' : 'shell.chooseBranch.open.named', {
              name: assigned.name,
            }),
            () => onOpen(assigned.id),
            opening,
          )}
        </div>
      </BranchStepFrame>
    );
  }

  if ((state === 'waiting' || state === 'approved') && request) {
    return (
      <BranchStepFrame
        {...frame}
        title={t('shell.noBranch.waiting.title')}
        lead={t('shell.noBranch.waiting.lead')}
      >
        <div className="lq-sign-in-form">
          {details([
            ['shell.noBranch.detail.branch', request.branchText],
            ['shell.noBranch.detail.sent', clock.formatDateTime(request.sentAt)],
            [
              'shell.noBranch.detail.status',
              t(
                state === 'approved'
                  ? 'shell.noBranch.status.approved'
                  : 'shell.noBranch.status.waiting',
              ),
            ],
          ])}
          {primary(
            t(checking ? 'shell.noBranch.checking' : 'shell.noBranch.checkAgain'),
            onCheckAgain,
            checking,
          )}
          {emailLine('shell.noBranch.email.followUp')}
        </div>
      </BranchStepFrame>
    );
  }

  const ask = () => setAsking(true);

  if (state === 'declined' && request) {
    return (
      <BranchStepFrame
        {...frame}
        title={t('shell.noBranch.declined.title')}
        lead={t('shell.noBranch.declined.lead', { branch: request.branchText })}
      >
        <div className="lq-sign-in-form">
          {details([
            ['shell.noBranch.detail.branch', request.branchText],
            ['shell.noBranch.detail.sent', clock.formatDateTime(request.sentAt)],
            ...(request.answeredAt
              ? ([
                  ['shell.noBranch.detail.answered', clock.formatDateTime(request.answeredAt)],
                ] as const)
              : []),
            ...(request.deskNote
              ? ([['shell.noBranch.detail.deskNote', request.deskNote]] as const)
              : []),
          ])}
          {primary(t('shell.noBranch.requestAgain'), ask, false, askRef)}
          {emailLine('shell.noBranch.email.ask')}
        </div>
      </BranchStepFrame>
    );
  }

  const withdrawn = state === 'withdrawn';
  return (
    <BranchStepFrame
      {...frame}
      title={t(withdrawn ? 'shell.noBranch.withdrawn.title' : 'shell.noBranch.neverAssigned.title')}
      lead={
        withdrawn
          ? lostBranch
            ? t('shell.noBranch.withdrawn.lead', { name: lostBranch.name })
            : t('shell.noBranch.withdrawn.lead.unnamed')
          : t('shell.noBranch.neverAssigned.lead')
      }
    >
      <div className="lq-sign-in-form">
        {primary(t('shell.noBranch.request'), ask, false, askRef)}
        {emailLine('shell.noBranch.email.or')}
      </div>
    </BranchStepFrame>
  );
}
