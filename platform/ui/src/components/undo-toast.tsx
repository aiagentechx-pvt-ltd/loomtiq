import { Button, ConfigProvider, theme, type ThemeConfig } from 'antd';
import { useEffect, useRef } from 'react';

/** The toast is an inverse surface: a ghost button's default colour is the page surface's. */
const undoToastButtonTheme: ThemeConfig = {
  components: {
    Button: {
      defaultGhostColor: 'var(--lq-color-inverse-text)',
      defaultGhostBorderColor: 'var(--lq-color-inverse-text)',
    },
  },
};

/** Long enough to reach Undo with the keyboard. */
export const undoToastMs = 10_000;

export interface UndoToastProps {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  onTimeout: () => void;
  ms?: number;
  /** In the flow of its container, not floating over the page: for a toast inside a dialog. Drawn as a quiet line with a link-style action. */
  inline?: boolean;
}

/** Remount (change its React key) to restart the timer. No action button when onAction is absent. */
export function UndoToast({
  text,
  actionLabel,
  onAction,
  onTimeout,
  ms = undoToastMs,
  inline = false,
}: UndoToastProps) {
  const { token } = theme.useToken();
  // A new callback must not restart the timer; only a remount does.
  const timeout = useRef(onTimeout);
  timeout.current = onTimeout;
  useEffect(() => {
    const timer = window.setTimeout(() => timeout.current(), ms);
    return () => window.clearTimeout(timer);
  }, [ms]);
  // Inline, the toast is a quiet line in its container's surface, not a dark pill.
  if (inline) {
    return (
      <div
        role="status"
        style={{ display: 'flex', alignItems: 'center', gap: token.marginSM, minWidth: 0 }}
      >
        <span style={{ flex: 1, minWidth: 0, color: token.colorText }}>{text}</span>
        {onAction ? (
          <Button type="link" size="small" onClick={onAction} style={{ flex: 'none' }}>
            {actionLabel}
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <div
      role="status"
      className="lq-switched-toast"
      style={{
        position: 'fixed',
        zIndex: token.zIndexPopupBase,
        insetInlineStart: '50%',
        bottom: token.marginLG,
        transform: 'translateX(-50%)',
        boxShadow: token.boxShadow,
        display: 'flex',
        alignItems: 'center',
        gap: token.marginSM,
        // C1 Toast: 10 16, and 10 on the side of the action.
        padding: onAction ? '10px 10px 10px 16px' : '10px 16px',
        fontSize: 13,
        lineHeight: '18px',
        whiteSpace: 'nowrap',
        color: 'var(--lq-color-inverse-text)',
        background: 'var(--lq-color-inverse)',
        borderRadius: token.borderRadius,
      }}
    >
      <span>{text}</span>
      {onAction ? (
        <ConfigProvider theme={undoToastButtonTheme}>
          <Button ghost size="small" onClick={onAction}>
            {actionLabel}
          </Button>
        </ConfigProvider>
      ) : null}
    </div>
  );
}
