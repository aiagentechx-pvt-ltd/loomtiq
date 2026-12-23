import { Button, Input, Modal, Table } from 'antd';
import { useState, type ReactNode } from 'react';
import type { MessageKey, MessageValues } from '../i18n/en';
import { UiKitProvider } from '../provider/ui-provider';
import { useMessages } from '../provider/use-ui';
import { busyButton } from './busy';

export { UnsavedChangesGuard, type UnsavedChangesGuardProps } from './unsaved-changes';

/** A modal renders outside `.lq-root`: its body re-provides the kit for the `--lq-*` variables and drops the canvas background. */
const dialogBodyClassNames = { body: 'lq-dialog-body' };

export interface WhereUsedItem {
  key: string;
  label: string;
}

export interface ConfirmDialogProps {
  open: boolean;
  titleKey: MessageKey;
  titleVars?: MessageValues;
  body: string;
  whereUsed?: WhereUsedItem[];
  danger?: boolean;
  expectedCode?: string;
  /** Extra content under the body, such as a date field. */
  children?: ReactNode;
  /** The confirm button names its action, such as "Deactivate role", so no dialog says only "Confirm". */
  confirmKey: MessageKey;
  confirmVars?: MessageValues;
  cancelKey?: MessageKey;
  confirmDisabled?: boolean;
  /** The confirmed request is running: the action shows a spinner and ignores another click. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Runs once the dialog has closed, such as to put focus back on the control that opened it. */
  afterClose?: () => void;
}

function WhereUsedList({ items }: { items: WhereUsedItem[] | undefined }) {
  if (!items || items.length === 0) {
    return null;
  }
  return (
    <ul>
      {items.map((item) => (
        <li key={item.key}>{item.label}</li>
      ))}
    </ul>
  );
}

export function ConfirmDialog({
  open,
  titleKey,
  titleVars,
  body,
  whereUsed,
  danger = false,
  expectedCode,
  children,
  confirmKey,
  confirmVars,
  cancelKey = 'form.cancel',
  confirmDisabled = false,
  busy = false,
  onConfirm,
  onCancel,
  afterClose,
}: ConfirmDialogProps) {
  const t = useMessages();
  const [typed, setTyped] = useState('');
  const blocked = (Boolean(expectedCode) && typed !== expectedCode) || confirmDisabled;
  const running = busyButton(busy);
  return (
    <Modal
      open={open}
      title={t(titleKey, titleVars)}
      onCancel={onCancel}
      afterClose={afterClose}
      classNames={dialogBodyClassNames}
      footer={[
        // A destructive confirm starts on Cancel, so Enter alone does not destroy anything.
        <Button key="cancel" autoFocus={danger} onClick={onCancel}>
          {t(cancelKey)}
        </Button>,
        <Button
          key="ok"
          type="primary"
          danger={danger}
          disabled={blocked}
          {...running}
          onClick={onConfirm}
        >
          {t(confirmKey, confirmVars)}
        </Button>,
      ]}
    >
      <UiKitProvider>
        <p>{body}</p>
        {children}
        <WhereUsedList items={whereUsed} />
        {expectedCode ? (
          <label>
            {t('form.confirm.typeCode')}
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} />
          </label>
        ) : null}
      </UiKitProvider>
    </Modal>
  );
}

interface FormDialogBaseProps {
  open: boolean;
  title: string;
  children: ReactNode;
  onCancel: () => void;
}

/** With a confirm the dialog offers Cancel and the action. Without one it only closes. */
export type FormDialogProps = FormDialogBaseProps &
  (
    | {
        confirmLabel: string;
        cancelLabel?: string;
        confirmDanger?: boolean;
        confirmDisabled?: boolean;
        busy?: boolean;
        onConfirm: () => void;
      }
    | {
        confirmLabel?: undefined;
        confirmDisabled?: undefined;
        busy?: undefined;
        onConfirm?: undefined;
      }
  );

/** A small dialog that holds a few fields and one confirming action, or only a Close. */
export function FormDialog(props: FormDialogProps) {
  const t = useMessages();
  const { open, title, children, onCancel } = props;
  const confirmDanger = props.confirmLabel ? (props.confirmDanger ?? false) : false;
  const footer = props.confirmLabel
    ? [
        <Button key="cancel" autoFocus={confirmDanger} onClick={onCancel}>
          {props.cancelLabel ?? t('form.cancel')}
        </Button>,
        <Button
          key="ok"
          type="primary"
          danger={confirmDanger}
          {...busyButton(props.busy ?? false)}
          disabled={props.confirmDisabled ?? false}
          onClick={props.onConfirm}
        >
          {props.confirmLabel}
        </Button>,
      ]
    : [
        <Button key="close" type="primary" onClick={onCancel}>
          {t('action.close')}
        </Button>,
      ];
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onCancel}
      destroyOnHidden
      classNames={dialogBodyClassNames}
      footer={footer}
    >
      <UiKitProvider>{children}</UiKitProvider>
    </Modal>
  );
}

