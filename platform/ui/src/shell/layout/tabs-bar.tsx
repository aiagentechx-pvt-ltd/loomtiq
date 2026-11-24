import { Button, Flex, theme } from 'antd';
import { useEffect, useRef } from 'react';
import { useMessages } from '../../provider/use-ui';
import type { NavLink } from '../nav-types';
import { IconClose } from '../icons';
import { neighbourKey } from '../open-screens';

/** A screen opened this session. A pinned one (My Home) has no close button. */
export type OpenScreen = NavLink & { pinned?: boolean };

export interface TabsBarProps {
  screens: readonly OpenScreen[];
  selectedKey?: string;
  onPick(key: string): void;
  onClose(key: string): void;
}

/**
 * The screens opened this session, as links to them. It is a navigation aid, not a tab panel set:
 * one screen is mounted at a time, so these are buttons with `aria-current`, not `role="tab"`.
 */
export function TabsBar({ screens, selectedKey, onPick, onClose }: TabsBarProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const buttons = useRef(new Map<string, HTMLElement | null>());
  const focusAfter = useRef<string | undefined>(undefined);
  // After a close the focused button is gone, so focus goes to the neighbour tab.
  useEffect(() => {
    const key = focusAfter.current;
    focusAfter.current = undefined;
    if (key) {
      buttons.current.get(key)?.focus();
    }
  }, [screens]);
  const close = (key: string) => {
    focusAfter.current = neighbourKey(
      screens.map((entry) => entry.key),
      key,
    );
    onClose(key);
  };
  return (
    <Flex
      component="nav"
      aria-label={t('shell.tabs.label')}
      className="lq-frame-tabs"
      style={{
        flex: 'none',
        overflowX: 'auto',
        padding: `0 ${token.sizeLG}px`,
        background: token.colorBgContainer,
        borderBottom: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
      }}
    >
      <ul style={{ display: 'flex', margin: 0, padding: 0, listStyle: 'none', gap: token.sizeXXS }}>
        {screens.map((screen) => {
          const current = screen.key === selectedKey;
          const name = t(screen.labelKey);
          return (
            <li
              key={screen.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                flex: 'none',
                borderBottom: `${token.lineWidthFocus}px solid ${
                  current ? token.colorPrimary : 'transparent'
                }`,
              }}
            >
              <Button
                type="text"
                ref={(node) => {
                  buttons.current.set(screen.key, node);
                }}
                aria-current={current ? 'page' : undefined}
                onClick={() => onPick(screen.key)}
                style={{ fontWeight: current ? token.fontWeightStrong : undefined }}
              >
                {name}
              </Button>
              {screen.pinned ? null : (
                <Button
                  type="text"
                  size="small"
                  aria-label={t('shell.tabs.close', { name })}
                  icon={<IconClose />}
                  onClick={() => close(screen.key)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </Flex>
  );
}
