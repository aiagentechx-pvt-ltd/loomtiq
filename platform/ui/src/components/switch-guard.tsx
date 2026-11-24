import { Button, Flex, Modal, theme, type ModalProps } from 'antd';
import { useRef, useState } from 'react';
import { useMessages } from '../provider/use-ui';

/** A change of working context (a branch, a year) the user asked for. */
export interface SwitchRequest {
  /** What the tab is on now, as the user reads it. */
  from: string;
  /** What it would move to. */
  to: string;
  /** Makes the change. Called only once any unsaved work is saved or discarded. */
  go: () => void;
}

export interface SwitchGuardOptions {
  /** A form on the page holds unsaved changes. */
  dirty?: boolean;
  /**
   * Saves the unsaved changes; resolves `true` when they were saved. Without it the dialog offers
   * only to discard them or stay.
   */
  onSave?: () => Promise<boolean>;
  /** Wraps the dialog panel, as antd's `modalRender` does. */
  modalRender?: ModalProps['modalRender'];
  /** Where focus goes once the dialog has closed: the control that asked for the switch. */
  returnFocus?: () => void;
}

const arrow = (
  <svg
    aria-hidden="true"
    width={14}
    height={14}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flex: 'none' }}
  >
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </svg>
);

/**
 * Holds back a switch while a form is dirty and asks first: discard the changes, stay here, or save
 * and switch. A clean page switches at once. It knows nothing of what is switched, so the branch
 * menu and the year menu share it.
 */
export function useSwitchGuard({ dirty, onSave, modalRender, returnFocus }: SwitchGuardOptions) {
  const t = useMessages();
  const { token } = theme.useToken();
  const [pending, setPending] = useState<SwitchRequest | null>(null);
  const [saving, setSaving] = useState(false);
  // The request the dialog was opened for; it stays readable while the dialog animates out.
  const shown = useRef<SwitchRequest | null>(null);
  if (pending) {
    shown.current = pending;
  }

  const request = (next: SwitchRequest) => {
    if (!dirty) {
      next.go();
      return;
    }
    setPending(next);
  };
  const close = () => {
    setPending(null);
    returnFocus?.();
  };
  const discard = () => {
    const next = pending;
    close();
    next?.go();
  };
  const save = onSave
    ? async () => {
        const next = pending;
        setSaving(true);
        try {
          const saved = await onSave();
          close();
          // A save that did not go through leaves the form open with its errors.
          if (saved) {
            next?.go();
          }
        } finally {
          setSaving(false);
        }
      }
    : undefined;

  const view = shown.current;
  const guard = (
    <Modal
      open={pending !== null}
      title={t('shell.switch.title')}
      onCancel={close}
      modalRender={modalRender}
      footer={
        <Flex align="center" gap={token.sizeXS}>
          <Button danger type="text" onClick={discard} disabled={saving}>
            {t('shell.switch.discard')}
          </Button>
          <span style={{ flex: 1 }} />
          <Button onClick={close} disabled={saving} autoFocus>
            {t('shell.switch.stay')}
          </Button>
          {save ? (
            <Button type="primary" loading={saving} onClick={() => void save()}>
              {t('shell.switch.save')}
            </Button>
          ) : null}
        </Flex>
      }
    >
      {view ? (
        <p style={{ margin: 0 }}>
          <span className="lq-frame-sr">
            {t('shell.switch.change', { from: view.from, to: view.to })}
          </span>
          <Flex
            component="span"
            align="center"
            gap={token.sizeXS}
            aria-hidden="true"
            style={{ color: token.colorTextSecondary }}
          >
            <span>{view.from}</span>
            {arrow}
            <span style={{ color: token.colorText, fontWeight: token.fontWeightStrong }}>
              {view.to}
            </span>
          </Flex>
        </p>
      ) : null}
    </Modal>
  );
  return { request, guard };
}