export interface WhereUsedDialogProps {
  open: boolean;
  rows: WhereUsedItem[];
  onClose: () => void;
  /** Runs once the dialog has closed, such as to put focus back on the control that opened it. */
  afterClose?: () => void;
}

export function WhereUsedDialog({ open, rows, onClose, afterClose }: WhereUsedDialogProps) {
  const t = useMessages();
  return (
    <Modal
      open={open}
      title={t('form.whereUsed.title')}
      onCancel={onClose}
      afterClose={afterClose}
      classNames={dialogBodyClassNames}
      footer={null}
    >
      <UiKitProvider>
        {rows.length === 0 ? (
          <p>{t('form.whereUsed.empty')}</p>
        ) : (
          <Table
            pagination={false}
            rowKey="key"
            dataSource={rows}
            columns={[{ title: t('form.whereUsed.inUse'), dataIndex: 'label', key: 'label' }]}
          />
        )}
        {rows.length === 0 ? <p>{t('form.whereUsed.notInUse')}</p> : null}
      </UiKitProvider>
    </Modal>
  );
}

export interface CheckRow {
  key: string;
  label: string;
  /** What the check found, shown at the end of its row: a count, None, or Not checked. */
  result: string;
}

export interface CheckDialogProps {
  open: boolean;
  title: string;
  body: string;
  rows: readonly CheckRow[];
  /** A quiet line under the list. */
  note?: string;
  /** With a confirm the dialog offers Cancel and the action. Without one it only closes. */
  confirmLabel?: string;
  danger?: boolean;
  onConfirm?: () => void;
  onClose: () => void;
  afterClose?: () => void;
}

/** What a record is used by, row by row, and the action it blocks or allows (Deactivate). */
export function CheckDialog({
  open,
  title,
  body,
  rows,
  note,
  confirmLabel,
  danger = false,
  onConfirm,
  onClose,
  afterClose,
}: CheckDialogProps) {
  const t = useMessages();
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onClose}
      afterClose={afterClose}
      classNames={{ body: 'lq-review-body' }}
      footer={
        confirmLabel
          ? [
              <Button key="cancel" autoFocus={danger} onClick={onClose}>
                {t('form.cancel')}
              </Button>,
              <Button key="ok" type="primary" danger={danger} onClick={onConfirm}>
                {confirmLabel}
              </Button>,
            ]
          : [
              <Button key="close" type="primary" onClick={onClose}>
                {t('action.close')}
              </Button>,
            ]
      }
    >
      <UiKitProvider>
        <p>{body}</p>
        {rows.length > 0 ? (
          <div className="lq-usage-list" role="list">
            {rows.map((row) => (
              <div key={row.key} role="listitem">
                <span>{row.label}</span>
                <span className="lq-field-hint">{row.result}</span>
              </div>
            ))}
          </div>
        ) : null}
        {note ? <p className="lq-field-hint">{note}</p> : null}
      </UiKitProvider>
    </Modal>
  );
}

export interface ReviewDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  busy?: boolean;
  /** Holds the confirm button back, for example while the content is still loading. */
  confirmDisabled?: boolean;
  /** For content shown once, such as a new credential: a click outside or Esc keeps the dialog open, so only its buttons and close icon end it. */
  keepOpenOnOutside?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** A confirmation that carries its own content, such as a list of changes. Labels arrive translated. */
export function ReviewDialog({
  open,
  title,
  children,
  cancelLabel,
  confirmLabel,
  busy = false,
  confirmDisabled = false,
  keepOpenOnOutside = false,
  onConfirm,
  onCancel,
}: ReviewDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onCancel}
      {...(keepOpenOnOutside ? { mask: { closable: false }, keyboard: false } : {})}
      footer={[
        <Button key="cancel" onClick={onCancel}>
          {cancelLabel}
        </Button>,
        <Button
          key="ok"
          type="primary"
          {...busyButton(busy)}
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>,
      ]}
      // The modal renders outside the page root: its body re-provides the kit so the
      // `--lq-*` variables and the kit's classes reach the content.
      classNames={{ body: 'lq-review-body' }}
    >
      <UiKitProvider>{children}</UiKitProvider>
    </Modal>
  );
}
