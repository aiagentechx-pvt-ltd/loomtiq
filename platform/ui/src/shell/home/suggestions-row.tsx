import { Button, Tooltip, Typography, theme } from 'antd';
import { useId, type Ref, type RefObject } from 'react';
import { useMessages } from '../../provider/use-ui';
import { IconPlusSmall, IconXSmall } from '../glyphs';
import type { HomeWidget } from './model';

export interface SuggestionsRowProps {
  suggestions: readonly HomeWidget[];
  /** False at the widget limit: a chip's add is off, dismiss still works. */
  canAdd: boolean;
  /** Each chip's add button by widget id, so focus can move to a neighbour once one goes. */
  addButtons: RefObject<Map<string, HTMLElement>>;
  hideRef: Ref<HTMLButtonElement>;
  onAdd: (index: number) => void;
  onDismiss: (index: number) => void;
  onHide: () => void;
}

/** "Suggested": a chip per suggestion, each with add and dismiss, then Hide. */
export function SuggestionsRow({
  suggestions,
  canAdd,
  addButtons,
  hideRef,
  onAdd,
  onDismiss,
  onHide,
}: SuggestionsRowProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const suggestedId = useId();
  return (
    <div
      role="group"
      aria-labelledby={suggestedId}
      style={{
        gridColumn: '1 / -1',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: token.sizeSM,
      }}
    >
      <Typography.Text
        id={suggestedId}
        type="secondary"
        style={{ fontSize: token.fontSizeSM, marginInlineEnd: token.marginXXS }}
      >
        {t('shell.home.suggested')}
      </Typography.Text>
      {suggestions.map((widget, index) => {
        const name = t(widget.labelKey);
        return (
          <span
            key={widget.id}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              boxSizing: 'border-box',
              height: token.controlHeight,
              background: token.colorBgContainer,
              border: `${token.lineWidth}px solid ${token.colorBorder}`,
              borderRadius: token.controlHeight,
            }}
          >
            <Button
              ref={(element) => {
                if (element) {
                  addButtons.current.set(widget.id, element);
                }
                return () => {
                  addButtons.current.delete(widget.id);
                };
              }}
              type="text"
              icon={<IconPlusSmall />}
              style={{
                height: '100%',
                padding: `0 ${token.paddingXS}px 0 ${token.paddingSM}px`,
                borderRadius: `${token.controlHeight}px 0 0 ${token.controlHeight}px`,
              }}
              aria-label={t('shell.home.suggestion.add', { name })}
              disabled={!canAdd}
              onClick={() => {
                onAdd(index);
              }}
            >
              {name}
            </Button>
            <Tooltip title={t('shell.home.suggestion.dismiss', { name })}>
              <Button
                type="text"
                className="lq-icon-button"
                icon={<IconXSmall />}
                style={{
                  width: token.controlHeight,
                  height: '100%',
                  minWidth: 0,
                  borderRadius: `0 ${token.controlHeight}px ${token.controlHeight}px 0`,
                  color: token.colorTextSecondary,
                }}
                aria-label={t('shell.home.suggestion.dismiss', { name })}
                onClick={() => {
                  onDismiss(index);
                }}
              />
            </Tooltip>
          </span>
        );
      })}
      <Button ref={hideRef} type="link" onClick={onHide} style={{ marginInlineStart: 'auto' }}>
        {t('shell.home.suggestions.hide')}
      </Button>
    </div>
  );
}
