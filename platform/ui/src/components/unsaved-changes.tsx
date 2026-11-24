import { Button, Modal, theme, type ModalProps } from 'antd';
import { useMessages } from '../provider/use-ui';

export interface UnsavedChangesGuardProps {
  open: boolean;
  record: string;
  /** A second line under the record, such as its type and code. */
  detail?: string;
  onStay: () => void;
  onDiscard: () => void;
  onSave: () => void;
  /** Wraps the dialog panel, as antd's `modalRender` does. */
  modalRender?: ModalProps['modalRender'];
}

export function UnsavedChangesGuard({
  open,
  record,
  detail,
  onStay,
  onDiscard,
  onSave,
  modalRender,
}: UnsavedChangesGuardProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Modal
      open={open}
      title={t('form.unsaved.title')}
      onCancel={onStay}
      modalRender={modalRender}
      footer={
        // The action that loses work sits apart from the two that keep it.
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXS }}>
          <Button danger onClick={onDiscard}>
            {t('form.discard')}
          </Button>
          <span style={{ flex: 1 }} />
          <Button autoFocus onClick={onStay}>
            {t('form.stay')}
          </Button>
          <Button type="primary" onClick={onSave}>
            {t('form.save')}
          </Button>
        </div>
      }
    >
      <div
        style={{
          padding: `${token.paddingXS}px ${token.paddingSM}px`,
          background: token.colorFillTertiary,
          borderRadius: token.borderRadius,
        }}
      >
        <div style={{ color: token.colorText, fontWeight: token.fontWeightStrong }}>{record}</div>
        {detail ? (
          <div style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>
            {detail}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
