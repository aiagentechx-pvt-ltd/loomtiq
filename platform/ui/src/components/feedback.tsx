import { Alert, Button, Space } from 'antd';
import type { ReactNode } from 'react';
import { useUiKit } from '../provider/use-ui';
import { loomtiqTheme } from '../theme/palette';

/** A key cap: in menus, buttons, tooltips and the key rail. */
export function Kbd({ children }: { children: ReactNode }) {
  // From context, not `--lq-*` variables: menus and tooltips are portalled outside the provider.
  const c = loomtiqTheme[useUiKit().colorScheme];
  return (
    <kbd
      style={{
        display: 'inline-block',
        minWidth: 18,
        padding: '0 5px',
        borderRadius: 4,
        border: `1px solid ${c.border}`,
        background: c.inset,
        color: c.secondary,
        font: 'inherit',
        fontSize: 11,
        lineHeight: '16px',
        textAlign: 'center',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {children}
    </kbd>
  );
}

export type InlineAlertTone = 'info' | 'success' | 'warning' | 'error';

export interface InlineAlertProps {
  tone: InlineAlertTone;
  title: ReactNode;
  /** One supporting line at most. */
  description?: ReactNode;
  /** A link-style action before the dismiss control, or a bordered button when `button` is set. */
  action?: { label: ReactNode; onClick: () => void; button?: boolean };
  /** A node at the alert's end, after the action and before the dismiss control, such as a status chip. */
  end?: ReactNode;
  /** Omit to keep the alert until the problem is dealt with. */
  onDismiss?: () => void;
}

const titleStyle = { fontWeight: 600 };
const alertStyles = { title: titleStyle };
/** In a narrow place the action goes under the text, so that the text keeps a readable width. */
const wrappingAlertStyles = {
  root: { flexWrap: 'wrap' },
  section: { flex: '1 1 10rem' },
  title: titleStyle,
} as const;

/**
 * An alert inside a page or panel that stays until dealt with (C1 "Inline alert"). A problem is
 * announced at once (`role="alert"`); the other tones are a polite status.
 */
export function InlineAlert({
  tone,
  title,
  description,
  action,
  end,
  onDismiss,
}: InlineAlertProps) {
  const actionButton = action ? (
    <Button size="small" type={action.button ? 'default' : 'link'} onClick={action.onClick}>
      {action.label}
    </Button>
  ) : null;
  // Both together sit in one spaced wrapper, because antd puts no gap between them.
  const endSlot = end ? <span className="lq-alert-end">{end}</span> : null;
  const actionSlot =
    actionButton && endSlot ? (
      <Space size="small" data-testid="alert-end-group">
        {actionButton}
        {endSlot}
      </Space>
    ) : (
      (actionButton ?? endSlot)
    );
  // A dismiss control would wrap too and leave its corner, so an alert that has one stays on one line.
  const isWrapping = actionSlot !== null && onDismiss === undefined;
  return (
    <Alert
      type={tone}
      showIcon
      role={tone === 'error' ? 'alert' : 'status'}
      title={title}
      description={description}
      styles={isWrapping ? wrappingAlertStyles : alertStyles}
      action={actionSlot}
      closable={onDismiss ? { onClose: onDismiss } : false}
    />
  );
}
